import { internal } from "@hapi/boom"
import dayjs from "shared/helpers/dayjs"
import { CLOSURE_MOTIF_PRESELECTION, JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferHistoryEvent, IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import type { IUserWithAccount } from "shared/models/user-with-account.model"
import { getWorkplaceDisplayName } from "shared/utils/company-display-name"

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
import { createCancelJobLink, createRedirectMagicLink } from "@/services/app-links.service"
import { getApplicationByJobCount } from "@/services/application.service"
import { getEspaceProHomePath, getOfferDashboardPath, getUtmRecipient, withEmailUtm } from "@/services/application-count-reminder.service"
import { JOB_AUTO_CLOSURE_ORIGIN } from "@/services/job-partner-status.service"
import mailer from "@/services/mailer.service"

const PARIS_TIMEZONE = "Europe/Paris"
const AUTO_CLOSURE_ORIGINS: string[] = Object.values(JOB_AUTO_CLOSURE_ORIGIN)

type AutoClosureLink = "pourvue-avec-lba" | "pourvue-autre-moyen" | "nouvelle-offre" | "autre-raison"

// Campagnes du board design (#5863), communes à l'expiration et au seuil de candidatures.
const getUtmCampaign = (job: IJobsPartnersOfferPrivate, link: AutoClosureLink) => `lba_${getUtmRecipient(job)}-offre-expiree-auto_${link}`
const buildUtm = (job: IJobsPartnersOfferPrivate, link: AutoClosureLink) => ({ utm_source: "lba", utm_medium: "email", utm_campaign: getUtmCampaign(job, link) })

/**
 * Clôture automatique qui attend la réponse du recruteur : la dernière entrée de l'historique, tant qu'il n'a pas
 * répondu (cf. closeOffreWithMotif). Une offre expirée en modération n'a jamais été visible : rien à lui annoncer.
 */
export const getAutoClosureAwaitingAnswer = (job: Pick<IJobsPartnersOfferPrivate, "offer_status_history">): IJobsPartnersOfferHistoryEvent | null => {
  const history = job.offer_status_history
  const last = history.at(-1)
  if (!last || !AUTO_CLOSURE_ORIGINS.includes(last.granted_by)) return null
  if (history.at(-2)?.status === JOB_STATUS_ENGLISH.EN_MODERATION) return null
  return last
}

const buildLinks = (user: IUserWithAccount, job: IJobsPartnersOfferPrivate) => {
  const userForToken = userWithAccountToUserForToken(user)
  const jobId = job._id.toString()
  const dashboardPath = getOfferDashboardPath(user._id, job)
  const newOfferPath = dashboardPath ? `${dashboardPath}/creation-offre` : getEspaceProHomePath(job)
  return {
    pourvueAvecLba: createCancelJobLink(userForToken, jobId, buildUtm(job, "pourvue-avec-lba"), CLOSURE_MOTIF_PRESELECTION.POURVUE_AVEC_LBA),
    pourvueAutreMoyen: createCancelJobLink(userForToken, jobId, buildUtm(job, "pourvue-autre-moyen"), CLOSURE_MOTIF_PRESELECTION.POURVUE_AUTRE_MOYEN),
    nouvelleOffre: createRedirectMagicLink(userForToken, withEmailUtm(newOfferPath, getUtmCampaign(job, "nouvelle-offre"))),
    autreRaison: createCancelJobLink(userForToken, jobId, buildUtm(job, "autre-raison")),
  }
}

const sendEmail = async (job: IJobsPartnersOfferPrivate, closedAt: Date, applicationsCount: number) => {
  const user = job.managed_by ? await getDbCollection("userswithaccounts").findOne({ _id: job.managed_by }) : null
  if (!user) {
    throw internal(`inattendu : impossible de trouver l'utilisateur gérant l'offre avec id=${job._id}`)
  }
  await mailer.sendEmail({
    to: user.email,
    subject: "Votre offre n'est plus en ligne : avez-vous trouvé votre alternant ?",
    template: getStaticFilePath("./templates/mail-offre-cloturee-auto.mjml.ejs"),
    data: {
      images: getEmailLogos(),
      first_name: sanitizeTextField(user.first_name),
      establishment_raison_sociale: getWorkplaceDisplayName(job) ?? "",
      offre: {
        job_title: job.offer_title,
        rome_appellation_label: job.offer_rome_appellation,
        job_type: job.contract_type.join(", "),
        closed_since: dayjs(closedAt).tz(PARIS_TIMEZONE).format("D MMMM YYYY"),
        applications_count: applicationsCount,
        links: buildLinks(user, job),
      },
      publicEmail: config.publicEmail,
    },
  })
}

const WITH_TODAY_ENVS: (typeof config.env)[] = ["local", "recette", "preview"]

/**
 * Un email par offre LBA close automatiquement la veille, par expiration ou au seuil de candidatures (#5863), qui demande
 * au recruteur l'issue de son recrutement. `includeToday` ajoute les clôtures du jour, pour la recette.
 */
export const sendAutoClosedOffersEmails = async ({ includeToday = false }: { includeToday?: boolean } = {}) => {
  if (includeToday && !WITH_TODAY_ENVS.includes(config.env)) {
    throw new Error("sendAutoClosedOffersEmails: includeToday est réservé aux environnements local, recette et preview")
  }
  const now = new Date()
  const todayStart = dayjs(now).tz(PARIS_TIMEZONE).startOf("day")
  const from = todayStart.subtract(1, "day").toDate()
  const to = includeToday ? now : todayStart.toDate()

  const candidates = await getDbCollection("jobs_partners")
    .find({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ANNULEE,
      managed_by: { $ne: null },
      // Toute écriture du statut rafraîchit updated_at (cf. buildJobStatusChangeUpdate) : borne servie par l'index.
      updated_at: { $gte: from },
      offer_status_history: { $elemMatch: { granted_by: { $in: AUTO_CLOSURE_ORIGINS }, date: { $gte: from, $lt: to } } },
    })
    .toArray()

  const jobs = candidates.flatMap((job) => {
    const closure = getAutoClosureAwaitingAnswer(job)
    if (!closure || closure.date < from || closure.date >= to) return []
    if (job.relance_mail_cloture_automatique && job.relance_mail_cloture_automatique >= closure.date) return []
    return [{ job, closedAt: closure.date }]
  })

  const applicationCounts = await getApplicationByJobCount(jobs.map(({ job }) => job._id))
  const countByJobId = new Map(applicationCounts.map(({ _id, count }) => [_id, count]))

  let sent = 0
  let errors = 0
  await asyncForEach(jobs, async ({ job, closedAt }) => {
    const sentAt = new Date()
    const previous = job.relance_mail_cloture_automatique ?? null
    // Trace posée avant l'envoi, remise à sa valeur s'il échoue : deux exécutions concurrentes n'envoient qu'un email.
    const { modifiedCount } = await getDbCollection("jobs_partners").updateOne(
      { _id: job._id, relance_mail_cloture_automatique: previous },
      { $set: { relance_mail_cloture_automatique: sentAt } }
    )
    if (!modifiedCount) return
    try {
      await sendEmail(job, closedAt, countByJobId.get(job._id.toString()) ?? 0)
      sent++
    } catch (err) {
      errors++
      await getDbCollection("jobs_partners").updateOne({ _id: job._id, relance_mail_cloture_automatique: sentAt }, { $set: { relance_mail_cloture_automatique: previous } })
      logger.error(err, `sendAutoClosedOffersEmails: offre id=${job._id}, erreur`)
      sentryCaptureException(err)
    }
  })

  const message = `*${sent} email(s)* envoyés pour ${jobs.length} offre(s) close(s) automatiquement, ${errors} erreur(s).`
  logger.info(`Email après clôture automatique : ${message}`)
  await notifyToSlack({ subject: "EMAIL APRÈS CLÔTURE AUTOMATIQUE", message, error: errors > 0 })
  return { sent, errors, offers: jobs.length }
}
