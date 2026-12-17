import { badRequest, internal, notFound, serverUnavailable, tooManyRequests } from "@hapi/boom"
import { captureException } from "@sentry/node"
import axios from "axios"
import { isEmailBurner } from "burner-email-providers"
import { fileTypeFromBuffer } from "file-type"
import { ObjectId } from "mongodb"
import type { IApplicant, IApplication, IApplicationApiPrivateOutput, IApplicationApiPublicOutput, IHelloworkApplication } from "shared"
import { ApplicationScanStatus, assertUnreachable, CompanyFeebackSendStatus, EMAIL_LOG_TYPE, JOB_STATUS_ENGLISH, parseEnum } from "shared"
import { getApplicantQuestions, getLbaApplicantQuestions } from "shared/constants/applicant-questions"
import type { RefusalReasons } from "shared/constants/application"
import { APPLICATION_TREATED_ELSEWHERE, ApplicationIntention, ApplicationIntentionDefaultText, HELLOWORK_STATUS, SCHEDULED_REPLY_DELAY_MINUTES } from "shared/constants/application"
import { BusinessErrorCodes } from "shared/constants/error-codes"
import { LBA_ITEM_TYPE, UNKNOWN_COMPANY } from "shared/constants/lbaitem"
import { CFA, ENTREPRISE } from "shared/constants/recruteur"
import { prepareMessageForMail, removeUrlsFromText } from "shared/helpers/common"
import dayjs from "shared/helpers/dayjs"
import { buildJobUrlPath } from "shared/metier/lbaitemutils"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import type { ITrackingCookies } from "shared/models/traffic-sources.model"
import type { IUserWithAccount } from "shared/models/user-with-account.model"
import { getJobCompanyDisplayName, getWorkplaceDisplayName } from "shared/utils/company-display-name"
import { isOfferExpired } from "shared/utils/offer-expiration"
import { resolveSearchParamsFromUrl, SEARCH_PAGE_PATH } from "shared/utils/search-url-compat"
import { Transform } from "stream"
import { pipeline } from "stream/promises"
import { z } from "zod"
import { logger } from "@/common/logger"
import { getS3FileSize, s3Delete, s3ReadAsString, s3WriteString } from "@/common/utils/aws-utils"
import { getEmailLogos } from "@/common/utils/email-logos"
import { manageApiError } from "@/common/utils/error-manager"
import { getStaticFilePath } from "@/common/utils/get-static-file-path"
import { createToken, getTokenValue } from "@/common/utils/jwt-utils"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { sentryCaptureException } from "@/common/utils/sentry-utils"
import { sanitizeTextField } from "@/common/utils/string-utils"
import config from "@/config"
import { resetReplayedSearchParams } from "@/jobs/applications/relance-search-url"
import type { UserForAccessToken } from "@/security/access-token.service"
import { userWithAccountToUserForToken } from "@/security/access-token.service"
import { APPLICATION_COUNT_REMINDER_THRESHOLD, sendApplicationCountReminder } from "@/services/application-count-reminder.service"
import { APPLICATION_COUNT_THRESHOLD, closeJobsOnApplicationThreshold } from "@/services/application-threshold.service"
import { createCancelJobLink, createCloturerOffreMagicLink, generateApplicationReplyToken } from "./app-links.service"
import { getApplicantFromDB, getOrCreateApplicant } from "./applicant.service"
import { getApplicationCvS3Key } from "./application-cv.service"
import type { BrevoEventStatus } from "./brevo.service"
import { isInfected } from "./clamav.service"
import { buildEstablishmentId } from "./etablissement.service"
import { changeJobsPartnersStatus } from "./job-partner-status.service"
import { buildLbaUrl } from "./jobs/job-opportunity/job-opportunity.service"
import mailer from "./mailer.service"
import { syncJobPartnersToSearchItemsInBackground } from "./search/search-items.service"
import { saveApplicationTrafficSourceIfAny } from "./traffic-source.service"
import { validateUserWithAccountEmail } from "./user-with-account.service"

const MAX_MESSAGES_PAR_OFFRE_PAR_CANDIDAT = 3
const MAX_MESSAGES_PAR_SIRET_PAR_CALLER = 20
const MAX_CANDIDATURES_PAR_CANDIDAT_PAR_JOUR = 100

const publicUrl = config.publicUrl

const imagePath = `${config.publicUrl}/images/emails/`

const PARTNER_NAMES = {
  oc: "OpenClassrooms",
  "1jeune1solution": "1jeune1solution",
  Hellowork: "Hellowork",
}

export const PARTNERS_WITH_APPLICATION_API = ["Taleez"]

export const getApplicationPartnerName = (caller: IApplication["caller"]): string | null => (caller && PARTNER_NAMES[caller]) ?? null

/** Objet du mail de réponse au candidat, repris tel quel par le détail d'une candidature côté recruteur (#5769). */
export const buildRecruiterIntentionEmailSubject = ({
  intention,
  companyName,
  partner,
  applicant,
}: {
  intention: ApplicationIntention
  companyName: string
  partner: string | null
  applicant: Pick<IApplicant, "firstname" | "lastname">
}): string => {
  switch (intention) {
    case ApplicationIntention.ENTRETIEN:
      return `Suite donnée à votre candidature - ${companyName}${partner ? ` via ${partner}` : ""}`
    case ApplicationIntention.REFUS:
      return `Réponse négative de ${companyName} à la candidature${partner ? ` ${partner}` : ""} de ${applicant.firstname} ${applicant.lastname}`
    default:
      assertUnreachable(intention)
  }
}

const images: object = {
  images: {
    ...getEmailLogos(),
    logoGrimp: `${imagePath}logo_grimp.png`,
    icoInfo: `${imagePath}icone_info.png`,
    icoCandidat: `${imagePath}icone_candidat.png`,
    nspp: `${imagePath}nspp.png`,
    utile: `${imagePath}utile.png`,
    pasUtile: `${imagePath}pasUtile.png`,
    neutre: `${imagePath}neutre.png`,
    recrute: `${imagePath}recrute.png`,
    recrutePas: `${imagePath}recrutePas.png`,
    edit: `${imagePath}icone_edit.png`,
    check: `${imagePath}icone_check.png`,
    enveloppe: `${imagePath}icone_enveloppe.png`,
    bin: `${imagePath}icone_bin.png`,
    recuCandidature: `${imagePath}recu-candidature.png`,
  },
}

type IJobOrCompanyV2 =
  | { type: LBA_ITEM_TYPE.RECRUTEURS_LBA; job: IJobsPartnersOfferPrivate }
  | { type: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA; job: IJobsPartnersOfferPrivate }
  | { type: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES; job: IJobsPartnersOfferPrivate }

export enum BlackListOrigins {
  CANDIDATURE_SPONTANEE_RECRUTEUR = "candidature_spontanee_recruteur",
  CANDIDATURE_SPONTANEE_CANDIDAT = "candidature_spontanee_candidat",
  PRDV_CFA = "prise_de_rdv_CFA",
  PRDV_CANDIDAT = "prise_de_rdv_candidat",
  PRDV_INVITATION = "prise_de_rdv_invitation",
  USER_WITH_ACCOUNT = "user_with_account",
  CAMPAIGN = "campaign",
  UNKNOWN = "unknown",
}

const emailCandidatTemplateMap = {
  [LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA]: "mail-candidat-offre-emploi",
  [LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES]: "mail-candidat-offre-emploi",
  [LBA_ITEM_TYPE.RECRUTEURS_LBA]: "mail-candidat-offre-emploi",
}

const emailCandidatureTemplateMap = {
  [LBA_ITEM_TYPE.RECRUTEURS_LBA]: "mail-candidature-spontanee",
  [LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES]: "mail-candidature",
  [LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA]: "mail-candidature",
}

export const getApplicationsByJobId = (job_id: IApplication["job_id"]) => getDbCollection("applications").find({ job_id }).toArray()

export const getApplicationCount = (job_id: IApplication["job_id"]) => getDbCollection("applications").countDocuments({ job_id })

export const isEmailBlacklisted = async (email: string): Promise<boolean> => Boolean(await getDbCollection("emailblacklists").findOne({ email }))

export const addEmailToBlacklist = async (email: string, blacklistingOrigin: BlackListOrigins, event: BrevoEventStatus): Promise<void> => {
  try {
    z.email().parse(email)

    await getDbCollection("emailblacklists").findOneAndUpdate(
      { email },
      {
        $set: {
          email,
          blacklisting_origin: `${blacklistingOrigin} (${event})`,
        },
        $setOnInsert: { _id: new ObjectId(), created_at: new Date() },
      },
      { upsert: true }
    )
  } catch (err) {
    // catching unique address error
    logger.error(`Failed to save email to blacklist. Reason : ${err}`)
  }
}

