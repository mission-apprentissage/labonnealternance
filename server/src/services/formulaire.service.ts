import { badRequest, internal, notFound } from "@hapi/boom"
import equal from "fast-deep-equal"
import { sumBy } from "lodash-es"
import type { Filter } from "mongodb"
import { ObjectId } from "mongodb"
import type {
  ICfaManagedRecruiter,
  IDelegation,
  IJob,
  IJobCreate,
  IJobWithRomeDetail,
  IRecruiter,
  IRecruiterWithRomeDetailAndApplicationCount,
  IReferentielRome,
  IRoleManagement,
  ITrackingCookies,
  zRoutes,
} from "shared"
import { assertUnreachable, JOB_CLOSURE_ORIGIN, JOB_CLOSURE_REASON_BY_ORIGIN, JOB_START_TYPE, JOB_STATUS, JOB_STATUS_ENGLISH, OFFER_DESCRIPTION_MODE, removeAccents } from "shared"
import { LBA_ITEM_TYPE, UNKNOWN_COMPANY } from "shared/constants/lbaitem"
import { CFA, NIVEAUX_POUR_LBA, RECRUITER_STATUS, TRAINING_CONTRACT_TYPE } from "shared/constants/recruteur"
import dayjs from "shared/helpers/dayjs"
import type { ICFA } from "shared/models/cfa.model"
import type { IEntreprise } from "shared/models/entreprise.model"
import { EntrepriseStatus } from "shared/models/entreprise.model"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { type IComputedJobsPartners, JOBS_PARTNERS_OFFER_ORIGIN } from "shared/models/jobs-partners-computed.model"
import type { IModerationTrigger, IOfferModerationStatus } from "shared/models/jobs-partners-moderation.model"
import { MODERATION_CLASSIFICATION_STATUS, MODERATION_TRIGGER } from "shared/models/jobs-partners-moderation.model"
import { AccessEntityType, AccessStatus } from "shared/models/role-management.model"
import type { IUserWithAccount } from "shared/models/user-with-account.model"
import { getOfferApplyPhone } from "shared/models/user-with-account.model"
import { getApplicationsConsultation, getOfferClosure } from "shared/utils/applications-consultation"
import { getLastStatusEvent } from "shared/utils/get-last-status-event"
import { isRecruiterWrittenDescription } from "shared/utils/job-description.utils"
import { normalizeNafCode, normalizeNafLabel } from "shared/utils/naf-utils"
import { withoutRomeCertifications } from "shared/utils/rome-competences.utils"
import type z from "zod"
import { deduplicate } from "@/common/utils/array"
import { asyncForEach } from "@/common/utils/async-utils"
import { getEmailLogos } from "@/common/utils/email-logos"
import { getStaticFilePath } from "@/common/utils/get-static-file-path"
import { maskPersonalData } from "@/common/utils/mask-personal-data"
import { getDbCollection, READ_OWN_WRITES } from "@/common/utils/mongodb-utils"
import { sentryCaptureException } from "@/common/utils/sentry-utils"
import { sanitizeTextField, sanitizeToPlainText } from "@/common/utils/string-utils"
import config from "@/config"
import { getUserManagingOffer } from "./application.service"
import { getCatalogueFormations } from "./catalogue.service"
import { validateCfaManagedContact } from "./cfa-managed-contact.service"
import { buildEstablishmentId, establishmentIdToUserIdAndSiret, getEntrepriseDataFromSiret } from "./etablissement.service"
import { sendDelegationMailToCFA, sendMailNouvelleOffre } from "./formulaire-notifications.service"
import { buildJobStatusChangeUpdate, changeJobsPartnersStatus, JOB_AUTO_CLOSURE_ORIGIN, JOB_PENDING_EXPIRATION_ORIGIN } from "./job-partner-status.service"
import { buildLbaUrl } from "./jobs/job-opportunity/job-opportunity.service"
import {
  buildOfferModerationFields,
  classifyAndRecordInBackground,
  classifyOffreTexts,
  type IModerationTexts,
  type ITimedClassification,
  isBlockingClassification,
  PENDING_MODERATION_DECISION_FILTER,
  recordClassification,
} from "./jobs-partners-moderation.service"
import { alertOffreNonConforme } from "./jobs-partners-moderation-alerts"
import { MODERATION_GRANTED_BY, MODERATION_RELEASED_REASON, moderationBlockReason } from "./jobs-partners-moderation-reasons"
import mailer from "./mailer.service"
import { moderateFreeText } from "./offre-moderation.service"
import { getEntrepriseEngagementFranceTravail } from "./referentiel-engagement-entreprise.service"
import { getComputedUserAccess, getGrantedRoles, getMainRoleManagement } from "./role-management.service"
import { getRomeDetailsFromDB } from "./rome.service"
import { syncJobPartnersToSearchItemsInBackground } from "./search/search-items.service"
import { SENT_TO_COMPANY_FILTER } from "./sent-to-company.filter"
import { saveJobTrafficSourceIfAny } from "./traffic-source.service"
import { isUserEmailChecked, validateUserWithAccountEmail } from "./user-with-account.service"

type ISentDelegation = {
  raison_sociale: string
  siret_code: string
  adresse_etablissement: string
}

const isAuthorizedToPublishJob = async ({ userId, entrepriseId }: { userId: ObjectId; entrepriseId: ObjectId }) => {
  const access = getComputedUserAccess(userId.toString(), await getGrantedRoles(userId.toString()))
  return access.admin || access.entreprises.includes(entrepriseId.toString())
}

/**
 * L'origine du compte (userswithaccounts.origin) est recopiée sur l'offre en dépôt simplifié. Les valeurs
 * qui désignent le site lui-même sont ramenées à l'enum, les origines partenaires sont conservées (#5645).
 */
const LBA_ORIGINS = new Set(["", "lba", "labonnealternance"])

export const normalizeOfferOrigin = (origin?: string | null): string => (origin == null || LBA_ORIGINS.has(origin.trim().toLowerCase()) ? JOBS_PARTNERS_OFFER_ORIGIN.LBA : origin)

type IPublicationStatus = JOB_STATUS_ENGLISH.ACTIVE | JOB_STATUS_ENGLISH.EN_ATTENTE

/** Statut d'une offre LBA hors modération : publiée si le compte peut publier et que l'e-mail est confirmé, en attente sinon. */
const getPublicationStatus = async ({ user, entreprise, isDelegated }: { user: IUserWithAccount; entreprise: IEntreprise; isDelegated: boolean }): Promise<IPublicationStatus> => {
  let isOrganizationValid = false
  if (isDelegated) {
    isOrganizationValid = true
  } else if ("status" in entreprise) {
    const entrepriseStatus = getLastStatusEvent(entreprise.status)?.status ?? null
    isOrganizationValid = entrepriseStatus === EntrepriseStatus.VALIDE && (await isAuthorizedToPublishJob({ userId: user._id, entrepriseId: entreprise._id }))
  }
  return isOrganizationValid && isUserEmailChecked(user) ? JOB_STATUS_ENGLISH.ACTIVE : JOB_STATUS_ENGLISH.EN_ATTENTE
}

const getOfferPublicationStatus = async (offer: IJobsPartnersOfferPrivate): Promise<IPublicationStatus> => {
  const [user, entreprise] = await Promise.all([
    offer.managed_by ? getDbCollection("userswithaccounts").findOne({ _id: offer.managed_by }) : null,
    offer.workplace_siret ? getDbCollection("entreprises").findOne({ siret: offer.workplace_siret }) : null,
  ])
  if (!user || !entreprise) return JOB_STATUS_ENGLISH.EN_ATTENTE
  return getPublicationStatus({ user, entreprise, isDelegated: Boolean(offer.is_delegated) })
}

/**
 * Partie déterministe de moderateFreeText (masquage puis nettoyage), idempotente sur un texte déjà enregistré : le
 * formulaire renvoie le texte stocké, que la passe IA, variable d'un appel à l'autre, ne permet pas de comparer.
 */
const normalizeFreeText = (text: string | null | undefined): string | null => {
  const trimmed = text?.trim()
  return trimmed ? sanitizeTextField(maskPersonalData(trimmed), true) || null : null
}

/** Textes classifiés d'une offre enregistrée : la description n'en fait partie que si le recruteur l'a rédigée. */
export const getStoredModerationTexts = (offer: Pick<IJobsPartnersOfferPrivate, "offer_description" | "offer_description_mode" | "workplace_description">): IModerationTexts => ({
  job_description: offer.offer_description_mode === OFFER_DESCRIPTION_MODE.CUSTOM ? offer.offer_description || null : null,
  job_employer_description: offer.workplace_description || null,
})

/**
 * Offre bloquée dès son dépôt et jamais publiée depuis : le mail « offre publiée » et le partage aux CFA n'ont pas
 * encore eu lieu (cf. createJob, createJobDelegations). Le blocage au dépôt est la seule trace datée de la création.
 */
const isFirstPublication = (offer: Pick<IJobsPartnersOfferPrivate, "offer_status_history" | "created_at">): boolean => {
  const [first] = offer.offer_status_history
  const blockedAtCreation = first?.status === JOB_STATUS_ENGLISH.EN_MODERATION && first.date.getTime() === offer.created_at.getTime()
  return blockedAtCreation && !offer.offer_status_history.some(({ status }) => status === JOB_STATUS_ENGLISH.ACTIVE)
}

/** Enregistre une classification dont l'issue est déjà écrite sur l'offre, et alerte sur un blocage pour non-conformité. */
const recordEnforcedClassification = async ({
  offer,
  trigger,
  classification,
  texts,
  originalText,
  isBlocked,
}: {
  offer: Pick<IJobsPartnersOfferPrivate, "_id" | "managed_by">
  trigger: IModerationTrigger
  classification: ITimedClassification
  texts: IModerationTexts
  originalText: IModerationTexts | null
  isBlocked: boolean
}) => {
  try {
    await recordClassification({ jobId: offer._id, trigger, classification, texts, originalText, updateOffer: false })
    if (isBlocked && classification.result.status === MODERATION_CLASSIFICATION_STATUS.OK) {
      await alertOffreNonConforme(offer)
    }
  } catch (error) {
    // Le statut de l'offre est déjà écrit : la trace manquante ne doit pas faire échouer le dépôt ou l'édition.
    sentryCaptureException(error, { extra: { jobId: offer._id.toString(), trigger } })
  }
}

