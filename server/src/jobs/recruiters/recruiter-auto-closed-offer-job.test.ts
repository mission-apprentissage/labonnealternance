import { useMongo } from "@tests/utils/mongo.test.utils"
import { saveUserWithAccount } from "@tests/utils/user.test.utils"
import type { ObjectId } from "mongodb"
import { generateApplicationFixture } from "shared/fixtures/application.fixture"
import { generateJobsPartnersOfferPrivate } from "shared/fixtures/job-partners.fixture"
import { JOB_CLOSURE_ORIGIN, JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferHistoryEvent } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"
import { JOB_AUTO_CLOSURE_ORIGIN } from "@/services/job-partner-status.service"
import mailer from "@/services/mailer.service"
import { sendAutoClosedOffersEmails } from "./recruiter-auto-closed-offer-job"

vi.mock("@/services/mailer.service", () => ({
  default: { sendEmail: vi.fn().mockResolvedValue({ messageId: "test-message-id", accepted: ["test@example.com"] }) },
}))

vi.mock("@/common/utils/slack-utils", () => ({ notifyToSlack: vi.fn().mockResolvedValue(undefined) }))

useMongo()

// 9 h 30 à Paris : la veille court du 16/12 00 h au 17/12 00 h, heure de Paris.
const NOW = new Date("2026-12-17T08:30:00Z")
const YESTERDAY = new Date("2026-12-16T10:00:00Z")
const TODAY = new Date("2026-12-17T07:00:00Z")
const TWO_DAYS_AGO = new Date("2026-12-15T10:00:00Z")

const entry = (status: JOB_STATUS_ENGLISH, granted_by: string, date: Date): IJobsPartnersOfferHistoryEvent => ({ status, granted_by, date, reason: "test" })
const expiration = (date: Date) => entry(JOB_STATUS_ENGLISH.ANNULEE, JOB_AUTO_CLOSURE_ORIGIN.EXPIRATION, date)
const threshold = (date: Date) => entry(JOB_STATUS_ENGLISH.ANNULEE, JOB_AUTO_CLOSURE_ORIGIN.APPLICATION_THRESHOLD, date)