export const findApplicationByMessageId = async ({ messageId, email }: { messageId: string; email: string }) =>
  getDbCollection("applications").findOne({ company_email: email, to_company_message_id: messageId })

export const removeEmailFromLbaCompanies = async (email: string) => {
  return await getDbCollection("jobs_partners").updateMany({ apply_email: email, partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA }, { $set: { apply_email: null } })
}

async function identifyFileType(base64Data: string): Promise<string | undefined> {
  try {
    const buffer = Buffer.from(base64Data, "base64")
    const type = await fileTypeFromBuffer(buffer)
    return type?.ext
  } catch (_) {
    return undefined
  }
}

enum AcceptedFileType {
  docx = "docx",
  pdf = "pdf",
}

const mappingFileTypeToHeader = {
  docx: "data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,",
  pdf: "data:application/pdf;base64,",
} as const

function findAttachmentHeader(content: string): string | null {
  const headerFound = Object.values(mappingFileTypeToHeader).find((header) => content.startsWith(header))
  return headerFound ?? null
}

function getFiletypeFromFilename(filename: string): string {
  const pointIndex = filename.lastIndexOf(".")
  if (pointIndex === -1) {
    return filename
  }
  return filename.substring(pointIndex + 1)
}

async function validateApplicationFileType(filename: string, base64String: string) {
  const filenameFileType = getFiletypeFromFilename(filename)
  const acceptedFileType = parseEnum(AcceptedFileType, filenameFileType)
  if (!acceptedFileType) {
    throw badRequest(BusinessErrorCodes.FILE_TYPE_NOT_SUPPORTED)
  }
  const expectedHeader = mappingFileTypeToHeader[acceptedFileType]
  if (!base64String.startsWith(expectedHeader)) {
    sentryCaptureException("Application file header does not match expected MIME type", {
      extra: {
        expectedHeader,
        receivedHeaderSample: base64String.substring(0, expectedHeader.length + 20),
      },
    })
    throw badRequest(BusinessErrorCodes.FILE_TYPE_NOT_SUPPORTED)
  }
  const content = base64String.substring(expectedHeader.length)
  const detectedFileType = await identifyFileType(content)
  if (!detectedFileType) {
    const base64Length = base64String.length
    sentryCaptureException("Application file type could not be determined", {
      extra: {
        attachmentMetadata: {
          base64Length,
          expectedHeader,
        },
      },
    })
    throw badRequest(BusinessErrorCodes.FILE_TYPE_NOT_SUPPORTED)
  }
  if (detectedFileType !== acceptedFileType) {
    sentryCaptureException("Application file type not matching data", { extra: { detectedFileType, filenameFileType } })
    throw badRequest(BusinessErrorCodes.FILE_TYPE_NOT_SUPPORTED)
  }
}

const normalizeQuestionWhitespace = (question: string) => question.replace(/\s+/g, " ").trim()

// Renvoie les réponses avec le libellé exact de la question posée : la comparaison tolère les écarts d'espaces
// d'une plateforme qui recopie la question, le mail au recruteur reprend le texte qu'il a saisi.
// Les réponses sont stockées sans espaces de début et de fin, les vides écartées : seules les questions
// répondues sont stockées et affichées dans les mails.
const matchAnswersToAskedQuestions = (
  answers: IApplicationApiPublicOutput["applicant_answers_to_recruiter_questions"],
  questions: readonly string[]
): IApplicationApiPublicOutput["applicant_answers_to_recruiter_questions"] => {
  const filledAnswers = answers?.filter(({ answer }) => answer.trim())
  if (!filledAnswers?.length) {
    return filledAnswers
  }
  const askedQuestions = new Map(questions.map((question) => [normalizeQuestionWhitespace(question), question]))
  const matchedAnswers = filledAnswers.map(({ question, answer }) => {
    const offerQuestion = askedQuestions.get(normalizeQuestionWhitespace(question))
    if (offerQuestion === undefined) {
      throw badRequest(BusinessErrorCodes.UNKNOWN_RECRUITER_QUESTION, { question })
    }
    return { question: offerQuestion, answer: answer.trim() }
  })
  // Le plafond du schéma porte sur le nombre d'entrées : sans ce contrôle, un appelant pourrait
  // répondre trois fois à la même question et faire gonfler le mail envoyé au recruteur.
  const answeredQuestions = new Set(matchedAnswers.map(({ question }) => question))
  if (answeredQuestions.size !== matchedAnswers.length) {
    throw badRequest(BusinessErrorCodes.DUPLICATE_RECRUITER_ANSWER)
  }
  return matchedAnswers
}

export const sendApplicationV2 = async ({
  newApplication,
  caller,
  source,
}: {
  newApplication: IApplicationApiPublicOutput | IApplicationApiPrivateOutput
  caller?: string
  source?: ITrackingCookies
}): Promise<{ _id: ObjectId }> => {
  const {
    recipient_id: { jobId },
    applicant_attachment_content,
    applicant_attachment_name,
    applicant_email,
    applicant_first_name,
    applicant_last_name,
    applicant_phone,
  } = newApplication

  await validateApplicationFileType(applicant_attachment_name, applicant_attachment_content)

  if (isEmailBurner(applicant_email)) {
    throw badRequest(BusinessErrorCodes.BURNER)
  }

  const applicant = await getOrCreateApplicant({
    email: applicant_email,
    firstname: applicant_first_name,
    lastname: applicant_last_name,
    phone: applicant_phone,
  })

  const job = await getDbCollection("jobs_partners").findOne({ _id: new ObjectId(jobId) })
  if (!job) {
    throw badRequest(BusinessErrorCodes.NOTFOUND)
  }
  if (job.offer_status !== JOB_STATUS_ENGLISH.ACTIVE || isOfferExpired(job.offer_expiration)) {
    throw badRequest(BusinessErrorCodes.EXPIRED)
  }

  const lbaJob: IJobOrCompanyV2 = {
    job,
    type:
      job.partner_label === LBA_ITEM_TYPE.RECRUTEURS_LBA
        ? LBA_ITEM_TYPE.RECRUTEURS_LBA
        : job.partner_label === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA
          ? LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA
          : LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES,
  }

  // Les réponses restent facultatives, y compris sur une offre qui pose des questions : une plateforme partenaire
  // n'affiche pas nos questions dans son propre formulaire de candidature. En revanche, si des réponses sont
  // transmises, elles doivent porter sur les questions réellement posées (cf. getApplicantQuestions).
  const { questions } = getApplicantQuestions(lbaJob.type, job.to_applicant_questions)
  const applicant_answers_to_recruiter_questions = matchAnswersToAskedQuestions(newApplication.applicant_answers_to_recruiter_questions, questions)
  await checkUserApplicationCountV2(applicant._id, lbaJob, caller)

  if (!PARTNERS_WITH_APPLICATION_API.includes(job.partner_label)) {
    const recruteurEmail = job.apply_email?.toLowerCase()
    if (!recruteurEmail) {
      throw badRequest(BusinessErrorCodes.INTERNAL_EMAIL)
    }
  }

  let application: IApplication
  try {
    application = await newApplicationToApplicationDocumentV2({ ...newApplication, applicant_answers_to_recruiter_questions }, applicant, lbaJob, caller)
    await s3WriteString("applications", getApplicationCvS3Filename(application), {
      Body: applicant_attachment_content,
    })
    await getDbCollection("applications").insertOne(application)
  } catch (err) {
    if (caller) {
      await manageApiError({
        error: err,
        api_path: "applicationV2",
        caller: caller,
        errorTitle: "error_sending_application",
      })
    }
    logger.error(err)
    // Erreur d'infrastructure (S3, Mongo) : 503 pour que l'appelant réessaie. Nouvelle erreur sans `data` ni message
    // d'origine, qu'errorMiddleware recopierait dans la réponse (bucket et clé S3). Remontée à Sentry avec sa cause.
    const error = serverUnavailable("Application could not be saved, please retry later")
    error.cause = err
    throw error
  }

  // La candidature est enregistrée et sera envoyée : une erreur ici pousserait l'appelant à la renvoyer en doublon.
  try {
    await saveApplicationTrafficSourceIfAny({ application_id: application._id, applicant_email: applicant.email, source })
  } catch (err) {
    logger.error(err)
    sentryCaptureException(err, { extra: { application_id: application._id.toString() } })
  }

  // Même raison : le cron closeJobsPartnersOnApplicationThreshold rattrape une offre LBA restée
  // ouverte ou non relancée. Une offre partenaire reste ouverte jusqu'à la candidature suivante.
  try {
    await applyApplicationCountRules(lbaJob)
  } catch (err) {
    logger.error(err)
    sentryCaptureException(err, { extra: { job_id: job._id.toString() } })
  }

  return { _id: application._id }
}