export const createJob = async ({
  job,
  siret,
  user,
  source,
  origin,
}: {
  job: IJobCreate
  siret: string
  user: IUserWithAccount
  source?: ITrackingCookies
  origin?: string
}): Promise<IJobsPartnersOfferPrivate> => {
  job = withoutSubmittedRomeCertifications(job)
  await validateFieldsFromReferentielRome(job)

  // Modération systématique des champs de description libre (correction + PII, cf #5006),
  // indépendamment du nombre d'utilisations restantes du CTA "Améliorer via l'IA" côté UI.
  const signal = AbortSignal.timeout(config.moderation.classificationTimeoutMs)
  const [moderatedDescription, moderatedEmployerDescription] = await Promise.all([
    moderateFreeText(job.job_description, { signal }),
    moderateFreeText(job.job_employer_description, { signal }),
  ])
  const moderatedJob: IJobCreate = { ...job, job_description: moderatedDescription, job_employer_description: moderatedEmployerDescription }

  const entreprise = await getDbCollection("entreprises").findOne({ siret })
  if (!entreprise) {
    throw new Error(`entreprise non trouvée pour siret=${siret}`)
  }
  const mainRole = await getMainRoleManagement(user._id, true)
  if (!mainRole) {
    throw new Error(`mainRole non trouvé pour user id=${user._id}`)
  }
  if (mainRole.authorized_type === AccessEntityType.CFA) {
    const cfaId = new ObjectId(mainRole.authorized_id)
    const entrepriseManagedByCfa = await getDbCollection("entreprise_managed_by_cfa").findOne({ cfa_id: cfaId, entreprise_id: entreprise._id })
    if (!entrepriseManagedByCfa) {
      throw new Error(`entreprise siret=${siret} gérée par un cfa id=${cfaId} non trouvée`)
    }
  }

  const is_delegated = mainRole.authorized_type === AccessEntityType.CFA

  const texts: IModerationTexts = { job_description: moderatedDescription, job_employer_description: moderatedEmployerDescription }
  const originalText: IModerationTexts = { job_description: job.job_description || null, job_employer_description: job.job_employer_description || null }
  // Blocage actif : la classification a lieu pendant le dépôt, le statut en dépend. Sinon, après la réponse.
  const classification = config.moderation.enforce ? await classifyOffreTexts(texts) : null
  const isBlocked = classification !== null && isBlockingClassification(classification.result)
  const newJobStatus = isBlocked ? JOB_STATUS_ENGLISH.EN_MODERATION : await getPublicationStatus({ user, entreprise, isDelegated: is_delegated })
  const codeRome = job.rome_code.at(0)
  if (!codeRome) {
    throw internal(`inattendu : pas de code rome pour une création d'offre pour siret=${siret}, role._id=${mainRole._id}`)
  }

  let cfa: ICFA | null = null
  if (is_delegated) {
    cfa = await getDbCollection("cfas").findOne({ _id: new ObjectId(mainRole.authorized_id) })
    if (!cfa) {
      throw internal(`inattendu: cfa non trouvé pour role id=${mainRole._id}`)
    }
  }

  const newJobPartner: IJobsPartnersOfferPrivate = await jobCreateToJobsPartner({
    job: moderatedJob,
    cfa: cfa ?? undefined,
    entreprise,
    user,
    status: newJobStatus,
    origin: normalizeOfferOrigin(origin),
  })
  if (classification) {
    Object.assign(newJobPartner, buildOfferModerationFields(classification.result))
  }
  if (classification && isBlocked) {
    // Daté de la création : cf. isFirstPublication.
    newJobPartner.offer_status_history.push({
      status: JOB_STATUS_ENGLISH.EN_MODERATION,
      reason: moderationBlockReason(classification.result),
      date: newJobPartner.created_at,
      granted_by: MODERATION_GRANTED_BY,
    })
  }

  await getDbCollection("jobs_partners").insertOne(newJobPartner)
  // Indexation immédiate dans l'index de recherche (no-op si l'offre n'est pas active).
  syncJobPartnersToSearchItemsInBackground([newJobPartner._id])

  if (classification) {
    await recordEnforcedClassification({ offer: newJobPartner, trigger: MODERATION_TRIGGER.CREATION, classification, texts, originalText, isBlocked })
  } else {
    classifyAndRecordInBackground({ jobId: newJobPartner._id, trigger: MODERATION_TRIGGER.CREATION, texts, originalText })
  }

  const userJobCount = await getDbCollection("jobs_partners").countDocuments({ managed_by: user._id, partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, workplace_siret: siret })

  // Première offre d'une entreprise : pas de mail « nouvelle offre », elle figure dans le mail de
  // validation du compte (cf. sendEmailConfirmationEntreprise)
  if (!(userJobCount === 1 && is_delegated === false)) {
    await sendMailNouvelleOffre(user, newJobPartner)
  }
  if (source) {
    await saveJobTrafficSourceIfAny({ job_id: newJobPartner._id, source })
  }
  return newJobPartner
}

/**
 * Envoie le mail de délégation à chaque CFA concerné, puis le mail de confirmation récapitulatif au recruteur.
 * Utilisé à la fois à la création des délégations (si le compte est déjà validé) et lors du rattrapage
 * différé (`checkForJobActivations`, une fois le compte réellement validé).
 *
 * @param preloadedFormations Résultat déjà chargé de `getCatalogueFormations` pour ces délégations (évite un
 * second aller-retour catalogue quand l'appelant, `createJobDelegations`, l'a déjà fait pour construire les
 * délégations). Absent depuis `checkForJobActivations`, qui ne dispose pas de cette donnée et doit la relire.
 */
const notifyCfaDelegations = async (
  offer: IJobsPartnersOfferPrivate,
  delegations: IDelegation[],
  managingUser: IUserWithAccount,
  preloadedFormations?: Awaited<ReturnType<typeof getCatalogueFormations>>
): Promise<void> => {
  if (!delegations.length) return

  const etablissementIds = delegations.map((delegation) => delegation.etablissement_id).filter((id): id is string => Boolean(id))
  const formations =
    preloadedFormations ??
    (await getCatalogueFormations(
      {
        $or: [{ etablissement_gestionnaire_id: { $in: etablissementIds } }, { etablissement_formateur_id: { $in: etablissementIds } }],
        catalogue_published: true,
      },
      {
        etablissement_gestionnaire_id: 1,
        etablissement_formateur_id: 1,
        etablissement_formateur_entreprise_raison_sociale: 1,
        etablissement_formateur_adresse: 1,
        etablissement_formateur_code_postal: 1,
        etablissement_formateur_localite: 1,
      }
    ))

  // le récap (raison sociale/adresse) vient d'une relecture du catalogue, qui peut ne plus retrouver la formation
  // (dépubliée, etc.) si ce rattrapage tourne longtemps après la sélection initiale du CFA. On ne doit pas pour autant
  // faire dépendre l'envoi du mail de confirmation de la réussite de ce lookup : seul le mail CFA (basé sur les
  // email/siret déjà persistés sur la délégation) doit conditionner l'envoi de la confirmation.
  const sentDelegations: ISentDelegation[] = []
  await Promise.all(
    delegations.map(async (delegation) => {
      const { etablissement_id: etablissementId, siret_code, email } = delegation
      await sendDelegationMailToCFA(email, offer, siret_code)
      const formation = formations.find((formation) => formation.etablissement_gestionnaire_id === etablissementId || formation.etablissement_formateur_id === etablissementId)
      if (!formation) {
        sentryCaptureException(
          internal("Unexpected: no formation found for sent delegation, récap envoyé sans le détail de l'établissement", { jobId: offer._id, etablissementId })
        )
      }
      const { etablissement_formateur_entreprise_raison_sociale, etablissement_formateur_adresse, etablissement_formateur_code_postal, etablissement_formateur_localite } =
        formation ?? {}
      sentDelegations.push({
        raison_sociale: etablissement_formateur_entreprise_raison_sociale || "",
        siret_code,
        adresse_etablissement: formation ? `${etablissement_formateur_adresse}, ${etablissement_formateur_code_postal} ${etablissement_formateur_localite}` : "",
      })
    })
  )

  const jobTitle = offer.offer_title
  const jobUrl = new URL(`${config.publicUrl}/emploi/${LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA}/${offer._id}/${encodeURIComponent(jobTitle)}`)
  await mailer.sendEmail({
    to: managingUser.email,
    subject: `Votre offre a été partagée à ${sentDelegations.length} école(s)`,
    template: getStaticFilePath("./templates/mail-mer-confirmation.mjml.ejs"),
    data: {
      first_name: managingUser.first_name,
      last_name: managingUser.last_name,
      email: managingUser.email,
      phone: managingUser.phone,
      job_title: jobTitle,
      job_url: jobUrl,
      delegations: sentDelegations,
      images: getEmailLogos(),
      publicEmail: config.publicEmail,
    },
  })
}

export const createJobDelegations = async ({ jobId, etablissementCatalogueIds }: { jobId: ObjectId; etablissementCatalogueIds: string[] }): Promise<void> => {
  const offer = await getDbCollection("jobs_partners").findOne({ _id: jobId })
  if (!offer) {
    throw internal("Offre not found", { jobId, etablissementCatalogueIds })
  }
  const managingUser = await getUserManagingOffer(offer)
  const entreprise = await getDbCollection("entreprises").findOne({ siret: offer.workplace_siret ?? undefined })
  let shouldSentMailToCfa = false
  if (entreprise) {
    const role = await getDbCollection("rolemanagements").findOne({
      user_id: managingUser._id,
      authorized_id: entreprise._id.toString(),
      authorized_type: AccessEntityType.ENTREPRISE,
    })
    if (role && getLastStatusEvent(role.status)?.status === AccessStatus.GRANTED) {
      shouldSentMailToCfa = true
    }
  }

  const formations = await getCatalogueFormations(
    {
      $or: [{ etablissement_gestionnaire_id: { $in: etablissementCatalogueIds } }, { etablissement_formateur_id: { $in: etablissementCatalogueIds } }],
      catalogue_published: true,
    },
    {
      etablissement_gestionnaire_courriel: 1,
      etablissement_formateur_siret: 1,
      etablissement_gestionnaire_id: 1,
      etablissement_formateur_id: 1,
      etablissement_formateur_entreprise_raison_sociale: 1,
      etablissement_formateur_adresse: 1,
      etablissement_formateur_code_postal: 1,
      etablissement_formateur_localite: 1,
      etablissement_formateur_courriel: 1,
    }
  )

  const delegations: IDelegation[] = etablissementCatalogueIds.flatMap((etablissementId) => {
    try {
      //TODO: il y a des cas particuliers où des formations ont un siret différent tout en ayant le même etablissement_id
      // les délégations sont enregistrées sur le siret de la première formation trouvée
      // le problème est visible lorsque deux formations avec des sirets différents sont proposées sur la ui. Seule une d'entre elle sera
      // affichées comme délégation envoyée ce qui peut perturber l'utilisateur et le faire tenter de renvoyer la délégation
      const formation = formations.find((formation) => formation.etablissement_gestionnaire_id === etablissementId || formation.etablissement_formateur_id === etablissementId)
      if (!formation) {
        throw internal("Unexpected: no formation found", { jobId, etablissementId })
      }
      const { etablissement_formateur_siret: siret_code, etablissement_gestionnaire_courriel, etablissement_formateur_courriel } = formation ?? {}
      const email = etablissement_formateur_courriel ?? etablissement_gestionnaire_courriel
      if (!email) {
        throw internal("Unexpected: email vide", { jobId, etablissementId })
      }
      if (!siret_code) {
        throw internal("Unexpected: siret vide", { jobId, etablissementId })
      }

      const delegation: IDelegation = {
        email,
        siret_code,
        etablissement_id: etablissementId,
      }
      return [delegation]
    } catch (err) {
      sentryCaptureException(err)
      return []
    }
  })
  // les mails (CFA + confirmation recruteur) ne doivent partir qu'une fois le compte réellement validé :
  // rôle GRANTED sur l'entreprise ET adresse email du recruteur confirmée. Une offre en modération n'est partagée
  // qu'à sa publication (cf. notifyFirstPublication).
  if (shouldSentMailToCfa && isUserEmailChecked(managingUser) && offer.offer_status !== JOB_STATUS_ENGLISH.EN_MODERATION) {
    // `formations` a déjà été chargé ci-dessus pour construire les délégations : il couvre les mêmes établissements
    // et projette déjà tous les champs nécessaires au récap (cf. notifyCfaDelegations), pas besoin de le relire.
    await notifyCfaDelegations(offer, delegations, managingUser, formations)
  }

  const newDelegations = offer.delegations?.concat(delegations) ?? delegations
  await getDbCollection("jobs_partners").updateOne(
    {
      _id: offer._id,
    },
    {
      $set: {
        delegations: newDelegations,
        job_delegation_count: newDelegations.length,
      },
    }
  )
}

