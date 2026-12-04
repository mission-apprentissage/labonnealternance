import { createJobPartner } from "@tests/utils/jobsPartners.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { createEmailBlacklistTest, saveUserWithAccount, validatedUserStatus } from "@tests/utils/user.test.utils"
import { ObjectId } from "mongodb"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import { generateApplicantFixture, generateApplicationFixture } from "shared/fixtures/application.fixture"
import dayjs from "shared/helpers/dayjs"
import type { IApplication } from "shared/models/applications.model"
import { JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { notifyToSlack } from "@/common/utils/slack-utils"
import config from "@/config"
import mailer from "@/services/mailer.service"
import {
  formatApplicantFirstName,
  formatCandidatesLabel,
  getReminderRankToSend,
  recruiterPendingApplicationsReminderJob,
  recruiterPendingApplicationsReminderWithoutDelaysJob,
} from "./recruiter-pending-applications-reminder-job"

vi.mock("@/services/mailer.service", () => ({
  default: { sendEmail: vi.fn().mockResolvedValue({ messageId: "test-message-id", accepted: ["test@example.com"] }) },
}))

vi.mock("@/common/utils/slack-utils", () => ({ notifyToSlack: vi.fn().mockResolvedValue(undefined) }))

useMongo()

const daysAgo = (days: number) => dayjs().subtract(days, "day").toDate()

type EmailPayload = {
  to: string
  subject: string
  data: {
    candidates_label: string
    is_cfa: boolean
    is_first_send: boolean
    has_several_offers: boolean
    preview: string
    home_url: string
    offres: { company_name: string | null; title: string; pending_label: string; view_label: string; view_url: string; close_url: string }[]
  }
}
const sentEmails = () => vi.mocked(mailer.sendEmail).mock.calls.map(([payload]) => payload as unknown as EmailPayload)

/** Chemin vers lequel le lien magique redirige après authentification. */
const getRedirect = (magicLink: string) => new URL(new URL(magicLink).searchParams.get("redirect") ?? "", "https://lba.test")

const createOffer = (data: Partial<IJobsPartnersOfferPrivate>) =>
  createJobPartner({
    partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
    offer_status: JOB_STATUS_ENGLISH.ACTIVE,
    offer_expiration: dayjs().add(1, "month").toDate(),
    ...data,
  })

const createApplication = async (jobId: ObjectId, data: Partial<IApplication> = {}, firstname = "Julien") => {
  const applicant = generateApplicantFixture({ firstname, email: `${new ObjectId().toString()}@test.fr` })
  await getDbCollection("applicants").insertOne(applicant)
  const application = generateApplicationFixture({ job_id: jobId, job_origin: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA, applicant_id: applicant._id, created_at: daysAgo(20), ...data })
  await getDbCollection("applications").insertOne(application)
  return application
}

const createPendingApplications = async (jobId: ObjectId, count: number, data: Partial<IApplication> = {}) => {
  for (let index = 0; index < count; index++) await createApplication(jobId, data)
}

/** Dernière réponse du recruteur : c'est elle qui ouvre la fenêtre de relance. */
const createReply = (jobId: ObjectId, repliedDaysAgo: number) =>
  createApplication(jobId, { company_recruitment_intention: "refus", company_recruitment_intention_date: daysAgo(repliedDaysAgo), created_at: daysAgo(40) })

const createRecruiter = () => saveUserWithAccount({ email: "recruteur@test.fr", first_name: "Martin", last_name: "Dupond", status: validatedUserStatus })

describe("getReminderRankToSend", () => {
  const now = new Date("2026-11-20T09:40:00.000Z")
  const at = (days: number) => dayjs(now).subtract(days, "day").toDate()

  it.for([
    { label: "moins de 10 candidatures en attente", pendingCount: 9, lastActivity: at(10), lastReminder: null, expected: null },
    { label: "recruteur n'ayant jamais traité de candidature", pendingCount: 12, lastActivity: null, lastReminder: null, expected: null },
    { label: "dernière réponse il y a 6 jours", pendingCount: 12, lastActivity: at(6), lastReminder: null, expected: null },
    { label: "dernière réponse il y a 7 jours", pendingCount: 12, lastActivity: at(7), lastReminder: null, expected: 1 },
    { label: "dernière réponse il y a 30 jours", pendingCount: 12, lastActivity: at(30), lastReminder: null, expected: 1 },
    { label: "dernière réponse il y a 31 jours", pendingCount: 12, lastActivity: at(31), lastReminder: null, expected: null },
    { label: "premier envoi il y a 6 jours", pendingCount: 12, lastActivity: at(14), lastReminder: { rank: 1, sent_at: at(6) }, expected: null },
    { label: "premier envoi il y a 7 jours", pendingCount: 12, lastActivity: at(14), lastReminder: { rank: 1, sent_at: at(7) }, expected: 2 },
    { label: "premier envoi il y a 7 jours, dernière réponse hors fenêtre", pendingCount: 12, lastActivity: at(31), lastReminder: { rank: 1, sent_at: at(7) }, expected: null },
    { label: "second envoi déjà parti", pendingCount: 12, lastActivity: at(25), lastReminder: { rank: 2, sent_at: at(8) }, expected: null },
    { label: "réponse du recruteur depuis le second envoi", pendingCount: 12, lastActivity: at(8), lastReminder: { rank: 2, sent_at: at(20) }, expected: 1 },
  ] as const)("$label : $expected", ({ pendingCount, lastActivity, lastReminder, expected }) => {
    expect(getReminderRankToSend({ now, pendingCount, lastActivity, lastReminder })).toBe(expected)
  })

  it.for([
    { label: "réponse la veille", lastActivity: at(1), lastReminder: null, expected: 1 },
    { label: "recruteur n'ayant jamais traité de candidature", lastActivity: null, lastReminder: null, expected: 1 },
    { label: "premier envoi du jour", lastActivity: at(1), lastReminder: { rank: 1, sent_at: now }, expected: 2 },
    { label: "second envoi déjà parti", lastActivity: null, lastReminder: { rank: 2, sent_at: now }, expected: null },
  ] as const)("sans délais, $label : $expected", ({ lastActivity, lastReminder, expected }) => {
    expect(getReminderRankToSend({ now, pendingCount: 12, lastActivity, lastReminder, ignoreDelays: true })).toBe(expected)
    expect(getReminderRankToSend({ now, pendingCount: 9, lastActivity, lastReminder, ignoreDelays: true })).toBeNull()
  })

  it("compte les 7 jours en jours calendaires, quelle que soit l'heure du premier envoi", () => {
    const lastReminder = { rank: 1 as const, sent_at: new Date("2026-11-13T15:00:00.000Z") }
    expect(getReminderRankToSend({ now, pendingCount: 12, lastActivity: at(14), lastReminder })).toBe(2)
  })
})

describe("formatage des prénoms", () => {
  it.for([
    ["JEAN-PIERRE", "Jean-Pierre"],
    ["  salma ", "Salma"],
    ["Kévin", "Kévin"],
    ["   ", null],
    [null, null],
  ] as const)("%s devient %s", ([input, expected]) => {
    expect(formatApplicantFirstName(input)).toBe(expected)
  })

  it("annonce les autres candidats d'après le nombre de prénoms affichés", () => {
    expect(formatCandidatesLabel(["Julien", "Salma", "Kévin"], 14)).toBe("Julien, Salma, Kévin et 11 autres candidats")
    expect(formatCandidatesLabel(["Julien"], 14)).toBe("Julien et 13 autres candidats")
    expect(formatCandidatesLabel([], 14)).toBe("14 candidats")
  })
})

describe("recruiterPendingApplicationsReminderJob", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    const { env } = config

    return async () => {
      config.env = env
      await Promise.all(
        (["jobs_partners", "userswithaccounts", "applications", "applicants", "emailblacklists"] as const).map((collection) => getDbCollection(collection).deleteMany({}))
      )
    }
  })

  it("envoie la première relance et trace l'envoi sur chaque candidature en attente", async () => {
    const user = await createRecruiter()
    const offerA = await createOffer({ managed_by: user._id, offer_title: "Assistant de gestion" })
    const offerB = await createOffer({ managed_by: user._id, offer_title: "Commercial sédentaire" })
    await createApplication(offerA._id, { created_at: daysAgo(25) }, "SALMA")
    await createPendingApplications(offerA._id, 7)
    await createPendingApplications(offerB._id, 4)
    const reply = await createReply(offerA._id, 10)

    const result = await recruiterPendingApplicationsReminderJob()

    expect(result).toMatchObject({ sent: { 1: 1, 2: 0 }, errors: 0, evaluatedRecruiters: 1, durationInSeconds: expect.any(Number) })
    expect(vi.mocked(notifyToSlack).mock.calls[0][0].message).toMatch(/sur 1 recruteur\(s\) ayant au moins 10 candidatures en attente\. Durée : \d+ s\./)
    const [email, ...others] = sentEmails()
    expect(others).toHaveLength(0)
    expect(email.to).toBe("recruteur@test.fr")
    expect(email.subject).toBe("12 candidats attendent votre réponse")
    expect(email.data).toMatchObject({ is_first_send: true, is_cfa: false, has_several_offers: true, candidates_label: "Salma, Julien, Julien et 9 autres candidats" })
    expect(email.data.preview).toContain("Répondez ou clôturez vos offres en un clic.")
    expect(email.data.offres.map(({ title, pending_label, view_label }) => ({ title, pending_label, view_label }))).toEqual([
      { title: "Assistant de gestion", pending_label: "8 candidatures en attente", view_label: "Voir les 8 candidatures" },
      { title: "Commercial sédentaire", pending_label: "4 candidatures en attente", view_label: "Voir les 4 candidatures" },
    ])

    const viewRedirect = getRedirect(email.data.offres[0].view_url)
    expect(viewRedirect.pathname).toBe(`/espace-pro/entreprise/offre/${offerA._id}/candidatures`)
    expect(Object.fromEntries(viewRedirect.searchParams)).toEqual({
      utm_source: "lba",
      utm_medium: "email",
      utm_campaign: "lba_recruteur-relance-candidatures-envoi1_voir-candidatures",
    })
    const closeRedirect = getRedirect(email.data.offres[0].close_url)
    expect(closeRedirect.pathname).toBe("/espace-pro/entreprise")
    expect(Object.fromEntries(closeRedirect.searchParams)).toEqual({
      action: "cloturer",
      jobId: offerA._id.toString(),
      utm_source: "lba",
      utm_medium: "email",
      utm_campaign: "lba_recruteur-relance-candidatures-envoi1_cloturer-recrutement",
    })
    const homeRedirect = getRedirect(email.data.home_url)
    expect(homeRedirect.pathname).toBe("/espace-pro/entreprise")
    expect(homeRedirect.searchParams.get("utm_campaign")).toBe("lba_recruteur-relance-candidatures-envoi1_acces-espace-pro")

    const traced = await getDbCollection("applications").find({ "recruiter_reminders.rank": 1 }).toArray()
    expect(traced).toHaveLength(12)
    expect((await getDbCollection("applications").findOne({ _id: reply._id }))?.recruiter_reminders).toBeUndefined()
  })

  it("n'envoie la seconde relance que 7 jours après la première, puis plus rien", async () => {
    const user = await createRecruiter()
    const offer = await createOffer({ managed_by: user._id })
    await createReply(offer._id, 15)
    await createPendingApplications(offer._id, 10, { recruiter_reminders: [{ rank: 1, sent_at: daysAgo(3) }] })

    await recruiterPendingApplicationsReminderJob()
    expect(sentEmails()).toHaveLength(0)

    await getDbCollection("applications").updateMany({ "recruiter_reminders.rank": 1 }, { $set: { recruiter_reminders: [{ rank: 1, sent_at: daysAgo(7) }] } })
    await recruiterPendingApplicationsReminderJob()

    const [email] = sentEmails()
    expect(email.subject).toBe("10 candidats attendent toujours votre réponse")
    expect(email.data).toMatchObject({ is_first_send: false, has_several_offers: false })
    expect(email.data.preview).toBe("Recrutement terminé ou arrêté ? Clôturez votre offre en un clic.")
    expect(getRedirect(email.data.offres[0].view_url).searchParams.get("utm_campaign")).toBe("lba_recruteur-relance-candidatures-envoi2_voir-candidatures")
    expect(await getDbCollection("applications").countDocuments({ "recruiter_reminders.rank": 2 })).toBe(10)

    await recruiterPendingApplicationsReminderJob()
    expect(sentEmails()).toHaveLength(1)
  })

  it("ouvre un nouveau cycle quand le recruteur a répondu depuis la dernière relance", async () => {
    const user = await createRecruiter()
    const offer = await createOffer({ managed_by: user._id })
    await createPendingApplications(offer._id, 10, {
      recruiter_reminders: [
        { rank: 1, sent_at: daysAgo(30) },
        { rank: 2, sent_at: daysAgo(23) },
      ],
    })
    await createReply(offer._id, 8)

    await recruiterPendingApplicationsReminderJob()

    expect(sentEmails().map(({ subject }) => subject)).toEqual(["10 candidats attendent votre réponse"])
  })

  it("compte la clôture d'une offre comme une candidature traitée", async () => {
    const user = await createRecruiter()
    const offer = await createOffer({ managed_by: user._id })
    await createOffer({
      managed_by: user._id,
      offer_status: JOB_STATUS_ENGLISH.POURVUE,
      offer_status_history: [{ status: JOB_STATUS_ENGLISH.POURVUE, date: daysAgo(9), reason: "test", granted_by: "test" }],
    })
    await createPendingApplications(offer._id, 10)

    await recruiterPendingApplicationsReminderJob()

    expect(sentEmails()).toHaveLength(1)
  })

  it.for([
    { label: "moins de 10 candidatures en attente", pending: 9, repliedDaysAgo: 10 },
    { label: "une réponse il y a moins de 7 jours", pending: 10, repliedDaysAgo: 3 },
    { label: "une dernière réponse il y a plus de 30 jours", pending: 10, repliedDaysAgo: 35 },
  ])("ne relance pas un recruteur avec $label", async ({ pending, repliedDaysAgo }) => {
    const user = await createRecruiter()
    const offer = await createOffer({ managed_by: user._id })
    await createPendingApplications(offer._id, pending)
    await createReply(offer._id, repliedDaysAgo)

    await recruiterPendingApplicationsReminderJob()

    expect(sentEmails()).toHaveLength(0)
    expect(await getDbCollection("applications").countDocuments({ recruiter_reminders: { $exists: true } })).toBe(0)
  })

  it("ignore les candidatures non transmises, déjà traitées ou portées par une offre inactive", async () => {
    const user = await createRecruiter()
    const offer = await createOffer({ managed_by: user._id })
    const expiredOffer = await createOffer({ managed_by: user._id, offer_expiration: daysAgo(1) })
    await createPendingApplications(offer._id, 7)
    await createPendingApplications(offer._id, 2, { to_company_message_id: null })
    await createPendingApplications(expiredOffer._id, 5)
    await createReply(offer._id, 10)

    await recruiterPendingApplicationsReminderJob()

    expect(sentEmails()).toHaveLength(0)
  })

  it("n'écrit ni à une adresse en liste noire ni à un compte désactivé", async () => {
    const user = await createRecruiter()
    const offer = await createOffer({ managed_by: user._id })
    await createPendingApplications(offer._id, 10)
    await createReply(offer._id, 10)
    await createEmailBlacklistTest({ email: user.email })

    await recruiterPendingApplicationsReminderJob()
    expect(sentEmails()).toHaveLength(0)

    await getDbCollection("emailblacklists").deleteMany({})
    await getDbCollection("userswithaccounts").updateOne({ _id: user._id }, { $set: { status: [] } })
    await recruiterPendingApplicationsReminderJob()
    expect(sentEmails()).toHaveLength(0)
  })

  it("retire la trace quand l'envoi échoue", async () => {
    const user = await createRecruiter()
    const offer = await createOffer({ managed_by: user._id })
    await createPendingApplications(offer._id, 10)
    await createReply(offer._id, 10)
    vi.mocked(mailer.sendEmail).mockRejectedValueOnce(new Error("smtp indisponible"))

    await expect(recruiterPendingApplicationsReminderJob()).resolves.toMatchObject({ errors: 1 })

    expect(await getDbCollection("applications").countDocuments({ "recruiter_reminders.0": { $exists: true } })).toBe(0)
  })

  it("sans délais, enchaîne les deux envois d'un lancement à l'autre, hors production seulement", async () => {
    const user = await createRecruiter()
    const offer = await createOffer({ managed_by: user._id })
    await createPendingApplications(offer._id, 10)

    await recruiterPendingApplicationsReminderJob()
    expect(sentEmails()).toHaveLength(0)

    await recruiterPendingApplicationsReminderWithoutDelaysJob()
    await recruiterPendingApplicationsReminderWithoutDelaysJob()
    await recruiterPendingApplicationsReminderWithoutDelaysJob()
    expect(sentEmails().map(({ subject }) => subject)).toEqual(["10 candidats attendent votre réponse", "10 candidats attendent toujours votre réponse"])
    expect(sentEmails()[0].data.preview).toContain("Répondez ou clôturez votre offre en un clic.")

    config.env = "production"
    await expect(recruiterPendingApplicationsReminderWithoutDelaysJob()).rejects.toThrow("réservé aux environnements")
    config.env = "pentest"
    await expect(recruiterPendingApplicationsReminderWithoutDelaysJob()).rejects.toThrow("réservé aux environnements")
  })

  it("adapte les liens et les blocs pour un CFA, et se limite à 5 offres", async () => {
    const user = await createRecruiter()
    const siret = "42476141900045"
    const offers: IJobsPartnersOfferPrivate[] = []
    for (let index = 0; index < 6; index++) {
      offers.push(await createOffer({ managed_by: user._id, is_delegated: true, workplace_siret: siret, workplace_name: "Garage Martin", offer_title: `Offre ${index}` }))
    }
    await createPendingApplications(offers[0]._id, 5)
    for (const offer of offers.slice(1)) await createPendingApplications(offer._id, 1)
    await createReply(offers[0]._id, 10)

    await recruiterPendingApplicationsReminderJob()

    const [email] = sentEmails()
    expect(email.data.is_cfa).toBe(true)
    expect(email.data.preview).toContain("Répondez aux candidats ou clôturez une offre en un clic.")
    expect(email.data.offres).toHaveLength(5)
    expect(email.data.offres[0]).toMatchObject({ company_name: "Garage Martin", title: "Offre 0" })
    expect(email.data.offres[1]).toMatchObject({ pending_label: "1 candidature en attente", view_label: "Voir la candidature" })
    const establishmentPath = `/espace-pro/cfa/entreprise/${user._id}_${siret}`
    const viewRedirect = getRedirect(email.data.offres[0].view_url)
    expect(viewRedirect.pathname).toBe(`${establishmentPath}/offre/${offers[0]._id}/candidatures`)
    expect(viewRedirect.searchParams.get("utm_campaign")).toBe("lba_cfa-relance-candidatures-envoi1_voir-candidatures")
    expect(getRedirect(email.data.offres[0].close_url).pathname).toBe(establishmentPath)
    expect(getRedirect(email.data.home_url).pathname).toBe("/espace-pro/cfa")
    expect(await getDbCollection("applications").countDocuments({ "recruiter_reminders.rank": 1 })).toBe(10)
  })
})