/**
 * URLs de la fiche détail, pour les emails candidat et recruteur et l'email « PJ contient un virus ».
 */
const buildUrlsOfDetail = (application: IApplication, utm?: { utm_source?: string; utm_medium?: string; utm_campaign?: string }) => {
  const { job_id, company_siret, job_origin, job_title } = application
  const defaultUtm = { utm_source: "lba", utm_medium: "email", utm_campaign: "je-candidate" }
  const { utm_campaign, utm_medium, utm_source } = { ...defaultUtm, ...utm }
  const urlWithoutUtm = buildLbaUrl(job_origin, job_id!, company_siret, job_title ?? undefined)

  const searchParams = new URLSearchParams()
  searchParams.append("utm_source", utm_source)
  searchParams.append("utm_medium", utm_medium)
  if (job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
    searchParams.append("utm_campaign", utm_campaign)
  }
  if (job_origin === LBA_ITEM_TYPE.RECRUTEURS_LBA) {
    searchParams.append("utm_campaign", `${utm_campaign}-spontanement`)
  }
  if (job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES) {
    searchParams.append("utm_campaign", `${utm_campaign}-partenaire`)
  }
  return {
    urlWithoutUtm,
    url: `${urlWithoutUtm}?${searchParams}`,
  }
}

export const buildUserForToken = (application: IApplication, user?: IUserWithAccount): UserForAccessToken => {
  const { job_origin, company_siret, company_email, job_id } = application
  if (job_origin === LBA_ITEM_TYPE.RECRUTEURS_LBA) {
    return { type: "lba-company", siret: company_siret!, email: company_email }
  } else if (job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
    if (!user) {
      throw internal("un user recruteur était attendu")
    }
    return userWithAccountToUserForToken(user)
  } else if (job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES) {
    return { type: "partenaire", jobId: job_id!.toString(), email: company_email } // need more ??
  } else {
    throw internal(`job_origin=${job_origin} non supporté`)
  }
}

const buildReplyLink = (application: IApplication, intention: ApplicationIntention, userForToken: UserForAccessToken) => {
  const { job_origin, _id } = application
  const applicationId = _id.toString()
  const searchParams = new URLSearchParams()
  searchParams.append("company_recruitment_intention", intention)
  searchParams.append("id", applicationId)
  searchParams.append("utm_source", "lba")
  searchParams.append("utm_medium", "email")
  if (job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
    searchParams.append("utm_campaign", "je-candidate-recruteur")
  } else if (job_origin === LBA_ITEM_TYPE.RECRUTEURS_LBA) {
    searchParams.append("utm_campaign", "je-candidate-spontanement-recruteur")
  } else if (job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES) {
    searchParams.append("utm_campaign", "je-candidate-partenaire")
  }
  const token = generateApplicationReplyToken(userForToken, applicationId, intention)
  searchParams.append("token", token)
  return `${config.publicUrl}/formulaire-intention?${searchParams.toString()}`
}

export const getUserManagingOffer = async (offer: { managed_by?: ObjectId | null; _id: ObjectId }): Promise<IUserWithAccount> => {
  const { managed_by } = offer
  if (!managed_by) {
    throw new Error(`managed_by vide pour l offre avec id=${offer._id}`)
  }
  const user = await getDbCollection("userswithaccounts").findOne({ _id: managed_by })
  if (!user) {
    throw new Error(`could not find offer manager with id=${managed_by} for offer with id=${offer._id}`)
  }
  return user
}

const RECRUITER_EMAIL_UTM = { utm_source: "lba", utm_medium: "email", utm_campaign: "je-candidate-recruteur" }

// Le suffixe de campagne distingue les liens du mail recruteur entre eux (ex. je-candidate-recruteur-faq).
const withRecruiterEmailUtm = (url: string, campaignSuffix?: string) => {
  const taggedUrl = new URL(url)
  for (const [key, value] of Object.entries(RECRUITER_EMAIL_UTM)) taggedUrl.searchParams.set(key, value)
  if (campaignSuffix) taggedUrl.searchParams.set("utm_campaign", `${RECRUITER_EMAIL_UTM.utm_campaign}-${campaignSuffix}`)
  return taggedUrl.toString()
}

const buildRecruiterEmailUrlsAndParameters = async (application: IApplication) => {
  let user: IUserWithAccount | undefined
  let jobPartnerLabel = ""
  let lbaJob: IJobsPartnersOfferPrivate | undefined
  if (application.job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
    const jobOrCompany = await getJobOrCompany(application)
    if (jobOrCompany.type !== LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
      throw internal(`inattendu : type !== ${LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA}`)
    }
    const { job } = jobOrCompany
    lbaJob = job
    const { managed_by } = job
    if (managed_by) {
      user = await getUserManagingOffer({ _id: job._id, managed_by })
    }
  }
  if (application.job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES) {
    const jobOrCompany = await getJobOrCompany(application)
    jobPartnerLabel = (jobOrCompany.type === LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES && jobOrCompany?.job?.partner_label) || ""
  }
  const userForToken = buildUserForToken(application, user)
  const urls = {
    jobUrl: "",
    meetCandidateUrl: buildReplyLink(application, ApplicationIntention.ENTRETIEN, userForToken),
    refuseCandidateUrl: buildReplyLink(application, ApplicationIntention.REFUS, userForToken),
    lbaRecruiterUrl: withRecruiterEmailUtm(`${config.publicUrl}/acces-recruteur`, "acces-recruteur"),
    unsubscribeUrl: withRecruiterEmailUtm(
      `${config.publicUrl}/desinscription?application_id=${createToken({ application_id: application._id }, "30d", "desinscription")}`,
      "desinscription"
    ),
    lbaUrl: withRecruiterEmailUtm(config.publicUrl, "home"),
    faqUrl: withRecruiterEmailUtm(`${config.publicUrl}/faq`, "faq"),
    cancelJobUrl: "",
    jobPartnerLabel,
  }

  if (application.job_id) {
    urls.jobUrl = withRecruiterEmailUtm(`${config.publicUrl}${buildJobUrlPath(application.job_origin, application.job_id.toString(), application.job_title ?? undefined)}`)
  }

  // Offre LBA gérée par un recruteur identifié : lien qui le connecte et ouvre la modale « Clôturer votre
  // recrutement ». Sinon, lien par jeton vers la page autonome qui affiche le même formulaire (motif obligatoire).
  if (application.job_id && lbaJob) {
    urls.cancelJobUrl =
      user && lbaJob.workplace_siret
        ? createCloturerOffreMagicLink(userWithAccountToUserForToken(user), {
            jobId: application.job_id.toString(),
            establishment_id: buildEstablishmentId(user._id, lbaJob.workplace_siret),
            userType: lbaJob.is_delegated ? CFA : ENTREPRISE,
          })
        : createCancelJobLink(userForToken, application.job_id.toString(), RECRUITER_EMAIL_UTM)
  }

  return urls
}

const getCompanyNameAndSiretFromRecruiter = async (application: IApplication): Promise<{ company_name: string; company_siret: string | null }> => {
  // utile uniquement pour les offres LBA pour s'assurer d'avoir la société mandataire au lieu du CFA mandaté
  if (application.job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
    const jobOrCompany = await getJobOrCompany(application)
    if (jobOrCompany.type !== LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
      throw internal(`inattendu : type !== ${LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA}`)
    }
    return {
      company_name: getWorkplaceDisplayName(jobOrCompany.job) ?? UNKNOWN_COMPANY,
      company_siret: jobOrCompany.job.workplace_siret,
    }
  }
  return { company_name: application.company_name, company_siret: application.company_siret }
}