export const checkOffreExists = async (id: ObjectId): Promise<boolean> => {
  const count = await getDbCollection("jobs_partners").countDocuments({ _id: id })
  return count === 1
}

const romeDetailJoin = [
  {
    $lookup: {
      from: "referentielromes",
      let: { rome_code: { $arrayElemAt: ["$offer_rome_codes", 0] } },
      pipeline: [{ $match: { $expr: { $eq: ["$rome.code_rome", "$$rome_code"] } } }],
      as: "rome_detail",
    },
  },
  { $unwind: { path: "$rome_detail", preserveNullAndEmptyArrays: true } },
]

// Seules les candidatures transmises au recruteur comptent (cf. SENT_TO_COMPANY_FILTER) ; l'une d'elles est en
// attente tant que le recruteur n'a exprimé aucune intention (#5769).
const applicationCountJoin = [
  {
    $lookup: {
      from: "applications",
      localField: "_id",
      foreignField: "job_id",
      pipeline: [{ $match: SENT_TO_COMPANY_FILTER }, { $project: { _id: 0, company_recruitment_intention: 1 } }],
      as: "applications",
    },
  },
  {
    $addFields: {
      application_count: {
        $size: "$applications",
      },
      pending_application_count: {
        $size: {
          $filter: { input: "$applications", cond: { $eq: [{ $ifNull: ["$$this.company_recruitment_intention", null] }, null] } },
        },
      },
    },
  },
  {
    $unset: ["applications"],
  },
]

export const getJobWithRomeDetail = async (id: string): Promise<IJobWithRomeDetail | null> => {
  const jobPartner = await getDbCollection("jobs_partners").findOne({ _id: new ObjectId(id) })
  if (!jobPartner) {
    return null
  }
  const { managed_by, workplace_siret } = jobPartner
  if (!managed_by) {
    throw internal(`inattendu: managed_by vide pour offre id=${id}`)
  }
  if (!workplace_siret) {
    throw internal(`inattendu: workplace_siret vide pour offre id=${id}`)
  }
  const recruiter = await getRecruiterFromJobsPartnerFilter({
    userId: managed_by,
    siret: workplace_siret,
    addApplicationCounts: false,
    filter: {
      _id: new ObjectId(id),
    },
  })
  const jobOpt = recruiter?.jobs.at(0) ?? null
  if (jobOpt?.rome_detail) {
    // @ts-expect-error
    delete jobOpt.rome_detail.couple_appellation_rome
    // @ts-expect-error
    delete jobOpt.rome_detail._id
  }
  if (jobOpt) {
    jobOpt.ft_support = jobPartner.ft_support ?? null
  }
  return jobOpt
}

export const getFormulaireWithRomeDetail = async ({ establishment_id }: { establishment_id: string }): Promise<IRecruiter | null> => {
  const { userId, siret } = establishmentIdToUserIdAndSiret(establishment_id)
  const recruiter = await getRecruiterFromJobsPartnerFilter({ userId, siret, addApplicationCounts: false })
  recruiter?.jobs.forEach((job) => {
    if (!job.rome_detail) return
    // @ts-expect-error
    delete job.rome_detail.couple_appellation_rome
    // @ts-expect-error
    delete job.rome_detail._id
  })
  return recruiter
}

export const getFormulaireWithRomeDetailAndApplicationCount = async ({
  establishment_id,
}: {
  establishment_id: string
}): Promise<IRecruiterWithRomeDetailAndApplicationCount | null> => {
  const { userId, siret } = establishmentIdToUserIdAndSiret(establishment_id)
  return getRecruiterFromJobsPartnerFilter({ userId, siret, addApplicationCounts: true })
}

/** Compte CFA propriétaire de l'organisation : le plus ancien rôle validé sur ce CFA. */
export const getCfaReferenceRole = async (cfaId: ObjectId) =>
  (await getDbCollection("rolemanagements").find({ authorized_type: AccessEntityType.CFA, authorized_id: cfaId.toString() }).toArray())
    .filter((role) => getLastStatusEvent(role.status)?.status === AccessStatus.GRANTED)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0] ?? null

export const getFormulairesForCfaManagedEnterprises = async (userId: ObjectId, cfaId: ObjectId, isAdmin: boolean = false): Promise<ICfaManagedRecruiter[]> => {
  const [ownRole, entreprisesManagedByCfa, cfa] = await Promise.all([
    getDbCollection("rolemanagements").findOne({ user_id: userId, authorized_type: AccessEntityType.CFA, authorized_id: cfaId.toString() }),
    getDbCollection("entreprise_managed_by_cfa").find({ cfa_id: cfaId }).toArray(),
    getDbCollection("cfas").findOne({ _id: cfaId }),
  ])
  // Un admin n'a pas nécessairement de role CFA sur ce cfaId : on retombe sur le compte CFA
  // propriétaire de l'organisation pour construire les establishment_id et filtrer les offres.
  const mainRole = ownRole ?? (isAdmin ? await getCfaReferenceRole(cfaId) : null)
  if (!mainRole && isAdmin) {
    return []
  }
  if (!mainRole) {
    throw internal(`inattendu: mainRole vide pour userId=${userId}`)
  }
  if (mainRole.authorized_type !== AccessEntityType.CFA) {
    throw internal(`inattendu: mainRole pour userId=${userId} n'est pas de type CFA`)
  }
  if (!cfa) {
    throw notFound(`Aucun CFA ayant pour id ${cfaId.toString()}`)
  }
  const cfaUserId = mainRole.user_id
  const user = await getDbCollection("userswithaccounts").findOne({ _id: cfaUserId })
  if (!user) {
    throw internal(`inattendu: user vide pour userId=${cfaUserId}`)
  }
  const entrepriseIds = entreprisesManagedByCfa.map(({ entreprise_id }) => entreprise_id)
  const entreprises = await getDbCollection("entreprises")
    .find({ _id: { $in: entrepriseIds } })
    .toArray()

  if (entreprises.length === 0) return []

  const sirets = deduplicate(entreprises.map((x) => x.siret))

  const allJobsWithRomeDetail = (await getDbCollection("jobs_partners")
    .aggregate([
      {
        $match: {
          partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
          workplace_siret: { $in: sirets },
          managed_by: cfaUserId,
        },
      },
      ...romeDetailJoin,
      ...applicationCountJoin,
    ])
    .toArray()) as (IJobsPartnersOfferPrivate & { rome_detail?: IReferentielRome; application_count?: number; pending_application_count?: number })[]

  const entreprisesBySiret = new Map(entreprises.map((e) => [e.siret, e]))
  const cfaEntreprisesByEntrepriseId = new Map(entreprisesManagedByCfa.map((e) => [e.entreprise_id.toString(), e]))

  const jobsBySiret = new Map<string, (typeof allJobsWithRomeDetail)[number][]>()
  for (const job of allJobsWithRomeDetail) {
    if (job.workplace_siret) {
      const jobList = jobsBySiret.get(job.workplace_siret) ?? []
      jobList.push(job)
      jobsBySiret.set(job.workplace_siret, jobList)
    }
  }

  const recruiters: ICfaManagedRecruiter[] = []
  for (const siret of sirets) {
    const entreprise = entreprisesBySiret.get(siret)
    if (!entreprise) {
      throw internal(`inattendu: entreprise non trouvée pour siret=${siret}`)
    }
    const entrepriseManagedByCfa = cfaEntreprisesByEntrepriseId.get(entreprise._id.toString())
    if (!entrepriseManagedByCfa) {
      throw internal(`inattendu: aucune entrepriseManagedByCfa cfaId=${cfaId.toString()} siret=${siret}`)
    }
    const jobs = jobsBySiret.get(siret) ?? []
    const recruiter = jobPartnersToRecruiter(jobs, mainRole, user, entreprise, cfa)
    recruiter.jobs.forEach((job) => {
      // @ts-expect-error
      delete job.candidatures
      // @ts-expect-error
      delete job.candidatures_en_attente
      // @ts-expect-error
      delete job.job_closure
    })
    const { email, first_name, last_name, phone } = entrepriseManagedByCfa
    // « En attente » suit la règle du tableau des offres (cf. CandidaturesCell) : offres dont les candidatures sont encore consultables.
    const isConsultable = (job: IJobsPartnersOfferPrivate) =>
      getApplicationsConsultation({ expiration: job.offer_expiration, closure: getOfferClosure(job) }).status !== "unavailable"
    recruiters.push({
      ...recruiter,
      email,
      first_name,
      last_name,
      phone,
      applications_count: sumBy(jobs, (job) => job.application_count ?? 0),
      pending_applications_count: sumBy(jobs.filter(isConsultable), (job) => job.pending_application_count ?? 0),
    })
  }
  return recruiters
}

/**
 * Un utilisateur a un rôle par organisation : le statut affiché pour les offres d'un siret est celui
 * du rôle sur l'entreprise de ce siret, et non le premier rôle trouvé, qui peut être refusé sur une
 * autre entreprise. Les offres déléguées relèvent du rôle CFA.
 */
export const selectRoleForEntreprise = <T extends { authorized_type: string; authorized_id: string }>(
  roles: T[],
  entreprise: { _id: ObjectId },
  context: { userId: ObjectId; siret: string }
): T | null => {
  const entrepriseRole = roles.find((role) => role.authorized_type === AccessEntityType.ENTREPRISE && role.authorized_id === entreprise._id.toString())
  if (entrepriseRole) return entrepriseRole
  const cfaRole = roles.find((role) => role.authorized_type === AccessEntityType.CFA)
  if (cfaRole) return cfaRole
  // aucun rôle ne correspond à ce siret : repli sur le premier rôle plutôt que de faire échouer
  // l'espace recruteur, signalé à Sentry pour que l'incohérence se voie.
  const fallback = roles.at(0) ?? null
  if (fallback) {
    sentryCaptureException(internal("aucun rôle sur l'entreprise du siret, repli sur le premier rôle"), {
      level: "warning",
      extra: { userId: context.userId.toString(), siret: context.siret, authorizedId: fallback.authorized_id },
    })
  }
  return fallback
}

