import { internal } from "@hapi/boom"
import type { Filter } from "mongodb"
import { ObjectId } from "mongodb"
import { CFA, ENTREPRISE } from "shared"
import dayjs from "shared/helpers/dayjs"
import { CLOSURE_MOTIF_PRESELECTION, JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL, OFFER_EXPIRATION_REMINDER_TYPE } from "shared/models/jobs-partners.model"
import type { IUserWithAccount } from "shared/models/user-with-account.model"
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
import { createAuthMagicLink, createCloturerOffreMagicLink, createProlongerOffreLink } from "@/services/app-links.service"
import { getApplicationByJobCount } from "@/services/application.service"
import { buildEstablishmentId } from "@/services/etablissement.service"
import mailer from "@/services/mailer.service"

const getReminderCompanyName = ({
  workplace_name,
  workplace_brand,
  workplace_legal_name,
}: Pick<IJobsPartnersOfferPrivate, "workplace_name" | "workplace_brand" | "workplace_legal_name">) => {
  // Chaîne de repli en `||` : workplace_name est sanitizé côté pipeline et peut valoir "" (cf.
  // formatTextFieldsJobsPartners), ce qui court-circuiterait le repli sur brand / raison sociale.
  return workplace_name || workplace_brand || workplace_legal_name || ""
}

const UTM_CAMPAIGN_PREFIX = {
  [OFFER_EXPIRATION_REMINDER_TYPE.J7]: "lba_expiration-offre-j7",
  [OFFER_EXPIRATION_REMINDER_TYPE.J1]: "lba_expiration-offre-j1",
} as const satisfies Record<OFFER_EXPIRATION_REMINDER_TYPE, string>

const buildUtm = (reminderType: OFFER_EXPIRATION_REMINDER_TYPE, link: "pourvue-avec-lba" | "pourvue-autre-moyen" | "prolonger" | "arret-autre-raison") => ({
  utm_source: "lba",
  utm_medium: "email",
  utm_campaign: `${UTM_CAMPAIGN_PREFIX[reminderType]}_${link}`,
})

const getReminderType = (numberOfDaysToExpirationDate: number): OFFER_EXPIRATION_REMINDER_TYPE | null =>
  numberOfDaysToExpirationDate === 7 ? OFFER_EXPIRATION_REMINDER_TYPE.J7 : numberOfDaysToExpirationDate === 1 ? OFFER_EXPIRATION_REMINDER_TYPE.J1 : null

const buildOfferLinks = (contactUser: IUserWithAccount, job: IJobsPartnersOfferPrivate, reminderType: OFFER_EXPIRATION_REMINDER_TYPE) => {
  const user = userWithAccountToUserForToken(contactUser)
  if (!job.workplace_siret) {
    const connectionUrl = createAuthMagicLink(user)
    return { pourvueAvecLba: connectionUrl, pourvueAutreMoyen: connectionUrl, prolonger: connectionUrl, depublier: connectionUrl }
  }
  const options = {
    jobId: job._id.toString(),
    establishment_id: buildEstablishmentId(contactUser._id, job.workplace_siret),
    userType: job.is_delegated ? CFA : ENTREPRISE,
  }
  return {
    pourvueAvecLba: createCloturerOffreMagicLink(user, { ...options, motif: CLOSURE_MOTIF_PRESELECTION.POURVUE_AVEC_LBA, utm: buildUtm(reminderType, "pourvue-avec-lba") }),
    pourvueAutreMoyen: createCloturerOffreMagicLink(user, {
      ...options,
      motif: CLOSURE_MOTIF_PRESELECTION.POURVUE_AUTRE_MOYEN,
      utm: buildUtm(reminderType, "pourvue-autre-moyen"),
    }),
    prolonger: createProlongerOffreLink(user, { ...options, utm: buildUtm(reminderType, "prolonger") }),
    depublier: createCloturerOffreMagicLink(user, { ...options, utm: buildUtm(reminderType, "arret-autre-raison") }),
  }
}

/**
 * Un email par offre, qui demande au recruteur l'issue de son recrutement (#5861). Le J-1 n'est envoyé que si le
 * recruteur n'a pas répondu au J-7 : une offre clôturée ou prolongée ne remplit plus le critère de date.
 */