const offreOrCompanyToCompanyFields = (
  LbaJob: IJobOrCompanyV2
): Pick<IApplication, "company_siret" | "company_name" | "company_naf" | "company_phone" | "company_email" | "job_title" | "company_address" | "job_id"> => {
  const { type } = LbaJob
  if (type === LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES || type === LBA_ITEM_TYPE.RECRUTEURS_LBA || type === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
    const { job } = LbaJob
    const {
      workplace_siret,
      workplace_naf_label,
      apply_phone,
      apply_email,
      offer_title,
      workplace_address_label,
      is_delegated,
      cfa_siret,
      cfa_address_label,
      cfa_apply_phone,
      cfa_apply_email,
    } = job

    const application: Pick<IApplication, "company_siret" | "company_name" | "company_naf" | "company_phone" | "company_email" | "job_title" | "company_address" | "job_id"> = {
      job_id: job._id,
      job_title: offer_title ?? undefined,
      company_naf: workplace_naf_label || "",
      company_name: getJobCompanyDisplayName(job) ?? UNKNOWN_COMPANY,
      ...(is_delegated
        ? {
            company_siret: cfa_siret || null,
            company_address: cfa_address_label,
            company_phone: cfa_apply_phone,
            company_email: cfa_apply_email || "",
          }
        : {
            company_siret: workplace_siret || null,
            company_address: workplace_address_label,
            company_phone: apply_phone,
            company_email: apply_email || "",
          }),
    }

    return application
  } else {
    assertUnreachable(type)
  }
}

/**
 * L'offre LBA d'un recruteur qui masque son numéro n'en porte pas (cf. getOfferApplyPhone) : le candidat le
 * reçoit quand même dans son e-mail de confirmation, pour pouvoir relancer le recruteur (#5886).
 */
const getCompanyPhoneForApplicant = async (LbaJob: IJobOrCompanyV2, companyPhone: string | null | undefined): Promise<string | null | undefined> => {
  if (companyPhone || LbaJob.type !== LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA || !LbaJob.job.managed_by) return companyPhone
  const user = await getDbCollection("userswithaccounts").findOne({ _id: LbaJob.job.managed_by }, { projection: { phone: 1 } })
  return user?.phone || companyPhone
}

const newApplicationToApplicationDocumentV2 = async (
  newApplication: IApplicationApiPublicOutput | IApplicationApiPrivateOutput,
  applicant: IApplicant,
  LbaJob: IJobOrCompanyV2,
  caller?: string
) => {
  const now = new Date()
  const companyFields = offreOrCompanyToCompanyFields(LbaJob)
  const application: IApplication = {
    _id: new ObjectId(),
    applicant_id: applicant._id,
    applicant_attachment_name: newApplication.applicant_attachment_name,
    applicant_message_to_company: prepareMessageForMail(newApplication.applicant_message),
    applicant_contract_duration: newApplication.applicant_contract_duration,
    applicant_contract_start: newApplication.applicant_contract_start,
    applicant_formation_description: prepareMessageForMail(newApplication.applicant_formation_description),
    applicant_inscription_formation: newApplication.applicant_inscription_formation,
    applicant_rythm_description: prepareMessageForMail(newApplication.applicant_rythm_description),
    applicant_answers_to_recruiter_questions: newApplication.applicant_answers_to_recruiter_questions,

    job_searched_by_user: "job_searched_by_user" in newApplication ? newApplication.job_searched_by_user : null,
    company_recruitment_intention: null,
    company_feedback_send_status: null,
    company_recruitment_intention_date: null,
    company_feedback: null,
    company_feedback_reasons: null,
    caller: caller,
    job_origin: LbaJob.type,
    created_at: now,
    last_update_at: now,
    to_applicant_message_id: null,
    to_company_message_id: null,
    scan_status: ApplicationScanStatus.WAITING_FOR_SCAN,
    applicant_attachment_deleted_at: null,
    application_url: "application_url" in newApplication ? newApplication.application_url : null,
    foreign_application_status_url: "foreign_application_status_url" in newApplication ? newApplication.foreign_application_status_url : null,
    foreign_application_id: "foreign_application_id" in newApplication ? newApplication.foreign_application_id : null,
    ...companyFields,
    company_phone: await getCompanyPhoneForApplicant(LbaJob, companyFields.company_phone),
  }
  return application
}

export const getEmailTemplate = (type = "mail-candidat"): string => {
  return getStaticFilePath(`./templates/${type}.mjml.ejs`)
}

async function getApplicationCountForItemV2(applicantId: ObjectId, LbaJob: IJobOrCompanyV2) {
  const { type, job } = LbaJob

  if (type === LBA_ITEM_TYPE.RECRUTEURS_LBA) {
    return getDbCollection("applications").countDocuments({
      applicant_id: applicantId,
      company_siret: job.workplace_siret,
    })
  } else if (type === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA || type === LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES) {
    return getDbCollection("applications").countDocuments({
      applicant_id: applicantId,
      job_id: job._id,
    })
  } else {
    assertUnreachable(type)
  }
}

const checkUserApplicationCountV2 = async (applicantId: ObjectId, LbaJob: IJobOrCompanyV2, caller?: string): Promise<void> => {
  const start = new Date()
  start.setHours(0, 0, 0, 0)

  const end = new Date()
  end.setHours(23, 59, 59, 999)

  const { job } = LbaJob
  const siret = job.workplace_siret

  const [todayApplicationsCount, itemApplicationCount, callerApplicationCount] = await Promise.all([
    getDbCollection("applications").countDocuments({
      applicant_id: applicantId,
      created_at: { $gte: start, $lt: end },
    }),
    getApplicationCountForItemV2(applicantId, LbaJob),
    caller && siret
      ? getDbCollection("applications").countDocuments({
          caller,
          company_siret: siret,
          created_at: { $gte: start, $lt: end },
        })
      : 0,
  ])

  if (todayApplicationsCount > MAX_CANDIDATURES_PAR_CANDIDAT_PAR_JOUR) {
    throw tooManyRequests(BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_DAY)
  }

  if (itemApplicationCount >= MAX_MESSAGES_PAR_OFFRE_PAR_CANDIDAT) {
    throw tooManyRequests(BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_OFFER)
  }

  if (callerApplicationCount >= MAX_MESSAGES_PAR_SIRET_PAR_CALLER) {
    throw tooManyRequests(BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_SIRET)
  }
}

/**
 * Ferme l'offre dès que la candidature qui vient d'être enregistrée atteint le seuil : la suivante
 * est refusée par le contrôle de statut de sendApplicationV2. Les offres partenaires sont concernées
 * aussi, sur les seules candidatures reçues via LBA (cf. closeJobsOnApplicationThreshold).
 * Avant ce seuil, le recruteur d'une offre LBA est invité à la clôturer (cf. sendApplicationCountReminder).
 */
const applyApplicationCountRules = async ({ job, type }: IJobOrCompanyV2) => {
  if (type === LBA_ITEM_TYPE.RECRUTEURS_LBA) {
    return
  }

  const applicationCount = await getDbCollection("applications").countDocuments({ job_id: job._id })
  if (applicationCount >= APPLICATION_COUNT_THRESHOLD) {
    await closeJobsOnApplicationThreshold([job._id])
  } else if (applicationCount >= APPLICATION_COUNT_REMINDER_THRESHOLD) {
    await sendApplicationCountReminder(job._id, applicationCount)
  }
}

const getJobSourceType = async (application: IApplication) => {
  if (LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA === application.job_origin && application.job_id) {
    const job = await getDbCollection("jobs_partners").findOne({ _id: application.job_id })
    if (job?.is_delegated) {
      return CFA
    }
  }

  return ENTREPRISE
}
export const sendMailToApplicant = async ({
  application,
  applicant,
  email,
  phone,
  company_recruitment_intention,
  company_feedback,
  refusal_reasons,
}: {
  application: IApplication
  applicant: IApplicant
  email: string | null | undefined
  phone: string | null | undefined
  company_recruitment_intention: ApplicationIntention
  company_feedback: string
  refusal_reasons: RefusalReasons[]
}): Promise<{ messageId: string; accepted?: string[] | undefined } | null> => {
  const partner = getApplicationPartnerName(application.caller)
  const jobSourceType: string = await getJobSourceType(application)
  const { email: applicantEmail } = applicant
  let sentMessageId: {
    messageId: string
    accepted?: string[] | undefined
  } | null = null

  switch (company_recruitment_intention) {
    case ApplicationIntention.ENTRETIEN: {
      sentMessageId = await mailer.sendEmail({
        to: applicantEmail,
        cc: email || undefined,
        subject: buildRecruiterIntentionEmailSubject({ intention: ApplicationIntention.ENTRETIEN, companyName: application.company_name, partner, applicant }),
        template: getEmailTemplate("mail-candidat-entretien"),
        data: {
          ...sanitizeApplicationForEmail(application),
          ...sanitizeApplicantForEmail(applicant),
          jobSourceType,
          partner,
          ...images,
          email,
          phone: phone ? sanitizeTextField(removeUrlsFromText(phone)) : null,
          comment: prepareMessageForMail(sanitizeTextField(company_feedback)),
        },
      })
      break
    }
    case ApplicationIntention.REFUS: {
      sentMessageId = await mailer.sendEmail({
        to: applicantEmail,
        subject: buildRecruiterIntentionEmailSubject({ intention: ApplicationIntention.REFUS, companyName: application.company_name, partner, applicant }),
        template: getEmailTemplate("mail-candidat-refus"),
        data: {
          ...sanitizeApplicationForEmail(application),
          ...sanitizeApplicantForEmail(applicant),
          jobSourceType,
          partner,
          ...images,
          comment: prepareMessageForMail(sanitizeTextField(company_feedback)),
          reasons: refusal_reasons,
        },
      })
      break
    }
    default:
      break
  }
  return sentMessageId
}