const getRecruiterFromJobsPartnerFilter = async ({
  userId,
  siret,
  filter,
  addApplicationCounts = false,
}: {
  userId: ObjectId
  siret: string
  filter?: Filter<IJobsPartnersOfferPrivate>
  addApplicationCounts?: boolean
}): Promise<IRecruiterWithRomeDetailAndApplicationCount | null> => {
  const jobsWithRomeDetail = (await getDbCollection("jobs_partners")
    .aggregate([
      {
        $match: {
          $and: [
            filter ?? {},
            {
              partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
              workplace_siret: siret,
              managed_by: userId,
            },
          ],
        },
      },
      ...romeDetailJoin,
      ...(addApplicationCounts ? applicationCountJoin : []),
    ])
    .toArray()) as (IJobsPartnersOfferPrivate & { rome_detail?: IReferentielRome; application_count?: number; pending_application_count?: number })[]

  const [roles, entreprise, user] = await Promise.all([
    getDbCollection("rolemanagements")
      .find({ user_id: userId, authorized_type: { $in: [AccessEntityType.CFA, AccessEntityType.ENTREPRISE] } })
      .toArray(),
    getDbCollection("entreprises").findOne({ siret }),
    getDbCollection("userswithaccounts").findOne({ _id: userId }),
  ])
  if (!entreprise) {
    throw internal("inattendu: entreprise vide", { userId: userId.toString(), siret })
  }
  const mainRole = selectRoleForEntreprise(roles, entreprise, { userId, siret })
  if (!mainRole) {
    throw internal("inattendu: mainRole vide", { userId: userId.toString(), siret })
  }
  if (!user) {
    throw internal("inattendu: user vide", { userId: userId.toString(), siret })
  }
  let cfa: ICFA | null = null
  if (mainRole.authorized_type === AccessEntityType.CFA) {
    cfa = await getDbCollection("cfas").findOne({ _id: new ObjectId(mainRole.authorized_id) })
    if (!cfa) {
      throw internal(`inattendu: cfa non trouvé pour role id=${mainRole._id}`)
    }
  }

  const recruiter = jobPartnersToRecruiter(jobsWithRomeDetail, mainRole, user, entreprise, cfa ?? undefined)
  if (!addApplicationCounts) {
    recruiter.jobs.forEach((job) => {
      // @ts-expect-error
      delete job.candidatures
      // @ts-expect-error
      delete job.candidatures_en_attente
      // @ts-expect-error
      delete job.job_closure
    })
  }
  return recruiter
}

/**
 * @description Archive existing formulaire and cancel all its job offers
 */
export const archiveFormulaireByEstablishmentId = async (id: string) => {
  const { userId, siret } = establishmentIdToUserIdAndSiret(id)
  await archiveFormulaire(userId, siret)
}

/** Motif tracé dans offer_status_history quand tout le formulaire d'un recruteur est archivé. */
export const ARCHIVE_FORMULAIRE_REASON = "formulaire du recruteur archivé"

export const archiveFormulaire = async (userId: ObjectId, siret: string) => {
  const now = new Date()
  const change = { reason: ARCHIVE_FORMULAIRE_REASON, grantedBy: "archive-formulaire", date: now, status: JOB_STATUS_ENGLISH.ANNULEE } as const
  const recruiterOffersFilter = { managed_by: userId, workplace_siret: siret, partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA }

  // Les offres déjà closes ne sont pas touchées : repasser une offre POURVUE en Cancelled perdrait un
  // recrutement réussi pour la mesure d'impact, et réécrire updated_at ferait remonter des
  // annulations anciennes dans les tableaux de bord datés sur ce champ (#5429). offer_expiration :
  // cf. closeOffreWithMotif.
  await changeJobsPartnersStatus(
    { ...recruiterOffersFilter, offer_status: { $in: [JOB_STATUS_ENGLISH.ACTIVE, JOB_STATUS_ENGLISH.EN_ATTENTE, JOB_STATUS_ENGLISH.EN_MODERATION] } },
    change
  )
  const mainRole = await getMainRoleManagement(userId)
  if (mainRole?.authorized_type === AccessEntityType.CFA) {
    const entreprise = await getDbCollection("entreprises").findOne({ siret })
    if (entreprise) {
      await getDbCollection("entreprise_managed_by_cfa").deleteOne({
        entreprise_id: entreprise._id,
        cfa_id: new ObjectId(mainRole.authorized_id),
      })
    }
  }
}

/**
 * @description Archive existing delegated formulaires and cancel all its job offers
 */
export const archiveDelegatedFormulaire = async (userId: ObjectId, cfaId: ObjectId) => {
  const delegatedEntreprises = await getDbCollection("entreprise_managed_by_cfa").find({ cfa_id: cfaId }).toArray()
  await asyncForEach(delegatedEntreprises, async (managedEntreprise) => {
    const entreprise = await getDbCollection("entreprises").findOne({ _id: managedEntreprise.entreprise_id })
    if (entreprise) {
      await archiveFormulaire(userId, entreprise.siret)
    }
  })
}

type PatchOffreBody = z.output<(typeof zRoutes.put)["/formulaire/offre/:jobId"]["body"]>

const resolveContractStartFromJob = (job: Pick<PatchOffreBody, "job_start_type" | "job_start_date">, fallbackDate: Date): Date => {
  const startType = job.job_start_type
  if (startType === JOB_START_TYPE.DES_QUE_POSSIBLE) {
    return fallbackDate
  }
  return job.job_start_date
}

export const patchOffre = async (id: ObjectId, payload: PatchOffreBody): Promise<void> => {
  payload = withoutSubmittedRomeCertifications(payload)
  await validateFieldsFromReferentielRome(payload)

  const existingJob = await getDbCollection("jobs_partners").findOne({ _id: id })
  if (!existingJob) {
    throw internal("Job not found")
  }

  const job = payload
  const now = new Date()

  // Modération systématique des champs de description libre (correction + PII, cf #5006),
  // indépendamment du nombre d'utilisations restantes du CTA "Améliorer via l'IA" côté UI.
  const signal = AbortSignal.timeout(config.moderation.classificationTimeoutMs)
  const [moderatedDescription, moderatedEmployerDescription] = await Promise.all([
    moderateFreeText(job.job_description, { signal }),
    job.job_employer_description !== undefined ? moderateFreeText(job.job_employer_description, { signal }) : undefined,
  ])

  const romeDetails = await getRomeDetailsFromDB(job.rome_code[0])

  const texts: IModerationTexts = {
    job_description: moderatedDescription,
    job_employer_description: job.job_employer_description !== undefined ? moderatedEmployerDescription || null : existingJob.workplace_description,
  }
  const originalText: IModerationTexts = {
    job_description: job.job_description || null,
    job_employer_description: job.job_employer_description || null,
  }
  const storedTexts = getStoredModerationTexts(existingJob)
  // Seuls les textes libres sont classifiés : une édition qui ne les change pas ne remet pas l'offre en revue.
  const textsChanged =
    normalizeFreeText(job.job_description) !== storedTexts.job_description ||
    (job.job_employer_description !== undefined && normalizeFreeText(job.job_employer_description) !== storedTexts.job_employer_description)
  const wasInReview = existingJob.offer_status === JOB_STATUS_ENGLISH.EN_MODERATION
  // Une offre déjà en modération y reste tant qu'un verdict ne l'en sort pas, même blocage désactivé.
  const enforce = config.moderation.enforce || wasInReview
  const classification = enforce && textsChanged ? await classifyOffreTexts(texts) : null
  const isBlocked = classification !== null && isBlockingClassification(classification.result)

  let offerStatus = getOfferStatus(job.job_status, RECRUITER_STATUS.ACTIF)
  if (wasInReview) {
    offerStatus = classification && !isBlocked ? await getOfferPublicationStatus(existingJob) : JOB_STATUS_ENGLISH.EN_MODERATION
  } else if (isBlocked && (offerStatus === JOB_STATUS_ENGLISH.ACTIVE || offerStatus === JOB_STATUS_ENGLISH.EN_ATTENTE)) {
    offerStatus = JOB_STATUS_ENGLISH.EN_MODERATION
  }

  const jobPartnerUpdate: Partial<IJobsPartnersOfferPrivate> = {
    offer_opening_count: job.job_count ?? 1,
    offer_expiration: job.job_expiration_date,
    contract_start: resolveContractStartFromJob(job, existingJob.created_at),
    contract_start_type: job.job_start_type,
    contract_start_is_flexible: job.job_start_type === JOB_START_TYPE.PRECISE_DATE ? Boolean(job.job_start_date_flexible) : false,
    offer_status: offerStatus,
    contract_type: job.job_type ?? [TRAINING_CONTRACT_TYPE.APPRENTISSAGE, TRAINING_CONTRACT_TYPE.PROFESSIONNALISATION],
    updated_at: now,
    offer_rome_codes: job.rome_code ?? null,
    ...getRomeContentFields({ competences_rome: job.competences_rome, romeDetails, isCustomDescription: Boolean(moderatedDescription) }),
    offer_description: moderatedDescription || romeDetails?.definition || "",
    contract_duration: job.job_duration ?? null,
    offer_target_diploma: getDiplomaLevel(job.job_level_label) ?? null,
    // cf. jobCreateToJobsPartner (offer_title_custom)
    offer_title: sanitizeToPlainText(job.offer_title_custom) || job.rome_appellation_label || existingJob.offer_title,
    offer_rome_appellation: job.rome_appellation_label,
    workplace_description: job.job_employer_description !== undefined ? moderatedEmployerDescription || null : existingJob.workplace_description,
    to_applicant_questions: job.to_applicant_questions,
    contract_rythm: job.job_rythm,
    ...(job.ft_support !== undefined && { ft_support: job.ft_support }),
    ...(classification && buildOfferModerationFields(classification.result)),
  }

  const isModerationTransition = offerStatus !== existingJob.offer_status && (wasInReview || offerStatus === JOB_STATUS_ENGLISH.EN_MODERATION)
  if (isModerationTransition && classification) {
    const { offer_status, updated_at, ...extraSet } = jobPartnerUpdate
    const updated = await getDbCollection("jobs_partners").findOneAndUpdate(
      { _id: id },
      buildJobStatusChangeUpdate({
        status: offerStatus,
        reason: isBlocked ? moderationBlockReason(classification.result) : MODERATION_RELEASED_REASON,
        grantedBy: MODERATION_GRANTED_BY,
        date: now,
        extraSet,
      }),
      { returnDocument: "after" }
    )
    syncJobPartnersToSearchItemsInBackground([id])
    if (updated && offerStatus === JOB_STATUS_ENGLISH.ACTIVE) {
      await notifyFirstPublication(existingJob, updated)
    }
  } else {
    await getDbCollection("jobs_partners").updateOne({ _id: id }, { $set: jobPartnerUpdate })
  }

  if (classification) {
    await recordEnforcedClassification({ offer: existingJob, trigger: MODERATION_TRIGGER.EDITION, classification, texts, originalText, isBlocked })
  } else if (textsChanged) {
    classifyAndRecordInBackground({ jobId: id, trigger: MODERATION_TRIGGER.EDITION, texts, originalText })
  }
}

