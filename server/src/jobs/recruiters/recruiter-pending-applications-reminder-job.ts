import { groupBy } from "lodash-es"
import type { ObjectId } from "mongodb"
import dayjs from "shared/helpers/dayjs"
import type { IApplicationRecruiterReminder } from "shared/models/applications.model"
import { JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import type { IUserWithAccount } from "shared/models/user-with-account.model"
import { UserEventType } from "shared/models/user-with-account.model"
import { getOfferClosure } from "shared/utils/applications-consultation"
import { getWorkplaceDisplayName } from "shared/utils/company-display-name"
import { getLastStatusEvent } from "shared/utils/get-last-status-event"
import { logger } from "@/common/logger"
import { asyncForEach } from "@/common/utils/async-utils"
import { getEmailLogos } from "@/common/utils/email-logos"
import { getStaticFilePath } from "@/common/utils/get-static-file-path"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { sentryCaptureException } from "@/common/utils/sentry-utils"
import { notifyToSlack } from "@/common/utils/slack-utils"
import { sanitizeTextField } from "@/common/utils/string-utils"
import config from "@/config"
import { userWithAccountToUserForToken } from "@/security/access-token.service"
import { createRedirectMagicLink } from "@/services/app-links.service"
import { isEmailBlacklisted } from "@/services/application.service"
import { buildEstablishmentId } from "@/services/etablissement.service"
import mailer from "@/services/mailer.service"
import { SENT_TO_COMPANY_FILTER } from "@/services/sent-to-company.filter"

// Règles d'envoi du ticket besoin #5786, évaluées chaque jour par recruteur, toutes offres actives confondues.
export const REMINDER_MIN_PENDING_APPLICATIONS = 10
export const REMINDER_MIN_DAYS_SINCE_LAST_ACTIVITY = 7
export const REMINDER_MAX_DAYS_SINCE_LAST_ACTIVITY = 30
export const REMINDER_DAYS_BETWEEN_SENDS = 7
const REMINDER_MAX_OFFER_BLOCKS = 5
const REMINDER_DISPLAYED_FIRST_NAMES = 3

const PARIS_TIMEZONE = "Europe/Paris"

type ReminderRank = IApplicationRecruiterReminder["rank"]
type ReminderRecipient = "recruteur" | "cfa"
type ReminderLink = "voir-candidatures" | "cloturer-recrutement" | "acces-espace-pro"

export const getReminderUtmCampaign = (recipient: ReminderRecipient, rank: ReminderRank, link: ReminderLink) => `lba_${recipient}-relance-candidatures-envoi${rank}_${link}`

const withReminderUtm = (path: string, campaign: string) => {
  const url = new URL(path, config.publicUrl)
  url.searchParams.set("utm_source", "lba")
  url.searchParams.set("utm_medium", "email")
  url.searchParams.set("utm_campaign", campaign)
  return `${url.pathname}${url.search}`
}

// Écart en jours calendaires à Paris : le cron ne tourne pas à la seconde près, un écart en heures
// ferait glisser d'un jour un envoi dû « 7 jours après ».
const daysBetween = (from: Date, to: Date) => dayjs(to).tz(PARIS_TIMEZONE).startOf("day").diff(dayjs(from).tz(PARIS_TIMEZONE).startOf("day"), "day")

/**
 * Envoi dû aujourd'hui pour un recruteur, ou null.
 * - lastActivity : dernière candidature traitée, par une réponse ou par la clôture d'une offre. Un recruteur
 *   qui n'a jamais rien traité n'est pas relancé.
 * - lastReminder : une relance antérieure à lastActivity appartient à un cycle terminé, la réponse du
 *   recruteur en ouvre un nouveau.
 * - ignoreDelays : seuls le seuil de candidatures et l'ordre des envois comptent
 *   (cf. recruiterPendingApplicationsReminderWithoutDelaysJob).
 */
export const getReminderRankToSend = ({
  now,
  pendingCount,
  lastActivity,
  lastReminder,
  ignoreDelays = false,
}: {
  now: Date
  pendingCount: number
  lastActivity: Date | null
  lastReminder: IApplicationRecruiterReminder | null
  ignoreDelays?: boolean
}): ReminderRank | null => {
  if (pendingCount < REMINDER_MIN_PENDING_APPLICATIONS) return null
  if (!ignoreDelays) {
    if (!lastActivity) return null
    const daysSinceLastActivity = daysBetween(lastActivity, now)
    if (daysSinceLastActivity < REMINDER_MIN_DAYS_SINCE_LAST_ACTIVITY || daysSinceLastActivity > REMINDER_MAX_DAYS_SINCE_LAST_ACTIVITY) return null
  }
  const currentCycleReminder = lastReminder && (!lastActivity || lastReminder.sent_at > lastActivity) ? lastReminder : null
  if (!currentCycleReminder) return 1
  if (currentCycleReminder.rank !== 1) return null
  return ignoreDelays || daysBetween(currentCycleReminder.sent_at, now) >= REMINDER_DAYS_BETWEEN_SENDS ? 2 : null
}

/** Prénom affichable : une saisie tout en majuscules ou tout en minuscules est remise en casse de prénom. */
export const formatApplicantFirstName = (firstname: string | null | undefined): string | null => {
  const trimmed = firstname?.trim().replace(/\s+/g, " ")
  if (!trimmed) return null
  if (trimmed !== trimmed.toLocaleUpperCase("fr") && trimmed !== trimmed.toLocaleLowerCase("fr")) return trimmed
  return trimmed.toLocaleLowerCase("fr").replace(/(^|[\s'-])(\p{L})/gu, (_match, separator: string, letter: string) => `${separator}${letter.toLocaleUpperCase("fr")}`)
}

export const formatCandidatesLabel = (firstNames: string[], pendingCount: number) => {
  const names = firstNames.slice(0, REMINDER_DISPLAYED_FIRST_NAMES)
  if (!names.length) return `${pendingCount} candidats`
  return `${names.join(", ")} et ${pendingCount - names.length} autres candidats`
}

const formatDay = (date: Date, withYear: boolean) => {
  const parisDate = dayjs(date).tz(PARIS_TIMEZONE)
  return `${parisDate.date() === 1 ? "1er" : parisDate.date()} ${parisDate.format(withYear ? "MMMM YYYY" : "MMMM")}`
}

type ActiveJob = Pick<
  IJobsPartnersOfferPrivate,
  "_id" | "managed_by" | "is_delegated" | "offer_title" | "workplace_siret" | "workplace_name" | "workplace_brand" | "workplace_legal_name"
>
type PendingJob = ActiveJob & { pendingCount: number; oldest: Date }

const getPendingFilter = (jobIds: ObjectId[], now: Date) => ({
  job_id: { $in: jobIds },
  ...SENT_TO_COMPANY_FILTER,
  company_recruitment_intention: null,
  // Borne la sélection à l'instant du job : le comptage, l'e-mail et la trace portent sur les mêmes candidatures.
  created_at: { $lte: now },
})

const getPendingJobs = async (now: Date): Promise<PendingJob[]> => {
  const activeJobs = await getDbCollection("jobs_partners")
    .find<ActiveJob>(
      { partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, offer_status: JOB_STATUS_ENGLISH.ACTIVE, offer_expiration: { $gt: now }, managed_by: { $ne: null } },
      {
        projection: { managed_by: 1, is_delegated: 1, offer_title: 1, workplace_siret: 1, workplace_name: 1, workplace_brand: 1, workplace_legal_name: 1 },
      }
    )
    .toArray()
  const pendingByJob = await getDbCollection("applications")
    .aggregate<{ _id: ObjectId; pendingCount: number; oldest: Date }>([
      {
        $match: getPendingFilter(
          activeJobs.map((job) => job._id),
          now
        ),
      },
      { $group: { _id: "$job_id", pendingCount: { $sum: 1 }, oldest: { $min: "$created_at" } } },
    ])
    .toArray()
  const pendingByJobId = new Map(pendingByJob.map((pending) => [pending._id.toString(), pending]))
  return activeJobs.flatMap((job) => {
    const pending = pendingByJobId.get(job._id.toString())
    return pending ? [{ ...job, pendingCount: pending.pendingCount, oldest: pending.oldest }] : []
  })
}

/** Dernière candidature traitée et dernière relance, sur toutes les offres LBA du recruteur, closes comprises. */
const getRecruiterReminderState = async (userId: ObjectId) => {
  const jobs = await getDbCollection("jobs_partners")
    .find({ partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, managed_by: userId }, { projection: { offer_status: 1, offer_status_history: 1, updated_at: 1 } })
    .toArray()
  const jobIds = jobs.map((job) => job._id)
  const [lastReply] = await getDbCollection("applications")
    .find({ job_id: { $in: jobIds }, company_recruitment_intention_date: { $ne: null } }, { projection: { company_recruitment_intention_date: 1 } })
    .sort({ company_recruitment_intention_date: -1 })
    .limit(1)
    .toArray()
  const [lastReminder] = await getDbCollection("applications")
    .aggregate<IApplicationRecruiterReminder>([
      { $match: { job_id: { $in: jobIds }, "recruiter_reminders.0": { $exists: true } } },
      { $unwind: "$recruiter_reminders" },
      { $replaceRoot: { newRoot: "$recruiter_reminders" } },
      { $sort: { sent_at: -1, rank: -1 } },
      { $limit: 1 },
    ])
    .toArray()
  const activityDates = [lastReply?.company_recruitment_intention_date, ...jobs.map((job) => getOfferClosure(job)?.date)].filter((date) => date instanceof Date)
  const lastActivity = activityDates.length ? new Date(Math.max(...activityDates.map((date) => date.getTime()))) : null
  return { lastActivity, lastReminder: lastReminder ?? null }
}

/** Prénoms des candidatures en attente les plus anciennes : celles dont le prénom est inexploitable sont passées. */
const getOldestPendingFirstNames = async (jobIds: ObjectId[], now: Date) => {
  const applicants = await getDbCollection("applications")
    .aggregate<{ firstname?: string | null }>([
      { $match: getPendingFilter(jobIds, now) },
      { $sort: { created_at: 1 } },
      { $limit: REMINDER_MIN_PENDING_APPLICATIONS },
      { $lookup: { from: "applicants", localField: "applicant_id", foreignField: "_id", as: "applicant" } },
      { $project: { _id: 0, firstname: { $first: "$applicant.firstname" } } },
    ])
    .toArray()
  return applicants.flatMap(({ firstname }) => formatApplicantFirstName(firstname) ?? []).slice(0, REMINDER_DISPLAYED_FIRST_NAMES)
}

const buildReminderEmail = ({ user, jobs, rank, firstNames }: { user: IUserWithAccount; jobs: PendingJob[]; rank: ReminderRank; firstNames: string[] }) => {
  const isCfa = Boolean(jobs[0]?.is_delegated)
  const recipient: ReminderRecipient = isCfa ? "cfa" : "recruteur"
  const userForToken = userWithAccountToUserForToken(user)
  const pendingCount = jobs.reduce((total, job) => total + job.pendingCount, 0)
  const oldest = new Date(Math.min(...jobs.map((job) => job.oldest.getTime())))
  const hasSeveralOffers = jobs.length > 1
  const magicLink = (path: string, link: ReminderLink) => createRedirectMagicLink(userForToken, withReminderUtm(path, getReminderUtmCampaign(recipient, rank, link)))
  const homePath = isCfa ? "/espace-pro/cfa" : "/espace-pro/entreprise"

  const offres = [...jobs]
    .sort((a, b) => b.pendingCount - a.pendingCount || a.oldest.getTime() - b.oldest.getTime())
    .slice(0, REMINDER_MAX_OFFER_BLOCKS)
    .map((job) => {
      // Sans SIRET, pas d'identifiant d'établissement : le CFA arrive sur son accueil.
      const dashboardPath = isCfa && job.workplace_siret ? `/espace-pro/cfa/entreprise/${buildEstablishmentId(user._id, job.workplace_siret)}` : homePath
      const isSingle = job.pendingCount === 1
      const hasJobPages = !isCfa || Boolean(job.workplace_siret)
      return {
        company_name: isCfa ? getWorkplaceDisplayName(job) : null,
        title: job.offer_title,
        pending_label: isSingle ? "1 candidature en attente" : `${job.pendingCount} candidatures en attente`,
        oldest_label: isSingle ? `reçue le ${formatDay(job.oldest, true)}` : `la plus ancienne reçue le ${formatDay(job.oldest, true)}`,
        view_label: isSingle ? "Voir la candidature" : `Voir les ${job.pendingCount} candidatures`,
        view_url: magicLink(hasJobPages ? `${dashboardPath}/offre/${job._id}/candidatures` : homePath, "voir-candidatures"),
        close_url: magicLink(hasJobPages ? `${dashboardPath}?action=cloturer&jobId=${job._id}` : homePath, "cloturer-recrutement"),
      }
    })

  const ownOffersLabel = hasSeveralOffers ? "vos offres" : "votre offre"
  const previews: Record<ReminderRank, string> = {
    1: `La plus ancienne a été reçue le ${formatDay(oldest, false)}. ${isCfa ? "Répondez aux candidats ou clôturez une offre en un clic." : `Répondez ou clôturez ${ownOffersLabel} en un clic.`}`,
    2: isCfa ? "Recrutement terminé ou arrêté chez un partenaire ? Clôturez l'offre en un clic." : `Recrutement terminé ou arrêté ? Clôturez ${ownOffersLabel} en un clic.`,
  }

  const subject = `${pendingCount} candidats attendent ${rank === 2 ? "toujours " : ""}votre réponse`

  return {
    subject,
    data: {
      title: subject,
      images: getEmailLogos(),
      preview: previews[rank],
      first_name: sanitizeTextField(user.first_name),
      last_name: sanitizeTextField(user.last_name),
      is_first_send: rank === 1,
      is_cfa: isCfa,
      has_several_offers: hasSeveralOffers,
      candidates_label: formatCandidatesLabel(firstNames, pendingCount),
      oldest_date: formatDay(oldest, true),
      offres,
      home_url: magicLink(homePath, "acces-espace-pro"),
      publicEmail: config.publicEmail,
    },
  }
}

const isActiveUser = (user: IUserWithAccount) => getLastStatusEvent(user.status)?.status === UserEventType.ACTIF

const sendPendingApplicationsReminders = async ({ ignoreDelays }: { ignoreDelays: boolean }) => {
  const now = new Date()
  const pendingJobs = await getPendingJobs(now)
  const jobsByUser = Object.values(groupBy(pendingJobs, (job) => job.managed_by)).filter(
    (jobs) => jobs.reduce((total, job) => total + job.pendingCount, 0) >= REMINDER_MIN_PENDING_APPLICATIONS
  )

  const sent: Record<ReminderRank, number> = { 1: 0, 2: 0 }
  let errors = 0

  await asyncForEach(jobsByUser, async (jobs) => {
    const userId = jobs[0].managed_by
    try {
      if (!userId) return
      const { lastActivity, lastReminder } = await getRecruiterReminderState(userId)
      const pendingCount = jobs.reduce((total, job) => total + job.pendingCount, 0)
      const rank = getReminderRankToSend({ now, pendingCount, lastActivity, lastReminder, ignoreDelays })
      if (!rank) return

      const user = await getDbCollection("userswithaccounts").findOne({ _id: userId })
      if (!user || !isActiveUser(user) || (await isEmailBlacklisted(user.email))) return

      const jobIds = jobs.map((job) => job._id)
      const { subject, data } = buildReminderEmail({ user, jobs, rank, firstNames: await getOldestPendingFirstNames(jobIds, now) })

      // Trace posée avant l'envoi, retirée s'il échoue : un arrêt entre les deux fait perdre une relance
      // plutôt que d'en envoyer deux.
      const reminder: IApplicationRecruiterReminder = { rank, sent_at: now }
      await getDbCollection("applications").updateMany(getPendingFilter(jobIds, now), { $push: { recruiter_reminders: reminder } })
      try {
        await mailer.sendEmail({ to: user.email, subject, template: getStaticFilePath("./templates/mail-relance-candidatures-recruteur.mjml.ejs"), data })
      } catch (err) {
        await getDbCollection("applications").updateMany({ job_id: { $in: jobIds }, recruiter_reminders: reminder }, { $pull: { recruiter_reminders: reminder } })
        throw err
      }
      sent[rank]++
    } catch (err) {
      errors++
      logger.error(err, `Relance des candidatures en attente : échec pour le recruteur ${userId}`)
      sentryCaptureException(err)
    }
  })

  // Recruteurs évalués et durée : chaque recruteur au-dessus du seuil est réévalué tous les jours, envoi ou non.
  const evaluatedRecruiters = jobsByUser.length
  const durationInSeconds = Math.round((Date.now() - now.getTime()) / 1000)
  const message = `*${sent[1]}* premier(s) envoi(s), *${sent[2]}* second(s) envoi(s), ${errors} erreur(s), sur ${evaluatedRecruiters} recruteur(s) ayant au moins ${REMINDER_MIN_PENDING_APPLICATIONS} candidatures en attente. Durée : ${durationInSeconds} s.`
  logger.info(`Relance des candidatures en attente : ${message}`)
  await notifyToSlack({ subject: `RELANCE CANDIDATURES EN ATTENTE${ignoreDelays ? " (sans délais)" : ""}`, message, error: errors > 0 })
  return { sent, errors, evaluatedRecruiters, durationInSeconds }
}

export const recruiterPendingApplicationsReminderJob = async () => sendPendingApplicationsReminders({ ignoreDelays: false })

const WITHOUT_DELAYS_ENVS: (typeof config.env)[] = ["local", "recette", "preview"]

// Recette des deux envois sans attendre 7 jours : un lancement envoie la relance suivante du cycle de chaque
// recruteur. Gardé ici et pas seulement côté UI : la route d'admin et la CLI l'appellent aussi.
export const recruiterPendingApplicationsReminderWithoutDelaysJob = async () => {
  if (!WITHOUT_DELAYS_ENVS.includes(config.env)) {
    throw new Error("recruiterPendingApplicationsReminderWithoutDelaysJob: réservé aux environnements local, recette et preview")
  }
  return sendPendingApplicationsReminders({ ignoreDelays: true })
}