const notifyHardbounceToApplicant = async ({ application }: { application: IApplication }): Promise<void> => {
  const applicant = await getApplicantFromDB({ _id: application.applicant_id })
  if (applicant) {
    await mailer.sendEmail({
      to: applicant.email,
      subject: `Votre candidature n'a pas pu être envoyée à ${application.company_name}`,
      template: getEmailTemplate("mail-candidat-hardbounce"),
      data: { ...sanitizeApplicationForEmail(application), ...sanitizeApplicantForEmail(applicant!), ...images },
    })
  } else {
    sentryCaptureException(new Error("Applicant not found while processing applicantion hardbounce"), { extra: { applicant_id: application.applicant_id } })
  }
}

export interface IApplicationCount {
  _id: string
  count: number
}

export const getApplicationByJobCount = async (job_ids: IApplication["job_id"][]): Promise<IApplicationCount[]> => {
  const applicationCountByJob = (await getDbCollection("applications")
    .aggregate([
      {
        $match: {
          job_id: { $in: job_ids },
        },
      },
      {
        $group: {
          _id: "$job_id",
          count: { $sum: 1 },
        },
      },
    ])
    .toArray()) as IApplicationCount[]

  return applicationCountByJob.map((appCount) => ({
    _id: appCount._id.toString(),
    count: appCount.count,
  }))
}

export const getApplicationByCompanyCount = async (sirets: string[]): Promise<IApplicationCount[]> => {
  const applicationCountByCompany = (await getDbCollection("applications")
    .aggregate([
      {
        $match: {
          company_siret: { $in: sirets },
        },
      },
      {
        $group: {
          _id: "$company_siret",
          count: { $sum: 1 },
        },
      },
    ])
    .toArray()) as IApplicationCount[]

  return applicationCountByCompany
}

/**
 *  if hardbounce event si related to an application sent to a compay then
 * warns the applicant and returns true otherwise returns false
 */
export const processApplicationHardbounceEvent = async (payload, sendNotificationToApplicant: any = notifyHardbounceToApplicant) => {
  const { email } = payload
  const messageId = payload["message-id"]

  const application = await findApplicationByMessageId({
    messageId,
    email,
  })

  if (application) {
    await sendNotificationToApplicant({ application })
    return true
  }

  return false
}
export const processApplicationCandidateHardbounceEvent = async (payload) => {
  const { email } = payload
  const messageId = payload["message-id"]

  const applicant = await getDbCollection("applicants").findOne({ email })

  if (applicant) {
    const application = await getDbCollection("applications").findOne({ applicant_id: applicant?._id, to_applicant_message_id: messageId })
    if (application) {
      return true
    }
  }

  return false
}

export const obfuscateLbaCompanyApplications = async (sirets: string[]) => {
  const fakeEmail = "faux_email@faux-domaine-compagnie.com"
  await getDbCollection("applications").updateMany(
    { job_origin: LBA_ITEM_TYPE.RECRUTEURS_LBA, company_siret: { $in: sirets } },
    { $set: { to_company_message_id: fakeEmail, company_email: fakeEmail } }
  )
}
const sanitizeApplicantForEmail = (applicant: IApplicant) => {
  const { firstname, lastname, email, phone } = applicant
  return {
    applicant_email: sanitizeTextField(email),
    applicant_first_name: sanitizeTextField(firstname),
    applicant_last_name: sanitizeTextField(lastname),
    applicant_phone: sanitizeTextField(phone),
  }
}
const sanitizeApplicationForEmail = (application: IApplication) => {
  const {
    applicant_attachment_name,
    applicant_message_to_company,
    company_recruitment_intention,
    company_feedback,
    company_feedback_date,
    company_siret,
    company_email,
    company_phone,
    company_name,
    company_naf,
    company_address,
    job_origin,
    job_title,
    job_id,
    caller,
    created_at,
    last_update_at,
    job_searched_by_user,
    applicant_contract_duration,
    applicant_contract_start,
    applicant_formation_description,
    applicant_rythm_description,
    applicant_answers_to_recruiter_questions,
  } = application
  return {
    applicant_contract_duration: sanitizeTextField(applicant_contract_duration),
    applicant_formation_description: sanitizeTextField(applicant_formation_description, true).trim(),
    applicant_rythm_description: sanitizeTextField(applicant_rythm_description, true).trim(),
    applicant_attachment_name: sanitizeTextField(applicant_attachment_name),
    applicant_contract_start: applicant_contract_start?.map((label) => sanitizeTextField(label)).join(", "),
    job_searched_by_user: sanitizeTextField(job_searched_by_user),
    applicant_message_to_company: sanitizeTextField(applicant_message_to_company, true).trim(),
    company_recruitment_intention: sanitizeTextField(company_recruitment_intention),
    company_feedback: sanitizeTextField(company_feedback),
    company_feedback_date: company_feedback_date,
    company_siret: company_siret,
    company_email: sanitizeTextField(company_email),
    company_phone: sanitizeTextField(company_phone),
    company_name: company_name,
    company_naf: company_naf,
    company_address: company_address,
    job_origin: job_origin,
    job_title: sanitizeTextField(job_title),
    job_id: job_id,
    caller: sanitizeTextField(caller),
    created_at: created_at,
    last_update_at: last_update_at,
    ...buildApplicantAnswersForEmail({ job_origin, applicant_answers_to_recruiter_questions }),
  }
}

export const buildApplicantAnswersForEmail = ({
  job_origin,
  applicant_answers_to_recruiter_questions,
}: Pick<IApplication, "job_origin" | "applicant_answers_to_recruiter_questions">) => {
  const answers = (applicant_answers_to_recruiter_questions ?? []).filter(({ answer }) => answer.trim())
  const lbaQuestions = getLbaApplicantQuestions(job_origin)
  return {
    applicant_answers_to_recruiter_questions: answers.map(({ question, answer }) => ({
      question,
      answer: prepareMessageForMail(sanitizeTextField(answer)),
    })),
    // Choisit le titre du bloc : « motivations » pour les questions fixes de LBA, « vos questions » pour celles du recruteur.
    applicant_answers_to_lba_questions: answers.length > 0 && answers.every(({ question }) => lbaQuestions.includes(question)),
  }
}

const getApplicationCvS3Filename = (application: Pick<IApplication, "_id">) => getApplicationCvS3Key(application._id)

const getApplicationAttachmentContent = async (application: Pick<IApplication, "_id">): Promise<string> => {
  const content = await s3ReadAsString("applications", getApplicationCvS3Filename(application))
  if (!content) {
    throw internal(`inattendu : cv vide pour la candidature avec id=${application._id}`)
  }
  return content
}
/** Pièce jointe d'une candidature, décodée de la data URL stockée sur S3. */
export const getApplicationAttachmentFile = async (application: Pick<IApplication, "_id">): Promise<{ contentType: string; content: Buffer }> => {
  const dataUrl = await getApplicationAttachmentContent(application)
  const header = findAttachmentHeader(dataUrl)
  return {
    contentType: header ? header.slice("data:".length, header.indexOf(";")) : "application/octet-stream",
    content: Buffer.from(removeDataUrlPrefix(dataUrl), "base64"),
  }
}

/**
 * Taille de la pièce jointe déduite de celle de sa data URL sur S3, sans la télécharger : le base64 code 3 octets
 * sur 4 caractères, à 2 octets de remplissage près. null si le format ou la taille est inconnu.
 */
export const getApplicationAttachmentSize = async (application: Pick<IApplication, "_id" | "applicant_attachment_name">): Promise<number | null> => {
  const fileType = parseEnum(AcceptedFileType, getFiletypeFromFilename(application.applicant_attachment_name).toLowerCase())
  if (!fileType) return null
  const dataUrlSize = await getS3FileSize("applications", getApplicationCvS3Filename(application))
  if (dataUrlSize === null) return null
  return Math.max(0, Math.floor(((dataUrlSize - mappingFileTypeToHeader[fileType].length) * 3) / 4))
}