export const updateJobDelegation = async (jobId: ObjectId, delegation: IDelegation) => {
  const now = new Date()
  await getDbCollection("jobs_partners").bulkWrite(
    [
      { updateOne: { filter: { _id: jobId }, update: { $set: { updated_at: now } } } },
      { updateOne: { filter: { _id: jobId }, update: { $pull: { delegations: { siret_code: delegation.siret_code } } } } },
      { updateOne: { filter: { _id: jobId }, update: { $push: { delegations: delegation } } } },
    ],
    { ordered: true }
  )
}

/**
 * @description Clôture une offre (POURVUE ou ANNULEE) avec un motif de clôture, quelle que soit l'origine
 * (mail transactionnel via magic-link, ou interface d'admin/dashboard)
 */
export const closeOffreWithMotif = async ({
  id,
  offer_status,
  origin,
  job_status_comment,
  job_status_comment_precision,
  job_recruitment_channel,
}: {
  id: ObjectId
  offer_status: JOB_STATUS_ENGLISH
  origin: JOB_CLOSURE_ORIGIN
  job_status_comment: string
  job_status_comment_precision?: string
  job_recruitment_channel?: string
}): Promise<{ alreadyClosed: boolean }> => {
  const now = new Date()
  const offerFilter = { partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, _id: id }
  // Le recruteur peut clore son offre en modération. Un administrateur ou un OPCO ne clôt pas une offre qui attend une
  // décision : seuls Valider et Refuser la tranchent, en gardant la trace et en prévenant le recruteur (#5499).
  const isModerator = origin === JOB_CLOSURE_ORIGIN.ESPACE_PRO_ADMIN || origin === JOB_CLOSURE_ORIGIN.ESPACE_PRO_OPCO
  const moderatorFilter = isModerator ? { offer_status: { $ne: JOB_STATUS_ENGLISH.EN_MODERATION }, $nor: [PENDING_MODERATION_DECISION_FILTER] } : {}

  // Écriture si le statut change, ou si la dernière entrée de l'historique est une expiration ou le
  // seuil de candidatures : leur mail arrive sur une offre déjà Cancelled, et la réponse du recruteur
  // s'ajoute à la clôture automatique (#5722). Un lien cliqué deux fois trouve sa propre entrée en
  // dernier et n'écrit pas de doublon (#5429). Les autres clôtures (désactivation admin, archivage,
  // doublons) ne sollicitent pas de réponse et ne reçoivent pas d'entrée supplémentaire.
  //
  // returnDocument: "before" pour distinguer une clôture d'une offre déjà close : `alreadyClosed`
  // pilote l'écran de confirmation côté recruteur.
  //
  // `reason` dit comment l'offre a été fermée, déduit de l'origine (cf. JOB_CLOSURE_REASON) ; le
  // motif de la modale va dans job_status_comment, sans être recopié dans l'historique.
  // offer_expiration garde sa date initiale, la date de clôture est dans offer_status_history.
  const lastEntryAwaitsMailAnswer = { $in: [{ $last: "$offer_status_history.granted_by" }, Object.values(JOB_AUTO_CLOSURE_ORIGIN)] }
  const found = await getDbCollection("jobs_partners").findOneAndUpdate(
    { ...offerFilter, ...moderatorFilter, $or: [{ offer_status: { $ne: offer_status } }, { $expr: lastEntryAwaitsMailAnswer }] },
    buildJobStatusChangeUpdate({
      status: offer_status,
      reason: JOB_CLOSURE_REASON_BY_ORIGIN[origin],
      grantedBy: origin,
      date: now,
      extraSet: { job_status_comment, job_status_comment_precision, job_recruitment_channel },
    }),
    {
      returnDocument: "before",
    }
  )

  if (!found) {
    // Trois causes possibles : l'offre n'existe pas, elle attend une décision de modération et l'acteur
    // est un modérateur, ou la clôture est déjà enregistrée (double-clic).
    const existing = await getDbCollection("jobs_partners").findOne(offerFilter, { projection: { _id: 1, offer_status: 1 } })
    if (!existing) {
      throw new Error(`could not find lba offer with id=${id}`)
    }
    const awaitsDecision = async () =>
      existing.offer_status === JOB_STATUS_ENGLISH.EN_MODERATION ||
      (await getDbCollection("jobs_partners").countDocuments({ ...offerFilter, ...PENDING_MODERATION_DECISION_FILTER })) > 0
    if (isModerator && (await awaitsDecision())) {
      throw badRequest("L'offre attend une décision de modération : elle se valide ou se refuse depuis la page de modération de l'offre")
    }
    return { alreadyClosed: true }
  }

  syncJobPartnersToSearchItemsInBackground([id])
  return { alreadyClosed: found.offer_status !== JOB_STATUS_ENGLISH.ACTIVE && found.offer_status !== JOB_STATUS_ENGLISH.EN_MODERATION }
}

const PROLONGABLE_OFFER_STATUSES = [JOB_STATUS_ENGLISH.ACTIVE, JOB_STATUS_ENGLISH.EN_ATTENTE]
const OFFER_NOT_PROLONGABLE_MESSAGE = "L'offre n'est plus publiée : sa publication ne peut plus être prolongée"

export const extendOffre = async (id: ObjectId, jobFields: Pick<IJobCreate, "job_start_date" | "job_start_type" | "job_start_date_flexible">): Promise<Date> => {
  const now = new Date()
  const { job_start_date_flexible, job_start_type } = jobFields
  const contractStart = resolveContractStartFromJob(jobFields, now)
  const isAsapStart = job_start_type === JOB_START_TYPE.DES_QUE_POSSIBLE

  const current = await getDbCollection("jobs_partners").findOne({ _id: id }, { projection: { offer_status: 1, offer_expiration: 1 } })
  if (!current) throw notFound(`could not find lba offer with id=${id}`)
  if (!PROLONGABLE_OFFER_STATUSES.includes(current.offer_status)) throw badRequest(OFFER_NOT_PROLONGABLE_MESSAGE)
  const previousExpiration = current.offer_expiration ?? null
  // La prolongation s'ajoute à la durée restante (#6251) ; une offre déjà expirée repart de la date du jour.
  const newExpiration = addExpirationPeriod(previousExpiration && previousExpiration > now ? previousExpiration : now).toDate()
  const jobPartnersFields: Partial<IJobsPartnersOfferPrivate> = {
    offer_expiration: newExpiration,
    job_last_prolongation_date: now,
    relance_mail_expiration_J7: null,
    relance_mail_expiration_J1: null,
    updated_at: now,
    contract_start: contractStart,
    contract_start_is_flexible: !isAsapStart && Boolean(job_start_date_flexible),
    contract_start_type: job_start_type,
  }

  const found = await getDbCollection("jobs_partners").findOneAndUpdate(
    // Mêmes statuts que l'action « Prolonger » du tableau des offres : une offre close ou en modération ne se prolonge pas,
    // la nouvelle date d'expiration ne la republierait pas. Le filtre sur offer_expiration écarte une prolongation simultanée
    // (deux requêtes lues avant la première écriture) ; une prolongation postérieure à cette écriture ajoute bien 2 mois de plus.
    { _id: id, offer_status: { $in: PROLONGABLE_OFFER_STATUSES }, offer_expiration: previousExpiration },
    [
      {
        $set: {
          job_prolongation_count: { $add: [{ $ifNull: ["$job_prolongation_count", 0] }, 1] },
          // "$offer_expiration" se lit avant le $set de l'étape : c'est la date d'expiration du cycle prolongé (cf. ZOfferExpirationReminder).
          offer_prolongation_history: {
            $concatArrays: [
              { $ifNull: ["$offer_prolongation_history", []] },
              [{ date: now, previous_expiration: { $ifNull: ["$offer_expiration", null] }, new_expiration: newExpiration }],
            ],
          },
          ...jobPartnersFields,
        },
      },
    ],
    {
      returnDocument: "after",
    }
  )
  if (!found) {
    const latest = await getDbCollection("jobs_partners").findOne({ _id: id }, { projection: { offer_status: 1, offer_expiration: 1 } })
    if (!latest) throw notFound(`could not find lba offer with id=${id}`)
    if (!PROLONGABLE_OFFER_STATUSES.includes(latest.offer_status) || !latest.offer_expiration) throw badRequest(OFFER_NOT_PROLONGABLE_MESSAGE)
    return latest.offer_expiration
  }
  const { offer_expiration } = found
  if (!offer_expiration) {
    throw new Error("inattendu: offer_expiration vide")
  }
  return offer_expiration
}

const activateAndExtendOffre = async (id: ObjectId) => {
  const found = await getDbCollection("jobs_partners").findOneAndUpdate(
    {
      _id: id,
    },
    buildJobStatusChangeUpdate({
      status: JOB_STATUS_ENGLISH.ACTIVE,
      reason: "compte recruteur validé",
      grantedBy: "activate-and-extend-offre",
      extraSet: { offer_expiration: addExpirationPeriod(dayjs()).toDate() },
    }),
    { returnDocument: "after" }
  )
  if (!found) {
    throw new Error(`could not find lba offer with id=${id}`)
  }
  syncJobPartnersToSearchItemsInBackground([id])
  return found
}

/** Première publication d'une offre bloquée dès son dépôt : mail « offre publiée » et partage aux CFA, différés jusque-là. */
const notifyFirstPublication = async (before: IJobsPartnersOfferPrivate, published: IJobsPartnersOfferPrivate) => {
  if (!isFirstPublication(before) || !published.managed_by) return
  const user = await getDbCollection("userswithaccounts").findOne({ _id: published.managed_by })
  if (!user) return
  await sendMailNouvelleOffre(user, published)
  await notifyCfaDelegations(published, published.delegations ?? [], user)
}

/** Texte saisi lors de la dernière classification qui le connaît : une reclassification part du texte enregistré, déjà masqué. */
const getLatestOriginalText = async (jobId: ObjectId) =>
  (await getDbCollection("jobs_partners_moderations").findOne({ job_id: jobId, original_text: { $ne: null } }, { sort: { created_at: -1 } }))?.original_text ?? null

/**
 * Reclassification d'une offre enregistrée (reprise, relance par un modérateur), avec la matrice du lot 1. Une offre en
 * modération suit applyClassificationToOfferInReview. Une offre publiée n'est bloquée, blocage actif, que sur un verdict
 * non conforme : une panne du classifieur ne retire pas une offre en ligne. Elle entre sinon dans la file de modération.
 */