export const recruiterOfferExpirationReminderJob = async (numberOfDaysToExpirationDate: number /* number of days to expiration for the reminder email to be sent */) => {
  const reminderType = getReminderType(numberOfDaysToExpirationDate)
  const dateRelanceFieldName =
    reminderType === OFFER_EXPIRATION_REMINDER_TYPE.J1 ? "relance_mail_expiration_J1" : reminderType === OFFER_EXPIRATION_REMINDER_TYPE.J7 ? "relance_mail_expiration_J7" : null
  const additionalFilter: Filter<IJobsPartnersOfferPrivate> = {}
  if (dateRelanceFieldName) {
    additionalFilter[dateRelanceFieldName] = null
  }
  const now = new Date()
  let jobs = await getDbCollection("jobs_partners")
    .find({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_status: JOB_STATUS_ENGLISH.ACTIVE,
      offer_expiration: { $gt: now },
      ...additionalFilter,
    })
    .toArray()

  jobs = jobs.filter((job) => {
    const { offer_status, offer_expiration } = job
    const remainingDays = dayjs(offer_expiration).diff(dayjs(), "days")
    return offer_status === JOB_STATUS_ENGLISH.ACTIVE && remainingDays === numberOfDaysToExpirationDate && (!dateRelanceFieldName || !job[dateRelanceFieldName])
  })

  const nbOffres = jobs.length
  if (nbOffres <= 0) {
    logger.info("Aucune offre à relancer aujourd'hui.")
    await notifyToSlack({ subject: `RELANCE J+${numberOfDaysToExpirationDate}`, message: `Aucune relance à effectuer.` })
    return
  }

  const nbUsers = new Set(jobs.map((job) => job.managed_by?.toString())).size
  logger.info(`${nbOffres} offres relancé aujourd'hui.`)
  await notifyToSlack({
    subject: `RELANCE J+${numberOfDaysToExpirationDate}`,
    message: `*${nbOffres} offres* (${nbUsers} users) ont été relancés.`,
  })

  const applicationCounts = await getApplicationByJobCount(jobs.map((job) => job._id))
  const countByJobId = new Map(applicationCounts.map(({ _id, count }) => [_id, count]))
  // Le gabarit J-7 sert aussi aux seuils passés à la main en ligne de commande.
  const templateType = reminderType ?? OFFER_EXPIRATION_REMINDER_TYPE.J7
  const isRelance = templateType === OFFER_EXPIRATION_REMINDER_TYPE.J1

  await asyncForEach(jobs, async (job) => {
    try {
      const { managed_by } = job
      if (!managed_by) {
        throw new Error(`managed_by vide pour l'offre avec id=${job._id}`)
      }
      const contactUser = await getDbCollection("userswithaccounts").findOne({ _id: new ObjectId(managed_by) })
      if (!contactUser) {
        throw internal(`inattendu : impossible de trouver l'utilisateur gérant l'offre avec id=${job._id}`)
      }
      const publishedSince = job.offer_creation ?? job.created_at
      const sentAt = new Date()

      await mailer.sendEmail({
        to: contactUser.email,
        subject: isRelance ? "Relance : avez-vous trouvé votre alternant ?" : "Avez-vous trouvé votre alternant ?",
        template: getStaticFilePath("./templates/mail-expiration-offres.mjml.ejs"),
        data: {
          images: getEmailLogos(),
          first_name: sanitizeTextField(contactUser.first_name),
          establishment_raison_sociale: getReminderCompanyName(job),
          is_relance: isRelance,
          offre: {
            job_title: job.offer_title,
            rome_appellation_label: job.offer_rome_appellation,
            job_type: job.contract_type.join(", "),
            published_since: dayjs(publishedSince).tz().format("D MMMM YYYY"),
            published_months: Math.max(1, Math.round(dayjs(sentAt).diff(publishedSince, "month", true))),
            applications_count: countByJobId.get(job._id.toString()) ?? 0,
            expiration_date: dayjs(job.offer_expiration).tz().format("D MMMM YYYY"),
            links: buildOfferLinks(contactUser, job, templateType),
          },
          publicEmail: config.publicEmail,
        },
      })
      if (dateRelanceFieldName && reminderType && job.offer_expiration) {
        await getDbCollection("jobs_partners").updateOne(
          { _id: job._id, partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA },
          {
            $set: { [dateRelanceFieldName]: now },
            $push: { offer_expiration_reminders: { type: reminderType, sent_at: sentAt, offer_expiration: job.offer_expiration } },
          }
        )
      }
    } catch (err) {
      const errorMessage = (err && typeof err === "object" && "message" in err && err.message) || err
      logger.error(err)
      logger.error(`Script de relance formulaire: offre id=${job._id}, erreur: ${errorMessage}`)
      sentryCaptureException(err)
    }
  })
}