export const processApplicationScanForVirus = async (application: IApplication, applicant: IApplicant) => {
  const fileContent = await getApplicationAttachmentContent(application)
  const hasVirus = await isInfected(fileContent)
  const { email: applicantEmail } = applicant
  await getDbCollection("applications").findOneAndUpdate(
    { _id: application._id },
    { $set: { scan_status: hasVirus ? ApplicationScanStatus.VIRUS_DETECTED : ApplicationScanStatus.NO_VIRUS_DETECTED } }
  )

  if (hasVirus) {
    const { url: urlOfDetail, urlWithoutUtm: urlOfDetailNoUtm } = buildUrlsOfDetail(application, { utm_campaign: "je-candidate-virus-pj" })
    await mailer.sendEmail({
      to: applicantEmail,
      subject: "Echec d'envoi de votre candidature",
      template: getEmailTemplate("mail-echec-envoi-candidature"),
      data: {
        ...sanitizeApplicationForEmail(application),
        ...sanitizeApplicantForEmail(applicant),
        ...images,
        urlOfDetail,
        urlOfDetailNoUtm,
        attachmentName: application.applicant_attachment_name,
      },
    })
  }

  return hasVirus
}

export const deleteApplicationCvFile = async (application: Pick<IApplication, "_id">) => {
  await s3Delete("applications", getApplicationCvS3Filename(application))
}

const getRecruteurEmailSubject = (application: IApplication, applicant: IApplicant) => {
  const { job_origin } = application

  switch (job_origin) {
    case LBA_ITEM_TYPE.RECRUTEURS_LBA:
      return `Candidature spontanée en alternance ${application.company_name}`

    case LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES:
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA:
      return `Candidature en alternance - ${application.job_title}  - ${applicant.firstname} ${applicant.lastname}`

    default:
      throw new Error(`Unknown job_origin: ${job_origin}`)
  }
}

export const processApplicationEmails = {
  async sendEmailsIfNeeded(application: IApplication, applicant: IApplicant) {
    const { to_company_message_id, to_applicant_message_id } = application
    const attachmentContent = await getApplicationAttachmentContent(application)

    const job = application.job_id ? await getDbCollection("jobs_partners").findOne({ _id: new ObjectId(application.job_id) }) : null

    if (!to_company_message_id) {
      if (job && PARTNERS_WITH_APPLICATION_API.includes(job.partner_label)) {
        await sendApplicationDataToPartner(job, application, applicant, attachmentContent)
      } else {
        await this.sendRecruteurEmail(application, applicant, attachmentContent)
      }
    }

    if (!to_applicant_message_id) {
      await this.sendCandidatEmail(application, applicant)
    }
  },
  async sendRecruteurEmail(application: IApplication, applicant: IApplicant, attachmentContent: string) {
    const { job_origin } = application
    const { url: urlOfDetail, urlWithoutUtm: urlOfDetailNoUtm } = buildUrlsOfDetail(application, { utm_campaign: "je-candidate-recruteur" })
    const recruiterEmailUrls = await buildRecruiterEmailUrlsAndParameters(application)
    const { company_name, company_siret } = await getCompanyNameAndSiretFromRecruiter(application)

    const emailCompany = await mailer.sendEmail({
      to: application.company_email,
      subject: getRecruteurEmailSubject(application, applicant),
      template: getEmailTemplate(emailCandidatureTemplateMap[job_origin]),
      data: {
        ...sanitizeApplicationForEmail(application),
        ...sanitizeApplicantForEmail(applicant),
        company_name: sanitizeTextField(company_name),
        company_siret: company_siret,
        ...images,
        ...recruiterEmailUrls,
        urlOfDetail,
        urlOfDetailNoUtm,
        jobPartnerLabel: recruiterEmailUrls.jobPartnerLabel,
        job_type: job_origin,
      },
      attachments: [
        {
          filename: application.applicant_attachment_name,
          content: removeDataUrlPrefix(attachmentContent),
          encoding: "base64",
        },
      ],
    })
    if (emailCompany?.accepted?.length) {
      await getDbCollection("applications").findOneAndUpdate({ _id: application._id }, { $set: { to_company_message_id: emailCompany.messageId } })
    } else {
      logger.error(`Application email rejected. applicant_email=${applicant.email} company_email=${application.company_email}`)
      throw internal("Email entreprise destinataire rejeté.")
    }
  },

  async sendCandidatEmail(application: IApplication, applicant: IApplicant) {
    const { job_origin } = application
    const { url: urlOfDetail, urlWithoutUtm: urlOfDetailNoUtm } = buildUrlsOfDetail(application)

    const emailCandidat = await mailer.sendEmail({
      to: applicant.email,
      subject: `Votre candidature chez ${application.company_name}`,
      template: getEmailTemplate(emailCandidatTemplateMap[job_origin]),
      data: {
        ...sanitizeApplicationForEmail(application),
        ...sanitizeApplicantForEmail(applicant),
        ...images,
        publicUrl,
        urlOfDetail,
        urlOfDetailNoUtm,
        applicationWebsiteOrigin: getApplicationWebsiteOrigin(application.caller),
        applicationDate: dayjs(application.created_at).format("DD/MM/YYYY"),
        reminderDate: dayjs(application.created_at).add(10, "days").format("DD/MM/YYYY"),
        attachmentName: application.applicant_attachment_name,
        sendOtherApplicationsUrl: buildSendOtherApplicationsUrl(application, job_origin ?? LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA),
        job_type: job_origin,
      },
    })
    if (emailCandidat?.accepted?.length) {
      await getDbCollection("applications").findOneAndUpdate({ _id: application._id }, { $set: { to_applicant_message_id: emailCandidat.messageId } })
    } else {
      logger.error(`Application email rejected. applicant_email=${applicant.email} company_email=${application.company_email}`)
      throw internal("Email candidat destinataire rejeté.")
    }
  },
}

function removeDataUrlPrefix(attachmentData: string) {
  const headerFound = findAttachmentHeader(attachmentData)
  if (headerFound) {
    return attachmentData.substring(headerFound.length)
  }
  return attachmentData
}

const getApplicationWebsiteOrigin = (caller: IApplication["caller"]) => {
  switch (caller) {
    case "1jeune1solution":
      return " par 1jeune1solution"
    case "oc":
    case "openclassrooms":
      return " par OpenClassrooms"
    case "Hellowork":
      return " via Hellowork"

    default:
      return ""
  }
}

const getJobOrCompany = async (application: IApplication): Promise<IJobOrCompanyV2> => {
  const { job_id, company_siret, job_origin } = application
  if (!job_id) {
    throw internal("getJobOrCompany-job_id manquant")
  }
  if (job_origin === LBA_ITEM_TYPE.RECRUTEURS_LBA) {
    const company = await getDbCollection("jobs_partners").findOne({ siret: company_siret! })
    if (!company) {
      throw internal(`inattendu: aucun recruteur lba avec siret=${company_siret}`)
    }
    return { type: LBA_ITEM_TYPE.RECRUTEURS_LBA, job: company }
  }
  if (job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES || job_origin === LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA) {
    const job = await getDbCollection("jobs_partners").findOne({ _id: job_id })
    if (!job) {
      throw internal(`inattendu: aucun job partenaire avec id=${job_id}`)
    }
    return { type: job_origin, job }
  }

  throw internal(`inattendu: job_origin invalide ${job_origin}`)
}

export const getCompanyEmailFromToken = async (token: string) => {
  const { application_id } = getTokenValue(token)

  if (!application_id) {
    throw badRequest("Invalid token")
  }

  const application = await getDbCollection("applications").findOne({ _id: new ObjectId(application_id) })

  if (application) {
    const recruteurLba = await getDbCollection("jobs_partners").findOne({ workplace_siret: application.company_siret!, partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA })
    if (recruteurLba?.apply_email) {
      return recruteurLba.apply_email
    }
  }

  throw notFound("Adresse non trouvée")
}

const getUTMCampaign = (type: LBA_ITEM_TYPE) => {
  switch (type) {
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA:
      return "je-candidate"
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES:
      return "je-candidate-partenaires"
    case LBA_ITEM_TYPE.RECRUTEURS_LBA:
      return "je-candidate-spontanement"
  }
}
const addUtmParamsToSendOtherApplications = (type: LBA_ITEM_TYPE, searchParams: URLSearchParams, utmCampaignSuffix: string) => {
  const utmCampaign = `${getUTMCampaign(type)}-${utmCampaignSuffix}`
  searchParams.delete("utm_source")
  searchParams.delete("utm_medium")
  searchParams.delete("utm_campaign")
  searchParams.append("utm_source", "lba-brevo-transactionnel")
  searchParams.append("utm_medium", "email")
  searchParams.append("utm_campaign", utmCampaign)
}