export const applyStoredOfferClassification = async (params: Parameters<typeof applyClassificationToOfferInReview>[0]): Promise<{ released: boolean }> => {
  const { offer, trigger, classification, grantedBy } = params
  if (offer.offer_status === JOB_STATUS_ENGLISH.EN_MODERATION) {
    return applyClassificationToOfferInReview(params)
  }
  const texts = getStoredModerationTexts(offer)
  await recordClassification({ jobId: offer._id, trigger, classification, texts, originalText: await getLatestOriginalText(offer._id), updateOffer: false })
  const { result } = classification
  const moderationFields = buildOfferModerationFields(result)
  const isNonConforme = result.status === MODERATION_CLASSIFICATION_STATUS.OK && isBlockingClassification(result)
  if (config.moderation.enforce && isNonConforme && offer.offer_status === JOB_STATUS_ENGLISH.ACTIVE) {
    const blocked = await getDbCollection("jobs_partners").updateOne(
      { _id: offer._id, offer_status: JOB_STATUS_ENGLISH.ACTIVE },
      buildJobStatusChangeUpdate({ status: JOB_STATUS_ENGLISH.EN_MODERATION, reason: moderationBlockReason(result), grantedBy, extraSet: moderationFields })
    )
    if (blocked.modifiedCount) {
      syncJobPartnersToSearchItemsInBackground([offer._id])
      await alertOffreNonConforme(offer).catch((error) => sentryCaptureException(error))
    }
    return { released: false }
  }
  await getDbCollection("jobs_partners").updateOne({ _id: offer._id }, { $set: moderationFields })
  return { released: false }
}

/**
 * Applique une nouvelle classification à une offre en modération (nouvelle tentative, reprise) : un verdict réel la
 * publie selon l'état du compte, comme à son dépôt ; sinon elle reste en modération avec l'issue de la tentative.
 * N'agit que si l'offre est toujours en modération, pour ne pas écraser une décision prise entre-temps.
 */
export const applyClassificationToOfferInReview = async ({
  offer,
  trigger,
  classification,
  grantedBy,
  offerModerationStatus,
}: {
  offer: IJobsPartnersOfferPrivate
  trigger: IModerationTrigger
  classification: ITimedClassification
  grantedBy: string
  /** Issue à écrire sur l'offre si la classification est indisponible : `epuise` après la dernière nouvelle tentative. */
  offerModerationStatus?: IOfferModerationStatus
}): Promise<{ released: boolean }> => {
  const texts = getStoredModerationTexts(offer)
  await recordClassification({ jobId: offer._id, trigger, classification, texts, originalText: await getLatestOriginalText(offer._id), updateOffer: false })

  const isBlocked = isBlockingClassification(classification.result)
  const isUnavailable = classification.result.status !== MODERATION_CLASSIFICATION_STATUS.OK
  const moderationFields = {
    ...buildOfferModerationFields(classification.result),
    ...(isUnavailable && offerModerationStatus ? { offer_moderation_status: offerModerationStatus } : {}),
  }
  const inReviewFilter = { _id: offer._id, offer_status: JOB_STATUS_ENGLISH.EN_MODERATION }
  if (isBlocked) {
    await getDbCollection("jobs_partners").updateOne(inReviewFilter, { $set: moderationFields })
    if (!isUnavailable) {
      await alertOffreNonConforme(offer).catch((error) => sentryCaptureException(error))
    }
    return { released: false }
  }

  const published = await releaseOfferInReview({ offer, reason: MODERATION_RELEASED_REASON, grantedBy, extraSet: moderationFields })
  return { released: published !== null }
}

/**
 * Sortie de modération par un verdict ou une décision humaine : l'offre prend le statut qu'elle aurait eu à son dépôt, et
 * une offre publiée repart pour une durée de publication complète. Renvoie null si l'offre n'est plus en modération.
 */
export const releaseOfferInReview = async ({
  offer,
  reason,
  grantedBy,
  extraSet = {},
  extraFilter = {},
}: {
  offer: IJobsPartnersOfferPrivate
  reason: string
  grantedBy: string
  extraSet?: Partial<IJobsPartnersOfferPrivate>
  extraFilter?: Filter<IJobsPartnersOfferPrivate>
}): Promise<IJobsPartnersOfferPrivate | null> => {
  const status = await getOfferPublicationStatus(offer)
  const expirationFields =
    status === JOB_STATUS_ENGLISH.ACTIVE ? { offer_expiration: addExpirationPeriod(dayjs()).toDate(), relance_mail_expiration_J7: null, relance_mail_expiration_J1: null } : {}
  const published = await getDbCollection("jobs_partners").findOneAndUpdate(
    { ...extraFilter, _id: offer._id, offer_status: JOB_STATUS_ENGLISH.EN_MODERATION },
    buildJobStatusChangeUpdate({ status, reason, grantedBy, extraSet: { ...extraSet, ...expirationFields } }),
    { returnDocument: "after" }
  )
  if (!published) return null
  syncJobPartnersToSearchItemsInBackground([offer._id])
  if (status === JOB_STATUS_ENGLISH.ACTIVE) {
    await notifyFirstPublication(offer, published)
  }
  return published
}

/**
 * Publie les offres d'un recruteur dont le compte peut désormais publier, et les renvoie : les offres EN_ATTENTE, et
 * celles annulées à leur date pendant l'attente (cf. JOB_PENDING_EXPIRATION_ORIGIN). Une offre en modération n'en
 * fait jamais partie : seul un verdict ou une décision humaine la publie.
 *
 * Les appelants viennent d'écrire la validation du rôle ou de l'e-mail : tout est relu sur le primaire (cf. READ_OWN_WRITES).
 */
export const checkForJobActivations = async (userId: ObjectId, entrepriseId: ObjectId): Promise<IJobsPartnersOfferPrivate[]> => {
  const entreprise = await getDbCollection("entreprises").findOne({ _id: entrepriseId }, READ_OWN_WRITES)
  if (!entreprise) {
    return []
  }
  const awaitingJobs = await getDbCollection("jobs_partners")
    .find(
      {
        managed_by: userId,
        workplace_siret: entreprise.siret,
        $or: [
          { offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE },
          { offer_status: JOB_STATUS_ENGLISH.ANNULEE, $expr: { $eq: [{ $last: "$offer_status_history.granted_by" }, JOB_PENDING_EXPIRATION_ORIGIN] } },
        ],
      },
      READ_OWN_WRITES
    )
    .toArray()
  if (!awaitingJobs.length) return []
  const managedByObjectId = userId
  const [userOpt, roles] = await Promise.all([getDbCollection("userswithaccounts").findOne({ _id: managedByObjectId }, READ_OWN_WRITES), getGrantedRoles(userId.toString())])
  if (!userOpt || !isUserEmailChecked(userOpt) || !entreprise) return []
  const recruiterRole = roles.find((role) => role.authorized_id === entreprise._id.toString())
  if (!recruiterRole) return []
  const activatedOffers: IJobsPartnersOfferPrivate[] = []
  await asyncForEach(awaitingJobs, async (job) => {
    const extendedOffer = await activateAndExtendOffre(job._id)
    const delegations = extendedOffer.delegations ?? []
    await notifyCfaDelegations(extendedOffer, delegations, userOpt)
    activatedOffers.push(extendedOffer)
  })
  return activatedOffers
}

export const OFFER_PUBLICATION_MONTHS = 2

export function addExpirationPeriod(fromDate: Date | dayjs.Dayjs): dayjs.Dayjs {
  return dayjs(fromDate).add(OFFER_PUBLICATION_MONTHS, "months").startOf("day")
}

export const getJobFromRecruiter = (recruiter: IRecruiter, jobId: string): IJob => {
  const job = recruiter.jobs.find((job) => job._id.toString() === jobId)
  if (!job) {
    throw new Error(`could not find job with id=${jobId} in recruiter with id=${recruiter._id}`)
  }
  return job
}

const generateKey = (item) => `${item.libelle}-${item.code_ogr}-${item.coeur_metier}`

const filterRomeDetails = (romeDetails, competencesRome) => {
  const filteredRome: any = {}

  Object.keys(competencesRome).forEach((key) => {
    if (romeDetails[key]) {
      if (key === "savoir_etre_professionnel") {
        const competencesMap = new Map(competencesRome[key].map((item) => [generateKey(item), item]))

        filteredRome[key] = romeDetails[key].filter((item) => competencesMap.has(generateKey(item)))
      } else {
        // For savoir_faire and savoirs
        filteredRome[key] = romeDetails[key]
          .map((category) => {
            const competencesCategory = competencesRome[key].find((c) => c.libelle === category.libelle)
            if (competencesCategory) {
              const competencesMap = new Map(competencesCategory.items.map((item) => [generateKey(item), item]))

              const filteredItems = category.items.filter((item) => competencesMap.has(generateKey(item)))
              return { libelle: category.libelle, items: filteredItems }
            }
          })
          // filter undefined if competencesCategory not found
          .filter((x) => x)
      }
    }
  })

  return filteredRome
}

/** Un formulaire ouvert avant le déploiement de #6195 peut encore envoyer la catégorie, que le référentiel ne sert plus (cf. getRomeDetailsFromDB). */
const withoutSubmittedRomeCertifications = <T extends { competences_rome?: IJob["competences_rome"] }>(job: T): T =>
  job.competences_rome ? { ...job, competences_rome: withoutRomeCertifications(job.competences_rome) } : job

const validateFieldsFromReferentielRome = async (job: IJobCreate | Partial<IJob>) => {
  const { competences_rome, rome_code, rome_appellation_label, rome_label } = job
  const firstRomeCode = rome_code?.at(0)
  const romeDetails = firstRomeCode ? await getRomeDetailsFromDB(firstRomeCode) : null

  if (!romeDetails) {
    throw internal("unexpected: rome details not found")
  }

  if (!rome_appellation_label) {
    throw new Error("rome_appellation_label est vide")
  }
  if (!rome_label) {
    throw new Error("rome_label est vide")
  }
  if (!competences_rome) {
    throw new Error("competences_rome est vide")
  }

  const {
    competences,
    rome: { intitule },
    appellations,
  } = romeDetails

  const formatedIntituleFromRome = removeAccents(intitule.toLowerCase())
  const formatedRomeLabelFromJob = removeAccents(rome_label.toLowerCase())

  if (formatedIntituleFromRome !== formatedRomeLabelFromJob) {
    throw badRequest(`L'intitulé du code ROME ne correspond pas au référentiel : ${formatedIntituleFromRome}, reçu ${formatedRomeLabelFromJob}`)
  }

  const matchingAppellation = appellations.some((appellation) => removeAccents(appellation.libelle.toLowerCase()) === removeAccents(rome_appellation_label.toLowerCase()))

  if (!matchingAppellation) {
    throw badRequest(`L'appellation du code ROME ne correspond pas au référentiel : reçu ${removeAccents(rome_appellation_label.toLowerCase())}`)
  }

  const filteredRome = filterRomeDetails(competences, competences_rome)
  const isValid = equal(filteredRome, competences_rome)

  if (!isValid) {
    throw badRequest("compétences invalides")
  }
}

