import { internal } from "@hapi/boom"
import type { ObjectId } from "mongodb"
import { CLOSURE_MOTIF_PRESELECTION, JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import type { IUserWithAccount } from "shared/models/user-with-account.model"
import { getWorkplaceDisplayName } from "shared/utils/company-display-name"

import { getEmailLogos } from "@/common/utils/email-logos"
import { getStaticFilePath } from "@/common/utils/get-static-file-path"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { sanitizeTextField } from "@/common/utils/string-utils"
import config from "@/config"
import { userWithAccountToUserForToken } from "@/security/access-token.service"
import { createRedirectMagicLink } from "@/services/app-links.service"
import { buildEstablishmentId } from "@/services/etablissement.service"
import mailer from "@/services/mailer.service"
import { SENT_TO_COMPANY_FILTER } from "@/services/sent-to-company.filter"

/** Nombre de candidatures à partir duquel le recruteur est invité à clôturer son offre, avant sa clôture automatique (#5865). */
export const APPLICATION_COUNT_REMINDER_THRESHOLD = 60

/**
 * Tableau de bord où se gère l'offre. Sans SIRET, un CFA n'a pas d'identifiant d'établissement pour l'entreprise
 * gérée : null, le lien mène alors à son accueil.
 */
export const getOfferDashboardPath = (userId: ObjectId, job: Pick<IJobsPartnersOfferPrivate, "is_delegated" | "workplace_siret">): string | null => {
  if (!job.is_delegated) return "/espace-pro/entreprise"
  return job.workplace_siret ? `/espace-pro/cfa/entreprise/${buildEstablishmentId(userId, job.workplace_siret)}` : null
}

export const getEspaceProHomePath = (job: Pick<IJobsPartnersOfferPrivate, "is_delegated">) => (job.is_delegated ? "/espace-pro/cfa" : "/espace-pro/entreprise")

/** Chemin interne avec ses UTM : l'authentification ne reporte que `redirect` (cf. createRedirectMagicLink). */
export const withEmailUtm = (path: string, utmCampaign: string) => {
  const url = new URL(path, config.publicUrl)
  url.searchParams.set("utm_source", "lba")
  url.searchParams.set("utm_medium", "email")
  url.searchParams.set("utm_campaign", utmCampaign)
  return `${url.pathname}${url.search}`
}

/** Destinataire porté par utm_campaign, comme les relances de candidatures en attente (cf. getReminderUtmCampaign). */
export const getUtmRecipient = (job: Pick<IJobsPartnersOfferPrivate, "is_delegated">) => (job.is_delegated ? "cfa" : "recruteur")

const getUtmCampaign = (job: IJobsPartnersOfferPrivate, link: "cloturer" | "voir-candidatures") => `lba_${getUtmRecipient(job)}-seuil-60-candidatures_${link}`

const buildLinks = (user: IUserWithAccount, job: IJobsPartnersOfferPrivate) => {
  const userForToken = userWithAccountToUserForToken(user)
  const dashboardPath = getOfferDashboardPath(user._id, job)
  const homePath = getEspaceProHomePath(job)
  const closePath = dashboardPath ? `${dashboardPath}?action=cloturer&jobId=${job._id}&motif=${CLOSURE_MOTIF_PRESELECTION.ASSEZ_DE_CANDIDATURES}` : homePath
  // La liste des candidatures n'a pas de filtre « en attente » : le lien ouvre la liste entière.
  const applicationsPath = dashboardPath ? `${dashboardPath}/offre/${job._id}/candidatures` : homePath
  return {
    cloturer: createRedirectMagicLink(userForToken, withEmailUtm(closePath, getUtmCampaign(job, "cloturer"))),
    voirCandidatures: createRedirectMagicLink(userForToken, withEmailUtm(applicationsPath, getUtmCampaign(job, "voir-candidatures"))),
  }
}

const sendEmail = async (job: IJobsPartnersOfferPrivate, applicationsCount: number) => {
  const user = job.managed_by ? await getDbCollection("userswithaccounts").findOne({ _id: job.managed_by }) : null
  if (!user) {
    throw internal(`inattendu : impossible de trouver l'utilisateur gérant l'offre avec id=${job._id}`)
  }
  const pendingCount = await getDbCollection("applications").countDocuments({ job_id: job._id, ...SENT_TO_COMPANY_FILTER, company_recruitment_intention: null })

  await mailer.sendEmail({
    to: user.email,
    subject: `Votre offre a reçu ${applicationsCount} candidatures`,
    template: getStaticFilePath("./templates/mail-offre-candidatures-recues.mjml.ejs"),
    data: {
      images: getEmailLogos(),
      first_name: sanitizeTextField(user.first_name),
      establishment_raison_sociale: getWorkplaceDisplayName(job) ?? "",
      offre: {
        job_title: job.offer_title,
        rome_appellation_label: job.offer_rome_appellation,
        job_type: job.contract_type.join(", "),
        applications_count: applicationsCount,
        pending_count: pendingCount,
        links: buildLinks(user, job),
      },
      publicEmail: config.publicEmail,
    },
  })
}

/**
 * Envoi unique par offre LBA active, au dépôt de la candidature qui atteint le seuil et par le cron
 * closeJobsPartnersOnApplicationThreshold, qui rattrape les envois manqués. La trace est posée avant l'envoi et
 * retirée s'il échoue : deux déclencheurs simultanés n'envoient qu'un email. Renvoie true si l'email est parti.
 */
export const sendApplicationCountReminder = async (jobId: ObjectId, applicationsCount: number): Promise<boolean> => {
  const sentAt = new Date()
  const job = await getDbCollection("jobs_partners").findOneAndUpdate(
    {
      _id: jobId,
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      managed_by: { $ne: null },
      relance_mail_seuil_candidatures: null,
    },
    { $set: { relance_mail_seuil_candidatures: sentAt } },
    { returnDocument: "after" }
  )
  if (!job) {
    return false
  }
  try {
    await sendEmail(job, applicationsCount)
  } catch (err) {
    await getDbCollection("jobs_partners").updateOne({ _id: jobId, relance_mail_seuil_candidatures: sentAt }, { $set: { relance_mail_seuil_candidatures: null } })
    throw err
  }
  return true
}