describe("sendAutoClosedOffersEmails", () => {
  const sendEmail = vi.mocked(mailer.sendEmail)
  const sentTitles = () => sendEmail.mock.calls.map(([args]) => (args.data as { offre: { job_title: string } }).offre.job_title).sort()
  let managedBy: ObjectId

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(NOW)
    sendEmail.mockClear()
    managedBy = (await saveUserWithAccount({ email: "recruteur@test.fr", first_name: "Jean" }))._id
  })

  afterEach(async () => {
    vi.useRealTimers()
    await getDbCollection("jobs_partners").deleteMany({})
    await getDbCollection("userswithaccounts").deleteMany({})
    await getDbCollection("applications").deleteMany({})
  })

  const insertOffer = async (offer_title: string, history: IJobsPartnersOfferHistoryEvent[], overrides = {}) => {
    const offer = generateJobsPartnersOfferPrivate({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      managed_by: managedBy,
      offer_title,
      offer_status: history.at(-1)?.status ?? JOB_STATUS_ENGLISH.ACTIVE,
      offer_status_history: history,
      updated_at: history.at(-1)?.date ?? TWO_DAYS_AGO,
      ...overrides,
    })
    await getDbCollection("jobs_partners").insertOne(offer)
    return offer._id
  }

  it("n'écrit qu'aux offres LBA closes automatiquement la veille et encore sans réponse", async () => {
    await insertOffer("expirée hier", [entry(JOB_STATUS_ENGLISH.ACTIVE, "creation", TWO_DAYS_AGO), expiration(YESTERDAY)])
    await insertOffer("80 candidatures hier", [threshold(YESTERDAY)])
    await insertOffer("expirée aujourd'hui", [expiration(TODAY)])
    await insertOffer("expirée avant-hier", [expiration(TWO_DAYS_AGO)])
    await insertOffer("répondue", [expiration(YESTERDAY), entry(JOB_STATUS_ENGLISH.POURVUE, JOB_CLOSURE_ORIGIN.MAIL_RECRUTEUR, YESTERDAY)])
    await insertOffer("expirée en modération", [entry(JOB_STATUS_ENGLISH.EN_MODERATION, "moderation", TWO_DAYS_AGO), expiration(YESTERDAY)])
    await insertOffer("partenaire", [expiration(YESTERDAY)], { partner_label: JOBPARTNERS_LABEL.FRANCE_TRAVAIL })
    await insertOffer("sans gestionnaire", [expiration(YESTERDAY)], { managed_by: null })

    const result = await sendAutoClosedOffersEmails()

    expect.soft(sentTitles()).toEqual(["80 candidatures hier", "expirée hier"])
    expect.soft(result).toEqual({ sent: 2, errors: 0, offers: 2 })
  })

  it("demande l'issue du recrutement avec un lien sans connexion par réponse", async () => {
    const id = await insertOffer("Assistant commercial", [threshold(YESTERDAY)])
    await getDbCollection("applications").insertMany(Array.from({ length: 80 }, () => generateApplicationFixture({ job_id: id })))

    await sendAutoClosedOffersEmails()

    expect(sendEmail).toHaveBeenCalledOnce()
    const [{ to, subject, template, data }] = sendEmail.mock.calls[0]
    expect.soft(to).toBe("recruteur@test.fr")
    expect.soft(subject).toBe("Votre offre n'est plus en ligne : avez-vous trouvé votre alternant ?")
    expect.soft(template).toContain("mail-offre-cloturee-auto.mjml.ejs")
    const { offre } = data as { offre: { closed_since: string; applications_count: number; links: Record<string, string> } }
    expect.soft(offre.closed_since).toBe("16 décembre 2026")
    expect.soft(offre.applications_count).toBe(80)

    const cancelPath = `/espace-pro/offre/offres_emploi_lba/${id}/cancel`
    const params = (link: string) => Object.fromEntries(new URL(link).searchParams)
    const { token: _token, ...pourvueAvecLba } = params(offre.links.pourvueAvecLba)
    expect.soft(new URL(offre.links.pourvueAvecLba).pathname).toBe(cancelPath)
    expect.soft(pourvueAvecLba).toEqual({
      utm_source: "lba",
      utm_medium: "email",
      utm_campaign: "lba_recruteur-offre-expiree-auto_pourvue-avec-lba",
      motif: "pourvue-avec-lba",
    })
    expect.soft(params(offre.links.pourvueAutreMoyen)).toMatchObject({ motif: "pourvue-autre-moyen", utm_campaign: "lba_recruteur-offre-expiree-auto_pourvue-autre-moyen" })
    expect.soft(params(offre.links.autreRaison)).not.toHaveProperty("motif")
    expect.soft(params(offre.links.autreRaison)).toMatchObject({ utm_campaign: "lba_recruteur-offre-expiree-auto_autre-raison" })
    expect
      .soft(params(offre.links.nouvelleOffre).redirect)
      .toBe("/espace-pro/entreprise/creation-offre?utm_source=lba&utm_medium=email&utm_campaign=lba_recruteur-offre-expiree-auto_nouvelle-offre")
  })

  it("distingue le CFA du recruteur dans les campagnes", async () => {
    await insertOffer("déléguée", [expiration(YESTERDAY)], { is_delegated: true, workplace_siret: "13002526500013" })

    await sendAutoClosedOffersEmails()

    const { links } = (sendEmail.mock.calls[0][0].data as { offre: { links: Record<string, string> } }).offre
    expect.soft(new URL(links.pourvueAvecLba).searchParams.get("utm_campaign")).toBe("lba_cfa-offre-expiree-auto_pourvue-avec-lba")
    expect.soft(new URL(links.nouvelleOffre).searchParams.get("redirect")).toMatch(/utm_campaign=lba_cfa-offre-expiree-auto_nouvelle-offre$/)
  })

  it("n'écrit qu'une fois par clôture", async () => {
    const id = await insertOffer("expirée hier", [expiration(YESTERDAY)])

    await sendAutoClosedOffersEmails()
    await sendAutoClosedOffersEmails()

    expect.soft(sendEmail).toHaveBeenCalledOnce()
    expect.soft((await getDbCollection("jobs_partners").findOne({ _id: id }))?.relance_mail_cloture_automatique).toEqual(NOW)
  })

  it("retire la trace si l'email échoue, pour qu'il reparte au passage suivant", async () => {
    const id = await insertOffer("expirée hier", [expiration(YESTERDAY)])
    sendEmail.mockRejectedValueOnce(new Error("smtp indisponible"))

    expect(await sendAutoClosedOffersEmails()).toEqual({ sent: 0, errors: 1, offers: 1 })
    expect.soft((await getDbCollection("jobs_partners").findOne({ _id: id }))?.relance_mail_cloture_automatique).toBeNull()
  })

  it("inclut les clôtures du jour pour la recette, et le refuse en production", async () => {
    await insertOffer("expirée aujourd'hui", [expiration(TODAY)])
    const { env } = config
    try {
      config.env = "production"
      await expect(sendAutoClosedOffersEmails({ includeToday: true })).rejects.toThrow("réservé")

      config.env = "recette"
      await sendAutoClosedOffersEmails({ includeToday: true })
    } finally {
      config.env = env
    }

    expect(sentTitles()).toEqual(["expirée aujourd'hui"])
  })
})