export const validateUserEmailFromJobId = async (jobId: ObjectId) => {
  const job = await getDbCollection("jobs_partners").findOne({ _id: jobId })
  const { managed_by } = job ?? {}
  if (managed_by) {
    await validateUserWithAccountEmail(managed_by)
  }
}

type UpdateCfaManagedBody = z.output<(typeof zRoutes.post)["/formulaire/:establishment_id/informations"]["body"]>
export const updateCfaManagedRecruiter = async (establishment_id: string, payload: UpdateCfaManagedBody) => {
  // Le compte CFA gestionnaire est celui encodé dans establishment_id, pas nécessairement l'appelant
  // (un admin peut modifier ces informations pour le compte du CFA).
  const { userId: cfaUserId, siret } = establishmentIdToUserIdAndSiret(establishment_id)
  const cfaUser = await getDbCollection("userswithaccounts").findOne({ _id: cfaUserId })
  if (!cfaUser) {
    throw internal(`inattendu: aucun utilisateur CFA trouvé pour establishment_id=${establishment_id}`)
  }
  const mainRole = await getMainRoleManagement(cfaUserId)
  if (mainRole?.authorized_type !== AccessEntityType.CFA) {
    throw new Error(`inattendu: mainRole doit être de type CFA pour le user id=${cfaUserId}`)
  }
  const cfaId = new ObjectId(mainRole.authorized_id)
  const entreprise = await getDbCollection("entreprises").findOne({ siret })
  if (!entreprise) {
    throw new Error(`inattendu: entreprise non trouvée pour l'establishment_id=${establishment_id}`)
  }
  const current = await getDbCollection("entreprise_managed_by_cfa").findOne({ entreprise_id: entreprise._id, cfa_id: cfaId })
  if (!current) {
    throw new Error(`inattendu: entreprise non gérée par le CFA pour l'establishment_id=${establishment_id}`)
  }
  // Le body est partiel : le contrôle porte sur le contact tel qu'il sera enregistré, pour qu'un envoi champ par champ ne le contourne pas.
  validateCfaManagedContact(cfaUser, {
    last_name: payload.last_name ?? current.last_name,
    first_name: payload.first_name ?? current.first_name,
    phone: payload.phone ?? current.phone,
    email: payload.email ?? current.email,
  })
  await getDbCollection("entreprise_managed_by_cfa").updateOne(
    { entreprise_id: entreprise._id, cfa_id: cfaId },
    {
      $set: {
        ...payload,
        updatedAt: new Date(),
      },
    }
  )
}

function getDiplomaLevel(label: string | null | undefined): IComputedJobsPartners["offer_target_diploma"] {
  if (!label) {
    return null
  }

  switch (label) {
    case NIVEAUX_POUR_LBA["3 (CAP...)"]:
      return { european: "3", label }
    case NIVEAUX_POUR_LBA["4 (BAC...)"]:
      return { european: "4", label }
    case NIVEAUX_POUR_LBA["5 (BTS, DEUST...)"]:
      return { european: "5", label }
    case NIVEAUX_POUR_LBA["6 (Licence, BUT...)"]:
      return { european: "6", label }
    case NIVEAUX_POUR_LBA["7 (Master, titre ingénieur...)"]:
      return { european: "7", label }
    default:
      return null
  }
}

function getOfferStatus(job_status: JOB_STATUS, recruiter_status: RECRUITER_STATUS): JOB_STATUS_ENGLISH {
  if (recruiter_status !== RECRUITER_STATUS.ACTIF) {
    return JOB_STATUS_ENGLISH.ANNULEE
  }
  switch (job_status) {
    case JOB_STATUS.ACTIVE:
      return JOB_STATUS_ENGLISH.ACTIVE
    case JOB_STATUS.POURVUE:
      return JOB_STATUS_ENGLISH.POURVUE
    case JOB_STATUS.ANNULEE:
      return JOB_STATUS_ENGLISH.ANNULEE
    case JOB_STATUS.EN_ATTENTE:
      return JOB_STATUS_ENGLISH.EN_ATTENTE
    case JOB_STATUS.EN_MODERATION:
      return JOB_STATUS_ENGLISH.EN_MODERATION
    default:
      assertUnreachable(`Unexpected job status ${job_status} in getOfferStatus` as never)
  }
}

type RomeContentFields = Pick<IJobsPartnersOfferPrivate, "offer_desired_skills" | "offer_to_be_acquired_skills" | "offer_to_be_acquired_knowledge" | "offer_access_conditions">

/**
 * Champs d'une offre LBA repris de la fiche ROME. Une offre à description rédigée les laisse vides :
 * le recruteur n'a ni vu ni choisi ce contenu, que l'API diffuserait sinon avec son offre (#5590).
 */
const getRomeContentFields = ({
  competences_rome,
  romeDetails,
  isCustomDescription,
}: {
  competences_rome: IJob["competences_rome"] | undefined
  romeDetails: Pick<IReferentielRome, "competences" | "acces_metier"> | null | undefined
  isCustomDescription: boolean
}): RomeContentFields & Pick<IJobsPartnersOfferPrivate, "offer_description_mode"> => {
  if (isCustomDescription) {
    return {
      offer_description_mode: OFFER_DESCRIPTION_MODE.CUSTOM,
      offer_desired_skills: [],
      offer_to_be_acquired_skills: [],
      offer_to_be_acquired_knowledge: [],
      offer_access_conditions: [],
    }
  }
  return {
    offer_description_mode: OFFER_DESCRIPTION_MODE.STRUCTURED,
    offer_desired_skills:
      competences_rome?.savoir_etre_professionnel?.map((savoirEtre) => savoirEtre.libelle) ??
      romeDetails?.competences?.savoir_etre_professionnel?.map((savoirEtre) => savoirEtre.libelle) ??
      [],
    offer_to_be_acquired_skills: getSkillsFromRome(competences_rome?.savoir_faire, romeDetails?.competences?.savoir_faire),
    offer_to_be_acquired_knowledge: getSkillsFromRome(competences_rome?.savoirs, romeDetails?.competences?.savoirs),
    offer_access_conditions: romeDetails?.acces_metier ? [romeDetails.acces_metier] : [],
  }
}

const isCustomDescriptionOffer = (
  jobPartner: Pick<IJobsPartnersOfferPrivate, "offer_description" | "offer_description_mode"> & { rome_detail?: IReferentielRome | null }
): boolean =>
  jobPartner.offer_description_mode
    ? jobPartner.offer_description_mode === OFFER_DESCRIPTION_MODE.CUSTOM
    : isRecruiterWrittenDescription(jobPartner.offer_description, jobPartner.rome_detail?.definition)

function getSkillsFromRome(skills, romeDetailsSkills): string[] {
  const usedSkills = skills ?? romeDetailsSkills

  if (!usedSkills) return []
  return usedSkills.flatMap((skill) => skill.items.map((subSkill) => `${skill.libelle}\t${subSkill.libelle}`))
}

function getStringBefore(text: string, separator: string): readonly [string, string] | null {
  const index = text.indexOf(separator)
  if (index === -1) {
    return null
  }
  return [text.substring(0, index), text.substring(index + separator.length)] as const
}

export function getCompetencesRomeFromPartnerJob(jobPartner: IJobsPartnersOfferPrivate & { rome_detail?: IReferentielRome | null }): IJob["competences_rome"] {
  const competences = jobPartner.rome_detail?.competences && withoutRomeCertifications(jobPartner.rome_detail.competences)
  if (!competences) {
    return null
  }

  const desiredSkills = new Set(jobPartner.offer_desired_skills)

  const selectedSavoirFaireByCategory = new Map<string, Set<string>>()
  for (const value of jobPartner.offer_to_be_acquired_skills) {
    const splitResult = getStringBefore(value, "\t")
    if (!splitResult) {
      continue
    }
    const [categoryLabel, itemLabel] = splitResult
    const itemsByCategory = selectedSavoirFaireByCategory.get(categoryLabel) ?? new Set<string>()
    itemsByCategory.add(itemLabel)
    selectedSavoirFaireByCategory.set(categoryLabel, itemsByCategory)
  }

  const selectedSavoirsByCategory = new Map<string, Set<string>>()
  for (const value of jobPartner.offer_to_be_acquired_knowledge ?? []) {
    const splitResult = getStringBefore(value, "\t")
    if (!splitResult) {
      continue
    }
    const [categoryLabel, itemLabel] = splitResult
    const itemsByCategory = selectedSavoirsByCategory.get(categoryLabel) ?? new Set<string>()
    itemsByCategory.add(itemLabel)
    selectedSavoirsByCategory.set(categoryLabel, itemsByCategory)
  }

  const savoirEtreProfessionnel = (competences.savoir_etre_professionnel ?? []).filter((item) => desiredSkills.has(item.libelle))

  const savoirFaire = (competences.savoir_faire ?? [])
    .map((category) => {
      const selectedItems = selectedSavoirFaireByCategory.get(category.libelle)
      if (!selectedItems) {
        return null
      }

      const items = category.items.filter((item) => selectedItems.has(item.libelle))
      if (!items.length) {
        return null
      }

      return { ...category, items }
    })
    .filter((value): value is NonNullable<IReferentielRome["competences"]["savoir_faire"]>[number] => Boolean(value))

  const savoirs = (competences.savoirs ?? [])
    .map((category) => {
      const selectedItems = selectedSavoirsByCategory.get(category.libelle)
      if (!selectedItems) {
        return null
      }

      const items = category.items.filter((item) => selectedItems.has(item.libelle))
      if (!items.length) {
        return null
      }

      return { ...category, items }
    })
    .filter((value): value is NonNullable<IReferentielRome["competences"]["savoirs"]>[number] => Boolean(value))

  return {
    savoir_etre_professionnel: savoirEtreProfessionnel,
    savoir_faire: savoirFaire,
    savoirs,
  }
}