// CTA « postulez à d'autres offres » de l'accusé de candidature : rejoue la recherche exacte du
// candidat. `application_url` est la fiche détail sur laquelle il a candidaté — la recherche
// d'origine est portée par son `?from=` (nouveau moteur) ou par ses paramètres legacy pour les
// candidatures d'avant la bascule. Sans recherche exploitable, on retombe sur l'accueil plutôt
// que d'envoyer sur une page de résultats vide de tout filtre.
const buildSendOtherApplicationsUrl = (application: IApplication, type: LBA_ITEM_TYPE) => {
  const { application_url } = application

  const searchParams = application_url ? resolveSearchParamsFromApplicationUrl(application_url) : null
  if (searchParams) {
    resetReplayedSearchParams(searchParams)
    // Le CTA promet des candidatures : on force les offres même si la recherche d'origine affichait
    // aussi des formations (« Emplois avec formations »), auxquelles on ne candidate pas.
    searchParams.set("mode", "emplois")
    searchParams.set("utm_source", "lba-brevo-transactionnel")
    searchParams.set("utm_medium", "email")
    searchParams.set("utm_campaign", "accuse-envoi-candidature-lien-recherche")
    return `${publicUrl}${SEARCH_PAGE_PATH}?${searchParams.toString()}`
  }

  const homeParams = new URLSearchParams()
  addUtmParamsToSendOtherApplications(type, homeParams, "accuse-envoi-lien-home")
  return `${publicUrl}/?${homeParams.toString()}`
}

const resolveSearchParamsFromApplicationUrl = (application_url: string): URLSearchParams | null => {
  try {
    return resolveSearchParamsFromUrl(new URL(application_url))
  } catch {
    return null
  }
}

const getJobOrCompanyFromApplication = async (application: IApplication) => {
  let job: IJobsPartnersOfferPrivate | null = null
  const { job_id, company_siret } = application

  switch (application.job_origin) {
    case LBA_ITEM_TYPE.RECRUTEURS_LBA: {
      job = await getDbCollection("jobs_partners").findOne({ workplace_siret: company_siret! })
      break
    }
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA:
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES: {
      job = await getDbCollection("jobs_partners").findOne({ _id: job_id! })
      break
    }
    default:
      throw internal("type de candidature anormal")
  }

  return {
    type: application.job_origin,
    job,
  }
}

export const getApplicationDataForIntentionAndScheduleMessage = async (applicationId: string, intention: ApplicationIntention) => {
  const application = await getDbCollection("applications").findOne({ _id: new ObjectId(applicationId) })
  if (!application) throw notFound("Candidature non trouvée")
  const applicant = await getDbCollection("applicants").findOne({ _id: application.applicant_id })
  if (!applicant) throw notFound("Candidat non trouvé")
  // Réponse déclarée donnée hors de LBA : le formulaire affiche ce statut et ne programme rien par-dessus
  // (cf. getJobApplicationReplyTokenForRecruiter pour la navigation connectée).
  const treated_elsewhere_at =
    application.company_recruitment_intention === APPLICATION_TREATED_ELSEWHERE ? (application.company_recruitment_intention_date ?? application.last_update_at ?? null) : null

  const jobOrCompany = await getJobOrCompanyFromApplication(application)

  const { job, type } = jobOrCompany ?? {}
  if (!job) throw notFound("Offre non trouvée")

  let recruiter_phone: string
  let company_name: string
  let espace_pro: { job_id: string; cfa_establishment_id: string | null; establishment_name: string } | null = null

  switch (type) {
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA: {
      const { managed_by, apply_phone, cfa_apply_phone } = job

      company_name = getJobCompanyDisplayName(job) ?? ""
      if (managed_by) {
        await validateUserWithAccountEmail(new ObjectId(managed_by))
      }
      recruiter_phone = cfa_apply_phone || apply_phone || ""
      espace_pro = {
        job_id: job._id.toString(),
        cfa_establishment_id: job.is_delegated && managed_by && job.workplace_siret ? buildEstablishmentId(new ObjectId(managed_by), job.workplace_siret) : null,
        establishment_name: getWorkplaceDisplayName(job) || job.workplace_siret || "",
      }
      break
    }
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES:
    case LBA_ITEM_TYPE.RECRUTEURS_LBA: {
      recruiter_phone = job.apply_phone || ""
      company_name = getJobCompanyDisplayName(job) ?? ""
      break
    }
    default: {
      assertUnreachable(type)
    }
  }

  await getDbCollection("applications").updateOne(
    {
      _id: application._id,
      company_feedback_send_status: { $ne: CompanyFeebackSendStatus.SENT },
      company_recruitment_intention: { $ne: APPLICATION_TREATED_ELSEWHERE },
    },
    {
      $set: {
        company_feedback_send_status: CompanyFeebackSendStatus.SCHEDULED,
        company_recruitment_intention_date: new Date(),
        company_recruitment_intention: intention,
      },
    }
  )

  const sent_intention =
    application.company_feedback_send_status === CompanyFeebackSendStatus.SENT
      ? {
          company_feedback_send_status: application.company_feedback_send_status,
          company_feedback: application.company_feedback ?? null,
          company_feedback_reasons: application.company_feedback_reasons ?? null,
          company_recruitment_intention_date: application.company_recruitment_intention_date ?? null,
          company_recruitment_intention: parseEnum(ApplicationIntention, application.company_recruitment_intention) ?? null,
        }
      : undefined

  return {
    recruiter_email: application.company_email,
    recruiter_phone,
    applicant_first_name: applicant.firstname,
    applicant_last_name: applicant.lastname,
    applicant_email: applicant.email,
    applicant_phone: applicant.phone,
    company_name,
    sent_intention,
    treated_elsewhere_at,
    espace_pro,
  }
}

export const processRecruiterIntention = async ({ application }: { application: IApplication }) => {
  const applicant = await getApplicantFromDB({ _id: application.applicant_id })

  if (!applicant) {
    throw notFound(`unexpected: applicant not found for application ${application._id}`)
  }
  const company_recruitment_intention = parseEnum(ApplicationIntention, application.company_recruitment_intention) ?? ApplicationIntention.ENTRETIEN
  const company_feedback = ApplicationIntentionDefaultText[company_recruitment_intention]

  const sentMessageId = await sendMailToApplicant({
    application,
    applicant,
    email: "",
    phone: "",
    company_recruitment_intention,
    company_feedback,
    refusal_reasons: [],
  })

  if (sentMessageId?.accepted?.length) {
    await getDbCollection("applications").updateOne(
      { _id: application._id },
      { $set: { company_feedback_send_status: CompanyFeebackSendStatus.SENT, company_feedback, company_feedback_date: new Date() } }
    )

    await getDbCollection("applicants_email_logs").insertOne({
      _id: new ObjectId(),
      applicant_id: applicant._id,
      type: application.company_recruitment_intention === ApplicationIntention.ENTRETIEN ? EMAIL_LOG_TYPE.INTENTION_ENTRETIEN : EMAIL_LOG_TYPE.INTENTION_REFUS,
      message_id: sentMessageId?.messageId ?? null,
      application_id: application._id,
      createdAt: new Date(),
    })
  } else {
    throw internal(`unexpected: intention scheduled message not sent for application ${application._id}`)
  }
}

/**
 * « Annuler l'envoi » du formulaire de réponse, ouvert par le lien du mail comme depuis l'espace pro : la candidature
 * redevient sans réponse (l'intention est reposée à l'envoi, cf. sendRecruiterIntention). Une réponse déjà envoyée ou
 * donnée hors de LBA n'est pas touchée.
 */
export const cancelScheduledRecruiterIntention = async (applicationId: ObjectId) => {
  await getDbCollection("applications").updateOne(
    {
      _id: applicationId,
      company_feedback_send_status: { $ne: CompanyFeebackSendStatus.SENT },
      company_recruitment_intention: { $ne: APPLICATION_TREATED_ELSEWHERE },
    },
    { $set: { company_feedback_send_status: CompanyFeebackSendStatus.CANCELED, company_recruitment_intention: null, company_recruitment_intention_date: null } }
  )
}

