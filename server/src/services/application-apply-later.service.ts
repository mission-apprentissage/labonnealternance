import { badRequest } from "@hapi/boom"
import { isEmailBurner } from "burner-email-providers"
import { ObjectId } from "mongodb"
import { JOB_STATUS_ENGLISH } from "shared"
import { getApplicantQuestions } from "shared/constants/applicant-questions"
import { BusinessErrorCodes } from "shared/constants/error-codes"
import { LBA_ITEM_TYPE, UNKNOWN_COMPANY } from "shared/constants/lbaitem"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { getJobCompanyDisplayName } from "shared/utils/company-display-name"
import { isOfferExpired } from "shared/utils/offer-expiration"
import { logger } from "@/common/logger"
import { getEmailLogos } from "@/common/utils/email-logos"
import { getStaticFilePath } from "@/common/utils/get-static-file-path"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"
import { isEmailBlacklisted } from "./application.service"
import { buildLbaUrlFromJob } from "./jobs/job-opportunity/job-opportunity.service"
import mailer from "./mailer.service"

// cf. docs/developpement/tracking-matomo.md §8 : lba_<destinataire>-<message>_<lien>
export const APPLY_LATER_UTM_CAMPAIGNS = {
  offre: "lba_candidat-postuler-plus-tard_lien-offre",
  entreprise: "lba_candidat-postuler-plus-tard_lien-entreprise",
  home: "lba_candidat-postuler-plus-tard_lien-home",
  faq: "lba_candidat-postuler-plus-tard_faq",
  confidentialite: "lba_candidat-postuler-plus-tard_politique-confidentialite",
} as const

const buildUtmQuery = (utm_campaign: string) => new URLSearchParams({ utm_source: "lba", utm_medium: "email", utm_campaign })

// Corse : 2A sous 20200, 2B au-delà. Outre-mer : département sur trois chiffres.
export const getDepartmentFromZipcode = (zipcode: string | null | undefined): string | null => {
  if (!zipcode || !/^\d{5}$/.test(zipcode)) return null
  if (zipcode.startsWith("20")) return Number(zipcode) < 20200 ? "2A" : "2B"
  if (zipcode.startsWith("97") || zipcode.startsWith("98")) return zipcode.slice(0, 3)
  return zipcode.slice(0, 2)
}

export const formatJobLocation = ({
  workplace_address_city,
  workplace_address_zipcode,
}: Pick<IJobsPartnersOfferPrivate, "workplace_address_city" | "workplace_address_zipcode">) => {
  if (!workplace_address_city) return null
  const department = getDepartmentFromZipcode(workplace_address_zipcode)
  return department ? `${workplace_address_city} (${department})` : workplace_address_city
}

export const buildApplyLaterUrl = (job: Parameters<typeof buildLbaUrlFromJob>[0]) => {
  const url = new URL(buildLbaUrlFromJob(job))
  const campaign = job.partner_label === JOBPARTNERS_LABEL.RECRUTEURS_LBA ? APPLY_LATER_UTM_CAMPAIGNS.entreprise : APPLY_LATER_UTM_CAMPAIGNS.offre
  for (const [key, value] of buildUtmQuery(campaign)) url.searchParams.set(key, value)
  return url.toString()
}

/**
 * Envoie au candidat le lien d'une offre, ou d'une entreprise pour une candidature spontanée, pour qu'il y postule
 * plus tard (#5990). L'adresse n'est pas conservée.
 */
export const sendApplyLaterEmail = async ({ applicant_email, jobId }: { applicant_email: string; jobId: string }) => {
  if (isEmailBurner(applicant_email)) {
    throw badRequest(BusinessErrorCodes.BURNER)
  }

  const job = await getDbCollection("jobs_partners").findOne({ _id: new ObjectId(jobId) })
  if (!job) {
    throw badRequest(BusinessErrorCodes.NOTFOUND)
  }
  if (job.offer_status !== JOB_STATUS_ENGLISH.ACTIVE || isOfferExpired(job.offer_expiration)) {
    throw badRequest(BusinessErrorCodes.EXPIRED)
  }

  // Adresse en hard bounce : rien n'est envoyé, sans le signaler au candidat, comme pour les autres e-mails transactionnels.
  if (await isEmailBlacklisted(applicant_email.toLowerCase())) {
    logger.info({ jobId }, "apply-later : adresse en liste noire, e-mail non envoyé")
    return
  }

  const isSpontaneous = job.partner_label === JOBPARTNERS_LABEL.RECRUTEURS_LBA
  const jobType = isSpontaneous
    ? LBA_ITEM_TYPE.RECRUTEURS_LBA
    : job.partner_label === JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA
      ? LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA
      : LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES
  const { questions, askedBy } = getApplicantQuestions(jobType, job.to_applicant_questions)
  const companyName = getJobCompanyDisplayName(job) ?? UNKNOWN_COMPANY

  await mailer.sendEmail({
    to: applicant_email,
    subject: isSpontaneous
      ? `Votre candidature spontanée chez ${companyName} : postulez quand vous êtes prêt(e)`
      : `Votre offre en alternance chez ${companyName} : postulez quand vous êtes prêt(e)`,
    template: getStaticFilePath("./templates/mail-candidat-postuler-plus-tard.mjml.ejs"),
    data: {
      images: getEmailLogos(),
      publicEmail: config.publicEmail,
      is_spontaneous: isSpontaneous,
      job_title: job.offer_title,
      company_name: companyName,
      location: formatJobLocation(job),
      applyUrl: buildApplyLaterUrl(job),
      applicant_questions: questions,
      // Les questions du recruteur sont obligatoires, celles de LBA facultatives (cf. getApplicantQuestions).
      are_answers_required: askedBy === "recruiter",
      homeUtm: buildUtmQuery(APPLY_LATER_UTM_CAMPAIGNS.home).toString(),
      faqUtm: buildUtmQuery(APPLY_LATER_UTM_CAMPAIGNS.faq).toString(),
      privacyUtm: buildUtmQuery(APPLY_LATER_UTM_CAMPAIGNS.confidentialite).toString(),
    },
  })
}