async function jobCreateToJobsPartner({
  job,
  cfa,
  entreprise,
  user,
  origin,
  status,
}: {
  job: IJobCreate
  cfa?: ICFA
  entreprise: IEntreprise
  user: IUserWithAccount
  origin?: string
  status: JOB_STATUS_ENGLISH
}) {
  const now = new Date()
  const { siret, geo_coordinates, address_detail } = entreprise

  const addressV3 = address_detail && "libelle_commune" in address_detail ? address_detail : null

  const [romeDetails, disabledEngagement, entrepriseDataRaw] = await Promise.all([
    getRomeDetailsFromDB(job.rome_code[0]),
    getEntrepriseEngagementFranceTravail(siret),
    getEntrepriseDataFromSiret({ siret, type: CFA }),
  ])
  const entrepriseDataOpt = "error" in entrepriseDataRaw ? null : entrepriseDataRaw

  const { definition } = romeDetails ?? {}
  const isCustomDescription = Boolean(job.job_description)

  // offer_title_custom = saisie libre recruteur (le schéma Zod n'interdit pas les tags HTML) →
  // texte brut avant stockage ; si le nettoyage vide le titre, fallback comme s'il était absent.
  const offer_title = sanitizeToPlainText(job.offer_title_custom) || job.rome_appellation_label || job.rome_label || "Offre"
  const newId = new ObjectId()
  const lbaUrl = buildLbaUrl(LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA, newId, siret, offer_title)
  const contractStartDate = resolveContractStartFromJob(job, now)
  const isAsapStart = job.job_start_type === JOB_START_TYPE.DES_QUE_POSSIBLE

  const jobPartner: IJobsPartnersOfferPrivate = {
    _id: newId,
    updated_at: now,
    created_at: now,
    partner_label: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA,
    partner_job_id: newId.toString(),
    is_delegated: Boolean(cfa),
    job_status_comment: null,
    job_delegation_count: job?.delegations?.length ?? 0,
    apply_url: lbaUrl,
    delegations: job?.delegations,

    contract_start: contractStartDate,
    contract_start_type: job.job_start_type,
    contract_start_is_flexible: !isAsapStart && Boolean(job.job_start_date_flexible),
    contract_duration: job.job_duration ?? null,
    contract_type: job.job_type ?? [TRAINING_CONTRACT_TYPE.APPRENTISSAGE, TRAINING_CONTRACT_TYPE.PROFESSIONNALISATION],

    contract_is_disabled_elligible: disabledEngagement,

    contract_rythm: job.job_rythm ?? null,

    workplace_legal_name: entreprise.raison_sociale || entreprise.enseigne || UNKNOWN_COMPANY,
    workplace_brand: entreprise.enseigne ?? null,
    workplace_siret: siret,
    workplace_geopoint: geo_coordinates
      ? { type: "Point", coordinates: geo_coordinates.split(",").reverse().map(parseFloat) as [number, number] }
      : ({ type: "Point", coordinates: [0, 0] } as const),
    workplace_address_label: entreprise.address ?? "",
    workplace_address_zipcode: entreprise.address_detail?.code_postal ?? null,
    workplace_address_city: addressV3?.libelle_commune ?? null,

    apply_phone: getOfferApplyPhone(user),
    apply_email: user.email,

    workplace_opco: entreprise.opco ?? null,
    workplace_idcc: entreprise.idcc ?? null,
    // issue #5344 : cf. organization.service.ts, ces offres ne passent pas par computed
    workplace_naf_code: normalizeNafCode(entreprise.naf_code),
    workplace_naf_label: normalizeNafLabel(entreprise.naf_label),
    workplace_size: entrepriseDataOpt?.establishment_size ?? null,
    offer_origin: origin ?? null,
    offer_target_diploma: getDiplomaLevel(job.job_level_label) ?? null,
    ...getRomeContentFields({ competences_rome: job.competences_rome, romeDetails, isCustomDescription }),
    offer_title,
    offer_rome_codes: job.rome_code ?? null,
    // job.job_description est déjà modéré (correction IA + masquage PII + sanitization HTML) par createJob.
    offer_description: job.job_description || definition || "",
    offer_creation: now,
    offer_expiration: addExpirationPeriod(now).toDate(),
    offer_status: status,
    offer_opening_count: job.job_count ?? 1,
    offer_multicast: true,

    contract_remote: null,
    offer_status_history: [],
    workplace_address_street_label: null,
    // job.job_employer_description est déjà modéré (correction IA + masquage PII + sanitization HTML) par createJob.
    workplace_description: job.job_employer_description || null,
    workplace_name: null,
    workplace_website: null,

    lba_url: lbaUrl,

    cfa_siret: cfa?.siret ?? null,
    cfa_legal_name: cfa?.raison_sociale ?? null,
    cfa_apply_phone: cfa ? getOfferApplyPhone(user) : null,
    cfa_apply_email: cfa ? user.email : null,
    cfa_address_label: cfa?.address ?? null,

    stats_detail_view: 0,
    stats_postuler: 0,
    stats_search_view: 0,

    managed_by: user._id,
    job_last_prolongation_date: null,
    job_prolongation_count: 0,
    offer_rome_appellation: job.rome_appellation_label,
    duplicates: [],
    apply_recipient_id: newId.toString(),
    to_applicant_questions: job.to_applicant_questions,
    ft_support: job.ft_support ?? false,
  }
  return jobPartner
}

const isNiveauPourLbaLabel = (value: string | null | undefined): value is (typeof NIVEAUX_POUR_LBA)[keyof typeof NIVEAUX_POUR_LBA] => {
  return Boolean(value && Object.values(NIVEAUX_POUR_LBA).includes(value as (typeof NIVEAUX_POUR_LBA)[keyof typeof NIVEAUX_POUR_LBA]))
}

const roleToRecruiterStatus = (role: IRoleManagement): RECRUITER_STATUS => {
  const lastStatus = getLastStatusEvent(role.status)?.status
  if (!lastStatus) {
    throw new Error(`inattendu: status vide pour role id=${role._id}`)
  }
  const mapping: Record<AccessStatus, RECRUITER_STATUS> = {
    [AccessStatus.AWAITING_VALIDATION]: RECRUITER_STATUS.EN_ATTENTE_VALIDATION,
    [AccessStatus.GRANTED]: RECRUITER_STATUS.ACTIF,
    [AccessStatus.DENIED]: RECRUITER_STATUS.ARCHIVE,
  }
  return mapping[lastStatus]
}

const jobPartnerStatusToIJobStatus: Record<JOB_STATUS_ENGLISH, JOB_STATUS> = {
  [JOB_STATUS_ENGLISH.ACTIVE]: JOB_STATUS.ACTIVE,
  [JOB_STATUS_ENGLISH.POURVUE]: JOB_STATUS.POURVUE,
  [JOB_STATUS_ENGLISH.ANNULEE]: JOB_STATUS.ANNULEE,
  [JOB_STATUS_ENGLISH.EN_ATTENTE]: JOB_STATUS.EN_ATTENTE,
  [JOB_STATUS_ENGLISH.EN_MODERATION]: JOB_STATUS.EN_MODERATION,
}

export function jobPartnersToRecruiter(
  jobPartners: (IJobsPartnersOfferPrivate & { rome_detail?: IReferentielRome | null; application_count?: number; pending_application_count?: number })[],
  role: IRoleManagement,
  user: IUserWithAccount,
  entreprise: IEntreprise,
  cfa?: ICFA
): IRecruiterWithRomeDetailAndApplicationCount {
  const recruiterJobs: IRecruiterWithRomeDetailAndApplicationCount["jobs"] = jobPartners.map((jobPartner) => {
    const jobLevelLabel = jobPartner.offer_target_diploma?.label
    const resolvedJobLevelLabel: IJob["job_level_label"] = isNiveauPourLbaLabel(jobLevelLabel) ? jobLevelLabel : null
    const resolvedJobRythm: IJob["job_rythm"] = jobPartner.contract_rythm
    const customTitle = jobPartner.offer_rome_appellation && jobPartner.offer_title !== jobPartner.offer_rome_appellation ? jobPartner.offer_title : null
    const isCustomDescription = isCustomDescriptionOffer(jobPartner)

    const ijob: IRecruiterWithRomeDetailAndApplicationCount["jobs"][number] = {
      _id: jobPartner._id,
      rome_label: jobPartner.rome_detail?.rome.intitule ?? null,
      rome_appellation_label: jobPartner.offer_rome_appellation ?? null,
      job_level_label: resolvedJobLevelLabel,
      job_start_type: jobPartner.contract_start_type ?? JOB_START_TYPE.PRECISE_DATE,
      job_start_date_flexible: Boolean(jobPartner.contract_start_is_flexible),
      job_start_date: jobPartner.contract_start ?? jobPartner.offer_creation ?? jobPartner.created_at,
      // offer_description contient la définition ROME quand l'offre a été déposée sans description
      // rédigée : la rendre telle quelle ferait rouvrir le formulaire en mode "Personnaliser", avec
      // la fiche métier présentée comme une saisie du recruteur.
      job_description: isCustomDescription ? jobPartner.offer_description : null,
      job_employer_description: jobPartner.workplace_description,
      rome_code: jobPartner.offer_rome_codes ?? [],
      rome_detail: jobPartner.rome_detail && { ...jobPartner.rome_detail, competences: withoutRomeCertifications(jobPartner.rome_detail.competences) },
      job_creation_date: jobPartner.offer_creation ?? jobPartner.created_at,
      job_expiration_date: jobPartner.offer_expiration,
      job_update_date: jobPartner.updated_at,
      job_last_prolongation_date: jobPartner.job_last_prolongation_date ?? null,
      job_prolongation_count: jobPartner.job_prolongation_count ?? null,
      relance_mail_expiration_J7: jobPartner.relance_mail_expiration_J7,
      relance_mail_expiration_J1: jobPartner.relance_mail_expiration_J1,
      job_status: jobPartnerStatusToIJobStatus[jobPartner.offer_status],
      job_status_comment: jobPartner.job_status_comment,
      job_type: jobPartner.contract_type,
      job_delegation_count: jobPartner.job_delegation_count,
      delegations: jobPartner.delegations,
      is_disabled_elligible: jobPartner.contract_is_disabled_elligible,
      job_count: jobPartner.offer_opening_count,
      job_duration: jobPartner.contract_duration,
      job_rythm: resolvedJobRythm,
      custom_address: null,
      custom_geo_coordinates: null,
      custom_job_title: null,
      stats_detail_view: jobPartner.stats_detail_view,
      stats_search_view: jobPartner.stats_search_view,
      // champs ROME vides : sans compétences reçues, le formulaire repart de toute la fiche si le
      // recruteur repasse en fiche métier (cf. finalSelectedCompetences)
      competences_rome: isCustomDescription ? null : getCompetencesRomeFromPartnerJob(jobPartner),
      mer_sent: jobPartner.mer_sent,
      offer_title_custom: customTitle,
      candidatures: jobPartner.application_count ?? 0,
      candidatures_en_attente: jobPartner.pending_application_count ?? 0,
      job_closure: getOfferClosure(jobPartner),
      to_applicant_questions: jobPartner.to_applicant_questions,
      ft_support: jobPartner.ft_support ?? false,
    }
    return ijob
  })

  const recruiter: IRecruiterWithRomeDetailAndApplicationCount = {
    _id: role._id,
    establishment_id: buildEstablishmentId(role.user_id, entreprise.siret),
    establishment_raison_sociale: entreprise.raison_sociale,
    establishment_enseigne: entreprise.enseigne,
    establishment_siret: entreprise.siret,
    address: entreprise.address,
    address_detail: null,
    geo_coordinates: entreprise.geo_coordinates,
    is_delegated: Boolean(cfa),
    cfa_delegated_siret: cfa?.siret,

    last_name: user.last_name,
    first_name: user.first_name,
    phone: user.phone,
    email: user.email,
    jobs: recruiterJobs,
    origin: user.origin,
    opco: entreprise.opco,
    idcc: entreprise.idcc,
    status: roleToRecruiterStatus(role),
    naf_code: entreprise.naf_code,
    naf_label: entreprise.naf_label,
    establishment_size: jobPartners.at(0)?.workplace_size,
    establishment_creation_date: null,
    managed_by: user._id.toString(),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
  }

  return recruiter
}