export const sendRecruiterIntention = async ({
  application_id,
  company_recruitment_intention,
  company_feedback,
  email,
  phone,
  refusal_reasons,
}: {
  application_id: ObjectId
  company_recruitment_intention: ApplicationIntention
  company_feedback: string
  email: string | undefined
  phone: string | undefined
  refusal_reasons: RefusalReasons[]
}) => {
  const application = await getDbCollection("applications").findOne({ _id: application_id })

  if (!application) {
    throw notFound(`unexpected: application not found when processing intentions. application_id=${application_id}`)
  }

  const applicant = await getApplicantFromDB({ _id: application.applicant_id })

  if (!applicant) {
    throw notFound(`unexpected: applicant not found for application ${application_id}`)
  }

  const sentMessageId = await sendMailToApplicant({
    application,
    applicant,
    email,
    phone,
    company_recruitment_intention,
    company_feedback,
    refusal_reasons,
  })

  if (sentMessageId?.accepted?.length) {
    const sentAt = new Date()
    await getDbCollection("applications").findOneAndUpdate(
      { _id: application_id },
      {
        $set: {
          company_recruitment_intention,
          // « Modifier ma réponse » annule l'envoi programmé, ce qui efface l'intention et sa date (cf.
          // cancelScheduledRecruiterIntention) : l'envoi les repose ensemble.
          company_recruitment_intention_date: sentAt,
          company_feedback,
          company_feedback_send_status: CompanyFeebackSendStatus.SENT,
          company_feedback_reasons: refusal_reasons,
          company_feedback_date: sentAt,
        },
      }
    )

    if (application.foreign_application_status_url && application.caller === PARTNER_NAMES.Hellowork) {
      await sendApplicationStatusToHellowork({
        status: company_recruitment_intention === ApplicationIntention.ENTRETIEN ? HELLOWORK_STATUS.CONTACTED : HELLOWORK_STATUS.REJECTED,
        application,
      })
    }

    await getDbCollection("applicants_email_logs").insertOne({
      _id: new ObjectId(),
      applicant_id: applicant._id,
      type: company_recruitment_intention === ApplicationIntention.ENTRETIEN ? EMAIL_LOG_TYPE.INTENTION_ENTRETIEN : EMAIL_LOG_TYPE.INTENTION_REFUS,
      message_id: sentMessageId?.messageId ?? null,
      application_id: application._id,
      createdAt: new Date(),
    })
  } else {
    throw internal(`unexpected: intention message not sent for application ${application_id}`)
  }
}

export const processScheduledRecruiterIntentions = async () => {
  try {
    const stream = await getDbCollection("applications")
      .find({
        company_recruitment_intention_date: { $lte: dayjs().subtract(SCHEDULED_REPLY_DELAY_MINUTES, "minutes").toDate() },
        company_feedback_send_status: CompanyFeebackSendStatus.SCHEDULED,
      })
      .stream()

    const transform = new Transform({
      objectMode: true,
      async transform(application: IApplication, _, callback: (error?: Error | null, data?: any) => void) {
        try {
          await processRecruiterIntention({ application })
        } catch (intentionErr) {
          await getDbCollection("applications").updateOne(
            { _id: application._id },
            { $set: { company_feedback_send_status: CompanyFeebackSendStatus.ERROR, company_feedback_date: new Date() } }
          )
          sentryCaptureException(intentionErr)
        }
        callback(null)
      },
    })
    await pipeline(stream, transform)
  } catch (err) {
    sentryCaptureException(err, {
      extra: {
        message: "Erreur technique dans le traitement des intentions des recruteurs",
      },
    })
    throw err
  }
}

export const buildApplicationFromHelloworkAndSaveToDb = async (payload: IHelloworkApplication) => {
  const { job, applicant, resume, statusApiUrl } = payload

  const attachmentContentType = typeof resume.file.contentType === "string" && resume.file.contentType.trim().length > 0 ? resume.file.contentType.trim() : "application/pdf"

  const result = await sendApplicationV2({
    newApplication: {
      applicant_attachment_name: resume.file.fileName,
      applicant_attachment_content: `data:${attachmentContentType};base64,${resume.file.data}`,
      applicant_first_name: applicant.firstName,
      applicant_last_name: applicant.lastName,
      applicant_email: applicant.email,
      applicant_phone: applicant.phoneNumber,
      recipient_id: {
        collectionName: "partners",
        jobId: job.jobId,
      },
      applicant_message: applicant.coverLetter || "",
      foreign_application_id: payload.applicationId,
      foreign_application_status_url: statusApiUrl,
    },
    caller: "hellowork-api",
  })

  return {
    atsApplicationId: result._id.toString(),
  }
}

const sendApplicationStatusToHellowork = async ({ status, application }: { status: HELLOWORK_STATUS; application: IApplication }) => {
  const now = new Date().toISOString()

  const payload = {
    status,
    eventDate: now,
    created: application?.created_at?.toISOString() ?? now,
    jobId: application?.job_id ?? "",
    source: PARTNER_NAMES.Hellowork,
  }

  try {
    await axios.post(application.foreign_application_status_url!, payload)
  } catch (error) {
    captureException(error, {
      extra: {
        applicationId: application._id,
        foreign_application_status_url: application.foreign_application_status_url,
        payload,
      },
    })
  }
}

const sendApplicationDataToPartner = async (partnerJob: IJobsPartnersOfferPrivate, application: IApplication, applicant: IApplicant, applicant_attachment_content: string) => {
  if (partnerJob.partner_label === "Taleez") {
    await sendApplicationDataToTaleez(partnerJob, application, applicant, applicant_attachment_content)
  }
}

const TALEEZ_LINE_BREAK = "<br />"

// Taleez ne reçoit pas le mail recruteur : les réponses aux questions suivent le message, au format de celui-ci
// (retours à la ligne en <br />, cf. prepareMessageForMail).
export const buildTaleezCoverText = ({ applicant_message_to_company, applicant_answers_to_recruiter_questions }: IApplication) => {
  const answers = (applicant_answers_to_recruiter_questions ?? []).filter(({ answer }) => answer.trim())
  if (!answers.length) {
    return applicant_message_to_company
  }
  const motivations = ["Vos motivations", ...answers.map(({ question, answer }) => [question, prepareMessageForMail(answer.trim())].join(TALEEZ_LINE_BREAK))].join(
    TALEEZ_LINE_BREAK + TALEEZ_LINE_BREAK
  )
  return [applicant_message_to_company, motivations].filter(Boolean).join(TALEEZ_LINE_BREAK + TALEEZ_LINE_BREAK)
}

const sendApplicationDataToTaleez = async (partnerJob: IJobsPartnersOfferPrivate, application: IApplication, applicant: IApplicant, applicant_attachment_content: string) => {
  try {
    const payload = {
      jobToken: partnerJob.partner_job_id,
      firstName: applicant.firstname,
      lastName: applicant.lastname,
      email: applicant.email,
      cvData: removeDataUrlPrefix(applicant_attachment_content),
      cvName: application.applicant_attachment_name,
      phone: applicant.phone,
      coverText: buildTaleezCoverText(application),
    }

    await axios.post(config.taleez.url, payload, {
      headers: {
        "X-Partner-Key": config.taleez.partnerKey,
      },
    })

    // no specific response other than http 200 by Taleez, using a placeholder value to mark the application as sent to Taleez
    await getDbCollection("applications").findOneAndUpdate({ _id: application._id }, { $set: { to_company_message_id: "Taleez" } })
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 410) {
      await cancelJobClosedByPartner(partnerJob._id)
      // Pas de capture ici : processApplicationGroup capture l'erreur relancée.
      throw new PartnerJobClosedError(`Offre fermée chez Taleez (410) : candidature non transmise, offre annulée sur LBA. jobId=${partnerJob._id}`, { cause: err })
    }
    captureException(err, {
      extra: {
        message: "Erreur lors de l'envoi de la candidature au partenaire Taleez",
        applicationId: application._id,
        jobId: application.job_id,
      },
    })
    throw err
  }
}

/** Type d'erreur distinct pour que Sentry regroupe les offres fermées chez le partenaire à part des autres échecs d'envoi. */
export class PartnerJobClosedError extends Error {
  override name = "PartnerJobClosedError"
}

export const PARTNER_CLOSED_JOB_REASON = "fermée par le partenaire"

/**
 * Une offre fermée chez Taleez sans être annulée via notre API reste Active : chaque candidature suivante
 * échouerait (#6042). offer_expiration garde sa date, comme pour les autres clôtures (cf. closeOffreWithMotif).
 */
const cancelJobClosedByPartner = async (jobId: ObjectId) => {
  const { modifiedCount } = await changeJobsPartnersStatus(
    { _id: jobId, offer_status: JOB_STATUS_ENGLISH.ACTIVE },
    { status: JOB_STATUS_ENGLISH.ANNULEE, reason: PARTNER_CLOSED_JOB_REASON, grantedBy: "send-application-to-taleez" }
  )
  if (modifiedCount) {
    syncJobPartnersToSearchItemsInBackground([jobId])
  }
}
