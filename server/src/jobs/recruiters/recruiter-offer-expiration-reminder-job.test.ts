import { createJobPartner } from "@tests/utils/jobsPartners.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { saveUserWithAccount } from "@tests/utils/user.test.utils"
import { ObjectId } from "mongodb"
import { generateApplicationFixture } from "shared/fixtures/application.fixture"
import dayjs from "shared/helpers/dayjs"
import { JOB_CLOSURE_ORIGIN, JOB_START_TYPE, JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"
import { closeOffreWithMotif, extendOffre } from "@/services/formulaire.service"
import mailer from "@/services/mailer.service"
import { recruiterOfferExpirationReminderJob, recruiterOfferExpirationReminderWithoutDelaysJob } from "./recruiter-offer-expiration-reminder-job"

vi.mock("@/services/mailer.service", () => {
  return {
    default: {
      sendEmail: vi.fn().mockResolvedValue({ messageId: "test-message-id", accepted: ["test@example.com"] }),
      renderEmail: vi.fn().mockResolvedValue("<html>Test Email</html>"),
    },
  }
})

vi.mock("@/common/utils/slack-utils", () => {
  return {
    notifyToSlack: vi.fn().mockResolvedValue(undefined),
  }
})

useMongo()

describe("recruiter-offer-expiration-reminder-job", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    const { env } = config

    return async () => {
      config.env = env
      await getDbCollection("jobs_partners").deleteMany({})
      await getDbCollection("userswithaccounts").deleteMany({})
      await getDbCollection("applications").deleteMany({})
    }
  })

  // Les deux formes d'« absence » de workplace_name doivent mener au même repli. La chaîne vide
  // est le cas réel du corpus : formatTextFieldsJobsPartners écrivait "" sur les champs texte
  // absents, et un `??` ne bascule pas sur "".
  it.for([
    { label: "null", workplace_name: null },
    { label: "chaîne vide", workplace_name: "" },
  ])("utilise un fallback sur workplace_brand si workplace_name vaut $label", async ({ workplace_name }) => {
    const user = await saveUserWithAccount({
      email: "recruteur@email.fr",
      first_name: "Jean",
      last_name: "Dupont",
    })

    const offer = await createJobPartner({
      managed_by: user._id,
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      offer_expiration: dayjs().add(7, "day").add(1, "hour").toDate(),
      workplace_name,
      workplace_brand: "ACME Brand",
      workplace_legal_name: "ACME Legal",
      relance_mail_expiration_J7: null,
    })

    await recruiterOfferExpirationReminderJob(7)

    expect.soft(vi.mocked(mailer.sendEmail)).toHaveBeenCalledTimes(1)
    const firstEmailPayload = vi.mocked(mailer.sendEmail).mock.calls[0]?.[0] as { data?: { establishment_raison_sociale?: string } } | undefined
    expect.soft(firstEmailPayload?.data?.establishment_raison_sociale).toBe("ACME Brand")

    const updatedOffer = await getDbCollection("jobs_partners").findOne({ _id: offer._id })
    expect.soft(updatedOffer?.relance_mail_expiration_J7).toBeDefined()
  })

  type ReminderEmail = {
    to: string
    subject: string
    data: {
      is_relance: boolean
      offre: { job_title: string; applications_count: number; links: Record<"pourvueAvecLba" | "pourvueAutreMoyen" | "prolonger" | "depublier", string> }
    }
  }
  const sentEmails = () => vi.mocked(mailer.sendEmail).mock.calls.map(([payload]) => payload as unknown as ReminderEmail)
  const redirectOf = (link: string) => new URL(new URL(link).searchParams.get("redirect") ?? "", "https://lba.test")

  const createExpiringOffer = async (managed_by: ObjectId, data: Partial<IJobsPartnersOfferPrivate> = {}) =>
    createJobPartner({
      managed_by,
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      offer_expiration: dayjs().add(7, "day").add(1, "hour").toDate(),
      workplace_siret: "11000001500013",
      relance_mail_expiration_J7: null,
      relance_mail_expiration_J1: null,
      ...data,
    })

  it("envoie un email par offre, même pour plusieurs offres d'un même recruteur (#5861)", async () => {
    const user = await saveUserWithAccount({ email: "recruteur@email.fr" })
    await createExpiringOffer(user._id, { offer_title: "Offre A" })
    await createExpiringOffer(user._id, { offer_title: "Offre B" })

    await recruiterOfferExpirationReminderJob(7)

    expect
      .soft(
        sentEmails()
          .map(({ data }) => data.offre.job_title)
          .sort()
      )
      .toEqual(["Offre A", "Offre B"])
    expect.soft(sentEmails().every(({ subject, data }) => subject === "Avez-vous trouvé votre alternant ?" && !data.is_relance)).toBe(true)
  })

  it("propose quatre liens avec motif présélectionné et UTM (#5861)", async () => {
    const user = await saveUserWithAccount({ email: "recruteur@email.fr" })
    const offer = await createExpiringOffer(user._id)

    await recruiterOfferExpirationReminderJob(7)

    const { links } = sentEmails()[0].data.offre
    const expected = [
      ["pourvueAvecLba", "cloturer", "pourvue-avec-lba", "lba_expiration-offre-j7_pourvue-avec-lba"],
      ["pourvueAutreMoyen", "cloturer", "pourvue-autre-moyen", "lba_expiration-offre-j7_pourvue-autre-moyen"],
      ["prolonger", "prolonger", null, "lba_expiration-offre-j7_prolonger"],
      ["depublier", "cloturer", null, "lba_expiration-offre-j7_arret-autre-raison"],
    ] as const
    for (const [key, action, motif, campaign] of expected) {
      const redirect = redirectOf(links[key])
      expect.soft(redirect.pathname, key).toBe("/espace-pro/entreprise")
      expect.soft(redirect.searchParams.get("action"), key).toBe(action)
      expect.soft(redirect.searchParams.get("jobId"), key).toBe(offer._id.toString())
      expect.soft(redirect.searchParams.get("motif"), key).toBe(motif)
      expect.soft(redirect.searchParams.get("utm_source"), key).toBe("lba")
      expect.soft(redirect.searchParams.get("utm_medium"), key).toBe("email")
      expect.soft(redirect.searchParams.get("utm_campaign"), key).toBe(campaign)
    }
  })

  it("compte les candidatures de l'offre", async () => {
    const user = await saveUserWithAccount({ email: "recruteur@email.fr" })
    const offer = await createExpiringOffer(user._id)
    await getDbCollection("applications").insertMany(
      [generateApplicationFixture({ job_id: offer._id }), generateApplicationFixture({ job_id: offer._id }), generateApplicationFixture({ job_id: new ObjectId() })],
      { bypassDocumentValidation: true }
    )

    await recruiterOfferExpirationReminderJob(7)

    expect.soft(sentEmails()[0].data.offre.applications_count).toBe(2)
  })

  it("historise chaque envoi, J-7 puis J-1, avec la date d'expiration du cycle (#5861)", async () => {
    const user = await saveUserWithAccount({ email: "recruteur@email.fr" })
    const offer = await createExpiringOffer(user._id)

    await recruiterOfferExpirationReminderJob(7)
    const expiration = dayjs().add(1, "day").add(1, "hour").toDate()
    await getDbCollection("jobs_partners").updateOne({ _id: offer._id }, { $set: { offer_expiration: expiration } })
    await recruiterOfferExpirationReminderJob(1)

    const updated = await getDbCollection("jobs_partners").findOne({ _id: offer._id })
    expect.soft(updated?.offer_expiration_reminders?.map(({ type, offer_expiration }) => ({ type, offer_expiration }))).toEqual([
      { type: "J7", offer_expiration: offer.offer_expiration },
      { type: "J1", offer_expiration: expiration },
    ])
    expect.soft(sentEmails().at(-1)?.subject).toBe("Relance : avez-vous trouvé votre alternant ?")
    expect.soft(sentEmails().at(-1)?.data.is_relance).toBe(true)
    expect.soft(redirectOf(sentEmails().at(-1)?.data.offre.links.prolonger ?? "").searchParams.get("utm_campaign")).toBe("lba_expiration-offre-j1_prolonger")
  })

  it("n'envoie pas le J-1 à une offre clôturée ou prolongée après le J-7", async () => {
    const user = await saveUserWithAccount({ email: "recruteur@email.fr" })
    const [closed, extended, untouched] = await Promise.all(["Clôturée", "Prolongée", "Sans réponse"].map((offer_title) => createExpiringOffer(user._id, { offer_title })))
    await recruiterOfferExpirationReminderJob(7)
    await getDbCollection("jobs_partners").updateMany(
      { _id: { $in: [closed._id, extended._id, untouched._id] } },
      { $set: { offer_expiration: dayjs().add(1, "day").add(1, "hour").toDate() } }
    )

    await closeOffreWithMotif({
      id: closed._id,
      offer_status: JOB_STATUS_ENGLISH.POURVUE,
      origin: JOB_CLOSURE_ORIGIN.ESPACE_PRO_RECRUTEUR,
      job_status_comment: "J'ai pourvu l'offre avec La bonne alternance",
    })
    await extendOffre(extended._id, { job_start_type: JOB_START_TYPE.DES_QUE_POSSIBLE, job_start_date: new Date(), job_start_date_flexible: null })
    vi.mocked(mailer.sendEmail).mockClear()
    await recruiterOfferExpirationReminderJob(1)

    expect.soft(sentEmails().map(({ data }) => data.offre.job_title)).toEqual(["Sans réponse"])
  })

  it("n'envoie pas deux fois le même email pour un même cycle", async () => {
    const user = await saveUserWithAccount({ email: "recruteur@email.fr" })
    await createExpiringOffer(user._id)

    await recruiterOfferExpirationReminderJob(7)
    await recruiterOfferExpirationReminderJob(7)

    expect.soft(sentEmails()).toHaveLength(1)
  })

  it("sans délais, envoie et historise le J-7 et le J-1 des 3 offres LBA actives les plus récentes, hors production seulement", async () => {
    const user = await saveUserWithAccount({ email: "recruteur@email.fr", first_name: "Jean", last_name: "Dupont" })
    const createOffer = (daysAgo: number, overrides: Partial<IJobsPartnersOfferPrivate> = {}) =>
      createJobPartner({
        managed_by: user._id,
        partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
        offer_status: JOB_STATUS_ENGLISH.ACTIVE,
        offer_expiration: dayjs().add(30, "day").toDate(),
        created_at: dayjs().subtract(daysAgo, "day").toDate(),
        offer_title: `Offre J-${daysAgo}`,
        ...overrides,
      })
    await createOffer(0, { partner_label: JOBPARTNERS_LABEL.HELLOWORK })
    await createOffer(0, { offer_status: JOB_STATUS_ENGLISH.ANNULEE })
    const recentOffers = await Promise.all([createOffer(1), createOffer(2), createOffer(3)])
    await createOffer(4)

    await expect(recruiterOfferExpirationReminderWithoutDelaysJob()).resolves.toEqual({ sent: 6, errors: 0, offers: 3 })

    expect
      .soft(sentEmails().map(({ subject }) => subject))
      .toEqual(Array.from({ length: 3 }, () => ["Avez-vous trouvé votre alternant ?", "Relance : avez-vous trouvé votre alternant ?"]).flat())
    expect.soft(sentEmails().map(({ data }) => data.offre.job_title)).toEqual(["Offre J-1", "Offre J-1", "Offre J-2", "Offre J-2", "Offre J-3", "Offre J-3"])
    const storedOffers = await getDbCollection("jobs_partners")
      .find({ _id: { $in: recentOffers.map(({ _id }) => _id) } })
      .toArray()
    for (const offer of storedOffers) {
      const reminders = offer.offer_expiration_reminders ?? []
      expect.soft(reminders.map(({ type, offer_expiration }) => ({ type, offer_expiration }))).toEqual([
        { type: "J7", offer_expiration: offer.offer_expiration },
        { type: "J1", offer_expiration: offer.offer_expiration },
      ])
      expect.soft(offer.relance_mail_expiration_J7).toEqual(reminders[0]?.sent_at)
      expect.soft(offer.relance_mail_expiration_J1).toEqual(reminders[1]?.sent_at)
    }

    config.env = "production"
    await expect(recruiterOfferExpirationReminderWithoutDelaysJob()).rejects.toThrow("réservé aux environnements")
  })

  it("sans délais, compte une erreur par email en échec, une seule pour une offre sans gestionnaire, et n'historise que les envois réussis", async () => {
    const user = await saveUserWithAccount({ email: "recruteur@email.fr" })
    const failing = await createExpiringOffer(user._id, { created_at: dayjs().subtract(1, "day").toDate() })
    await createExpiringOffer(new ObjectId(), { created_at: dayjs().subtract(2, "day").toDate() })
    vi.mocked(mailer.sendEmail).mockRejectedValueOnce(new Error("SMTP indisponible"))

    await expect(recruiterOfferExpirationReminderWithoutDelaysJob()).resolves.toEqual({ sent: 1, errors: 2, offers: 2 })

    const updated = await getDbCollection("jobs_partners").findOne({ _id: failing._id })
    expect.soft(updated?.offer_expiration_reminders?.map(({ type }) => type)).toEqual(["J1"])
    expect.soft(updated?.relance_mail_expiration_J7).toBeNull()
  })
})
