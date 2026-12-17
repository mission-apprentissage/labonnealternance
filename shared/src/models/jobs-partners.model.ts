import type { Jsonify } from "type-fest"
import { z } from "zod"

import { LBA_ITEM_TYPE } from "../constants/lbaitem.js"
import { NIVEAU_DIPLOME_LABEL, TRAINING_CONTRACT_TYPE, TRAINING_REMOTE_TYPE } from "../constants/recruteur.js"
import { extensions } from "../helpers/zod-helpers/zod-primitives.js"
import type { IDiplomaParam } from "../routes/params.js"

import { ZPointGeometry } from "./address.model.js"
import type { IModelDescriptor } from "./common.js"
import { zObjectId } from "./common.js"
import { JOB_START_TYPE, JOB_STATUS_ENGLISH, JOB_STATUS_ENGLISH_PUBLIC, OFFER_DESCRIPTION_MODE, ZDelegation, ZToApplicantQuestions } from "./job.model.js"
import { ZComputedJobPartnersDuplicateRef } from "./job-partners-duplicate-ref.js"
import { MODERATION_REVIEW_STATUS, MODERATION_VERDICTS, OFFER_MODERATION_STATUS } from "./jobs-partners-moderation.model.js"
import { zOpcoLabel } from "./opco.model.js"

const collectionName = "jobs_partners" as const

// Les partenaires dans JOBPARTNERS_LABEL sont traités par flux
// sauf ceux dans jobPartnersExcludedFromFlux
// Les partenaires inconnus sont traités par Api

export enum JOBPARTNERS_LABEL {
  OFFRES_EMPLOI_LBA = LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA,
  RECRUTEURS_LBA = LBA_ITEM_TYPE.RECRUTEURS_LBA,
  HELLOWORK = "Hellowork",
  HELLOWORK_BUDDI = "ATS_Hellowork",
  FRANCE_TRAVAIL = "France Travail",
  FRANCE_TRAVAIL_CEGID = "FranceTravail CEGID",
  RH_ALTERNANCE = "RH Alternance",
  PASS = "PASS",
  MONSTER = "Monster",
  METEOJOB = "Meteojob",
  KELIO = "Kelio",
  LAPOSTE = "La Poste",
  LEBONCOIN = "Le bon coin emploi",
  ATLAS = "annonces Atlas",
  NOS_TALENTS_NOS_EMPLOIS = "Nos Talents Nos Emplois",
  VITE_UN_EMPLOI = "Vite un emploi",
  TOULOUSE_METROPOLE = "Toulouse metropole",
  JOOBLE = "Jooble",
  DECATHLON = "Décathlon",
  ENGAGEMENT_JEUNES = "Engagement Jeunes",
  JOBTEASER = "Jobteaser",
  APEC = "APEC",
  EDF = "EDF",
  EMPLOI_INCLUSION = "Les emplois de l'inclusion",
  ENEDIS = "Enedis",
  JOB_ETUDIANT = "L'Etudiant",
  LINKEDIN = "LinkedIn",
  // Attention : les partner labels par API ne doivent PAS être ajoutés : par définition, nous ne connaissons pas leurs valeurs.
  // De nouvelles valeurs peuvent être ajoutées par les clients Api
}

export const jobPartnersExcludedFromFlux = [JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, JOBPARTNERS_LABEL.RECRUTEURS_LBA]

export const ZJobsPartnersRecruiterApi = z.object({
  _id: zObjectId,
  workplace_siret: extensions.siret.nullable().describe("Siret de l'entreprise"),
  workplace_brand: z.string().nullable().describe("Nom d'enseigne de l'établissement"),
  workplace_legal_name: z.string().nullable().describe("Nom légal de l'entreprise"),
  workplace_website: z.string().nullable().describe("Site web de l'entreprise"),
  workplace_name: z.string().nullable().describe("Nom customisé de l'entreprise"),
  workplace_description: z.string().nullable().describe("description de l'entreprise"),
  workplace_size: z.string().nullable().describe("Taille de l'entreprise"),
  workplace_address_label: z.string().describe("Adresse de l'offre, provenant du SIRET ou du partenaire"),
  workplace_geopoint: ZPointGeometry.describe("Geolocalisation de l'offre"),
  workplace_idcc: z.number().nullable().describe("Identifiant convention collective"),
  workplace_opco: zOpcoLabel.nullable().describe("Nom de l'OPCO"),
  workplace_naf_code: z.string().nullable().describe("code NAF"),
  workplace_naf_label: z.string().nullable().describe("Libelle NAF"),

  apply_url: z.url().describe("URL pour candidater"),
  apply_phone: z.string().nullable().describe("Téléphone de contact"),
  apply_recipient_id: z
    .string()
    .nullish()
    .describe(
      "Identifiant permettant de candidater via l'API ou le widget /postuler, généré à la volée pour les opportunités dont on dispose de l'adresse email. Si null il n'est pas possible d'utiliser le widget /postuler ou d'utiliser la route api pour postuler"
    ),
  is_delegated: z.boolean().default(false).optional().describe("Indique si l'offre est déléguée à un mandataire"),

  cfa_legal_name: z.string().nullish().describe("Raison sociale du CFA si offre déléguée"),
  cfa_siret: extensions.siret.nullish().describe("Siret du CFA si offre déléguée"),
  cfa_address_label: z.string().nullish().describe("Adresse du CFA si offre déléguée"),
  cfa_apply_phone: z.string().nullish().describe("Téléphone de contact du CFA"),
})

export const NIVEAUX_DIPLOMES_EUROPEENS = [
  { value: "3", label: NIVEAU_DIPLOME_LABEL["3"] },
  { value: "4", label: NIVEAU_DIPLOME_LABEL["4"] },
  { value: "5", label: NIVEAU_DIPLOME_LABEL["5"] },
  { value: "6", label: NIVEAU_DIPLOME_LABEL["6"] },
  { value: "7", label: NIVEAU_DIPLOME_LABEL["7"] },
] as const

export const NIVEAUX_DIPLOMES_EUROPEENS_ENUM = Object.fromEntries(NIVEAUX_DIPLOMES_EUROPEENS.map((x) => [x.value, x.value]))

export const zDiplomaEuropeanLevel = extensions.buildEnum(NIVEAUX_DIPLOMES_EUROPEENS_ENUM)

export type INiveauDiplomeEuropeen = z.output<typeof zDiplomaEuropeanLevel>

export const INiveauDiplomeEuropeen = {
  fromParam(niveauParam: IDiplomaParam): INiveauDiplomeEuropeen | undefined {
    return NIVEAUX_DIPLOMES_EUROPEENS.find((x) => x.value === niveauParam?.substring(0, 1))?.value
  },
}

export const ZJobsPartnersOfferHistoryEvent = z.object({
  status: extensions.buildEnum(JOB_STATUS_ENGLISH).describe("Statut de l'accès"),
  reason: z.string().describe("Raison du changement de statut"),
  date: z.date().describe("Date de l'évènement"),
  granted_by: z.string().describe("Utilisateur à l'origine du changement"),
})
export type IJobsPartnersOfferHistoryEvent = z.output<typeof ZJobsPartnersOfferHistoryEvent>

export const OFFER_EXPIRATION_REMINDER_TYPE = {
  J7: "J7",
  J1: "J1",
} as const
export type OFFER_EXPIRATION_REMINDER_TYPE = (typeof OFFER_EXPIRATION_REMINDER_TYPE)[keyof typeof OFFER_EXPIRATION_REMINDER_TYPE]

/**
 * Envoi d'un email avant expiration. `offer_expiration` identifie le cycle de publication auquel l'email se rapporte :
 * l'issue du cycle se lit dans offer_prolongation_history (prolongée) ou offer_status_history (désactivée, expirée) (#5861).
 */
export const ZOfferExpirationReminder = z.object({
  type: extensions.buildEnum(OFFER_EXPIRATION_REMINDER_TYPE).describe("Email envoyé : J-7 ou J-1 avant l'expiration"),
  sent_at: z.date().describe("Date d'envoi de l'email"),
  offer_expiration: z.date().describe("Date d'expiration de l'offre au moment de l'envoi"),
})
export type IOfferExpirationReminder = z.output<typeof ZOfferExpirationReminder>

export const ZOfferProlongationEvent = z.object({
  date: z.date().describe("Date de la prolongation"),
  previous_expiration: z.date().nullable().describe("Date d'expiration de l'offre avant la prolongation"),
  new_expiration: z.date().describe("Date d'expiration de l'offre après la prolongation"),
})
export type IOfferProlongationEvent = z.output<typeof ZOfferProlongationEvent>

export const ZJobsPartnersOfferApi = ZJobsPartnersRecruiterApi.omit({
  _id: true,
}).extend({
  _id: z.union([zObjectId, z.string()]).nullable().describe("Identifiant de l'offre"),

  partner_label: z.string().describe("Référence du partenaire"),
  partner_job_id: z.string().describe("Identifiant d'origine de l'offre provenant du partenaire"),

  contract_start: z.date().nullable().describe("Date de début de contrat"),
  contract_start_type: extensions.buildEnum(JOB_START_TYPE).nullish().describe("Mode de démarrage du contrat"),
  contract_start_is_flexible: z.boolean().nullish().describe("Indique si la date de démarrage est flexible"),
  contract_duration: z.number().int().min(0).nullable().describe("Durée du contrat en mois"),
  contract_type: z.array(extensions.buildEnum(TRAINING_CONTRACT_TYPE)).describe("type de contrat, formaté à l'insertion"),
  contract_remote: extensions.buildEnum(TRAINING_REMOTE_TYPE).nullable().describe("Format de travail de l'offre"),
  contract_rythm: z.string().nullish().describe("Rythme de l'alternance, formaté à l'insertion, exemple : 2 semaines entreprise / 1 semaine école"),
  contract_is_disabled_elligible: z.boolean().default(false).describe("Indique si l'offre est éligible aux personnes en situation de handicap"),

  offer_title: z.string().min(3).describe("Titre de l'offre"),
  offer_rome_codes: z.array(extensions.romeCode()).describe("Code rome de l'offre"),
  offer_description: z.string().describe("description de l'offre, soit définit par le partenaire, soit celle du ROME si pas suffisament grande"),
  offer_target_diploma: z
    .object({
      european: zDiplomaEuropeanLevel.describe("Niveau de diplome visé en fin d'étude, transformé pour chaque partenaire"),
      label: z.string().describe("Libellé du niveau de diplome"),
    })
    .nullable(),
  offer_desired_skills: z.array(z.string()).describe("Compétence attendues par le candidat pour l'offre"),
  offer_to_be_acquired_skills: z.array(z.string()).describe("Compétence acquises durant l'alternance"),
  offer_to_be_acquired_knowledge: z.array(z.string()).nullish().describe("Connaissances acquises durant l'alternance"),
  offer_access_conditions: z.array(z.string()).describe("Conditions d'accès à l'offre"),
  offer_creation: z.date().nullable().describe("Date de creation de l'offre"),
  offer_expiration: z.date().nullable().describe("Date d'expiration de l'offre. Si pas présente, mettre à creation_date + 60j"),
  offer_opening_count: z.number().describe("Nombre de poste disponible"),
  offer_status: extensions.buildEnum(JOB_STATUS_ENGLISH_PUBLIC).describe("Status de l'offre (surtout utilisé pour les offres ajouté par API)"),
  offer_status_history: z.array(ZJobsPartnersOfferHistoryEvent).default([]).describe("Historique de l'offre"),
  to_applicant_questions: ZToApplicantQuestions,

  stats_detail_view: z.number().default(0).describe("Nombre de vues de la page de détail"),
  stats_search_view: z.number().default(0).describe("Nombre de vues sur une page de recherche"),
  stats_postuler: z.number().default(0).describe("Nombre de clicks sur le bouton postuler"),
})

const ZJobsPartnersRecruiterPrivateFields = z.object({
  apply_email: z.email().nullable().describe("Email de contact").default(null),
  offer_multicast: z.boolean().default(true).describe("Si l'offre peut être diffusé sur l'ensemble des plateformes partenaires"),
  offer_origin: z.string().nullable().describe("Origine de l'offre provenant d'un aggregateur").default(null),

  workplace_address_street_label: z.string().nullable().describe("Numéro et voie, provenant du SIRET ou du partenaire"),
  workplace_address_city: z.string().nullable().describe("Nom de ville, provenant du SIRET ou du partenaire"),
  workplace_address_zipcode: extensions.zipCode().nullable().describe("Code postal, provenant du SIRET ou du partenaire"),

  cfa_siret: extensions.siret.nullish().describe("Siret du CFA si offre déléguée"),
  cfa_legal_name: z.string().nullish().describe("Raison sociale du CFA si offre déléguée"),
  cfa_apply_phone: z.string().nullish().describe("Numéro de téléphone du CFA si offre déléguée"),
  cfa_apply_email: z.email().nullish().describe("Email de contact du CFA si offre déléguée"),
  cfa_address_label: z.string().nullish().describe("Adresse du CFA si offre déléguée"),
  ft_support: z.boolean().nullish().describe("Indique si le créateur de l'offre a demandé un accompagnement par France Travail"),
  job_status_comment: z.string().nullish().describe("Raison de la suppression de l'offre"),
  job_status_comment_precision: z.string().nullish().describe('Précision libre quand job_status_comment = "Autre"'),
  job_recruitment_channel: z
    .string()
    .nullish()
    .describe("Canal de mise en relation quand l'offre a été pourvue sans l'aide de LBA (ex: via un site internet, école/CFA, ...), ou texte libre si \"Autre\""),
  job_delegation_count: z.number().nullish().describe("Nombre de délégations"),
  delegations: z.array(ZDelegation).nullish().describe("Liste des délégations"),

  created_at: z.date().describe("Date de creation de l'offre"),
  updated_at: z.date().describe("Date de mise à jour de l'offre"),

  managed_by: zObjectId.nullish().describe("Id du userwithaccount si l'offre est une offre géré par LBA"),
  relance_mail_expiration_J7: z.date().nullish().describe("Date de l'envoi du mail de relance avant expiration à J-7"),
  relance_mail_expiration_J1: z.date().nullish().describe("Date de l'envoi du mail de relance avant expiration à J-1"),
  offer_expiration_reminders: z
    .array(ZOfferExpirationReminder)
    .nullish()
    .describe("Historique des emails envoyés avant expiration. Contrairement à relance_mail_expiration_J7 / J1, jamais remis à zéro par une prolongation"),
  relance_mail_seuil_candidatures: z
    .date()
    .nullish()
    .describe("Date de l'envoi du mail invitant à clôturer l'offre quand elle atteint 60 candidatures, avant sa clôture automatique à 80"),
  relance_mail_cloture_automatique: z
    .date()
    .nullish()
    .describe("Date de l'envoi du mail demandant l'issue du recrutement, le lendemain d'une clôture automatique (expiration ou seuil de candidatures)"),
  relance_mail_nurturing: z.date().nullish().describe("Date de l'envoi du mail de nurturing à l'anniversaire du dépôt de l'offre"),
  job_last_prolongation_date: z.date().nullish().describe("Date de dernière prolongation de l'offre"),
  job_prolongation_count: z.number().int().nullish().describe("Nombre de fois où l'offre a été prolongée"),
  offer_prolongation_history: z.array(ZOfferProlongationEvent).nullish().describe("Historique des prolongations de l'offre"),
  offer_rome_appellation: z.string().nullish().describe("Pour les offres LBA uniquement, libellé de l'appellation ROME"),
  mer_sent: z.date().nullish().describe("Pour les offres LBA uniquement, date de l'envoi du mail de promotion de la mise en relation, si il a été envoyé."),
  offer_description_mode: extensions
    .buildEnum(OFFER_DESCRIPTION_MODE)
    .nullish()
    .describe("Pour les offres LBA uniquement : description rédigée par le recruteur (custom), les champs issus du ROME restent alors vides, ou fiche métier (structured)"),
})

export const ZJobsPartnersRecruiterPrivate = ZJobsPartnersRecruiterApi.extend(ZJobsPartnersRecruiterPrivateFields.shape)

export const ZJobsPartnersOfferPrivate = ZJobsPartnersOfferApi.omit({
  _id: true,
  apply_url: true,
})
  .extend(ZJobsPartnersRecruiterPrivateFields.shape)
  .extend({
    _id: zObjectId,
    apply_url: ZJobsPartnersOfferApi.shape.apply_url.nullable().default(null),
    offer_status: extensions.buildEnum(JOB_STATUS_ENGLISH).describe("Statut de l'offre"),
    // Dernière classification de l'offre (détail dans jobs_partners_moderations, #5497), absente de l'API et des exports.
    offer_moderation_verdict: z.enum(MODERATION_VERDICTS).nullish().describe("Pour les offres LBA uniquement, verdict de la dernière classification"),
    offer_moderation_status: extensions.buildEnum(OFFER_MODERATION_STATUS).nullish().describe("Pour les offres LBA uniquement, issue de la dernière classification"),
    offer_moderation_review: extensions
      .buildEnum(MODERATION_REVIEW_STATUS)
      .nullish()
      .describe("Pour les offres LBA uniquement, décision humaine sur la dernière classification : null tant qu'elle est à traiter"),
    rank: z.number().nullish().describe("Valeur indiquant la qualité de l'offre. Plus la valeur est élevée, plus la qualité de l'offre est importante"),
    duplicates: z.array(ZComputedJobPartnersDuplicateRef).nullish().describe("Référence les autres offres en duplicata avec celle-ci"),
    flux_absent_since: z
      .date()
      .nullish()
      .describe("Offre de flux sortie du flux pendant un blocage du garde-fou d'annulation et laissée en ligne : date de sa première absence. Null une fois revenue ou annulée"),
    lba_url: z.string().nullable().default(null).optional(),
  })

export const ZJobsPartnersOfferPrivateWithDistance = ZJobsPartnersOfferPrivate.extend({
  distance: z.number().nullish(),
})

export const ZJobsPartnersOfferForAdmin = z.object({
  _id: ZJobsPartnersOfferPrivate.shape._id,
  partner_label: ZJobsPartnersOfferPrivate.shape.partner_label,
  partner_job_id: ZJobsPartnersOfferPrivate.shape.partner_job_id,
  offer_title: ZJobsPartnersOfferPrivate.shape.offer_title,
  offer_status: ZJobsPartnersOfferPrivate.shape.offer_status,
  offer_creation: ZJobsPartnersOfferPrivate.shape.offer_creation,
  offer_expiration: ZJobsPartnersOfferPrivate.shape.offer_expiration,
  workplace_name: ZJobsPartnersOfferPrivate.shape.workplace_name,
  workplace_legal_name: ZJobsPartnersOfferPrivate.shape.workplace_legal_name,
  workplace_siret: ZJobsPartnersOfferPrivate.shape.workplace_siret,
  workplace_address_city: ZJobsPartnersOfferPrivate.shape.workplace_address_city,
  is_delegated: ZJobsPartnersOfferPrivate.shape.is_delegated,
  cfa_legal_name: ZJobsPartnersOfferPrivate.shape.cfa_legal_name,
  cfa_siret: ZJobsPartnersOfferPrivate.shape.cfa_siret,
  created_at: ZJobsPartnersOfferPrivate.shape.created_at,
  updated_at: ZJobsPartnersOfferPrivate.shape.updated_at,
  lba_url: ZJobsPartnersOfferPrivate.shape.lba_url,
  classification: z
    .object({
      model: z.enum(["publish", "unpublish"]).nullable(),
      human_verification: z.enum(["publish", "unpublish"]).nullable(),
    })
    .nullable()
    .describe("Etat de classification CFA de l'offre, si une entrée cache_classification correspondante existe"),
})
export type IJobsPartnersOfferForAdmin = z.output<typeof ZJobsPartnersOfferForAdmin>
export type IJobsPartnersOfferForAdminJSON = Jsonify<z.output<typeof ZJobsPartnersOfferForAdmin>>

export const ZJobsPartnersRecruteurAlgoPrivate = ZJobsPartnersOfferPrivate.omit({ workplace_siret: true, workplace_legal_name: true }).extend({
  workplace_siret: z.string().describe("Siret toujours présent pour les entreprises issue de l'algo"),
  workplace_legal_name: z.string().describe("Raison sociale toujours présente pour les entreprises issue de l'algo"),
})
export type IJobsPartnersRecruteurAlgoPrivate = z.output<typeof ZJobsPartnersRecruteurAlgoPrivate>

export type IJobsPartnersRecruiterApi = z.output<typeof ZJobsPartnersRecruiterApi>
export type IJobsPartnersOfferApi = z.output<typeof ZJobsPartnersOfferApi>

export type IJobsPartnersRecruiterPrivate = z.output<typeof ZJobsPartnersRecruiterPrivate>
export type IJobsPartnersOfferPrivate = z.output<typeof ZJobsPartnersOfferPrivate>
export type IJobsPartnersOfferPrivateWithDistance = z.output<typeof ZJobsPartnersOfferPrivateWithDistance>
export type IJobsPartnersOfferPrivateInput = z.input<typeof ZJobsPartnersOfferPrivate>

export const OFFER_DESCRIPTION_MIN_LENGTH = 30

/** Contrôle de saisie des routes d'écriture. Le texte visible après sanitization est revérifié côté serveur (#5855). */
export const zOfferDescriptionWrite = ZJobsPartnersOfferPrivate.shape.offer_description.min(
  OFFER_DESCRIPTION_MIN_LENGTH,
  `Job description should be at least ${OFFER_DESCRIPTION_MIN_LENGTH} characters`
)

const TIME_CLOCK_TOLERANCE = 300_000

export const ZJobsPartnersPostApiBodyBase = z.object({
  contract_start: z
    .string({ message: "Expected ISO 8601 date string" })
    .datetime({ offset: true, message: "Expected ISO 8601 date string" })
    .transform((value) => new Date(value))
    .nullable()
    .default(null),
  contract_duration: ZJobsPartnersOfferPrivate.shape.contract_duration.default(null),
  contract_type: ZJobsPartnersOfferPrivate.shape.contract_type.default([TRAINING_CONTRACT_TYPE.APPRENTISSAGE, TRAINING_CONTRACT_TYPE.PROFESSIONNALISATION]),
  contract_remote: ZJobsPartnersOfferPrivate.shape.contract_remote.default(null),

  offer_title: ZJobsPartnersOfferPrivate.shape.offer_title,
  offer_rome_codes: ZJobsPartnersOfferPrivate.shape.offer_rome_codes.nullable().default(null),
  offer_description: zOfferDescriptionWrite,
  offer_target_diploma_european: zDiplomaEuropeanLevel.nullable().default(null),
  offer_desired_skills: ZJobsPartnersOfferPrivate.shape.offer_desired_skills.default([]),
  offer_to_be_acquired_skills: ZJobsPartnersOfferPrivate.shape.offer_to_be_acquired_skills.default([]),
  offer_access_conditions: ZJobsPartnersOfferPrivate.shape.offer_access_conditions.default([]),
  offer_creation: z
    .string({ message: "Expected ISO 8601 date string" })
    .datetime({ offset: true, message: "Expected ISO 8601 date string" })
    .transform((value) => new Date(value))
    .refine((value) => value.getTime() < Date.now() + TIME_CLOCK_TOLERANCE, {
      message: "Creation date cannot be in the future",
    })
    .nullable()
    .default(null),
  offer_expiration: z
    .string({ message: "Expected ISO 8601 date string" })
    .datetime({ offset: true, message: "Expected ISO 8601 date string" })
    .transform((value) => new Date(value))
    .refine((value) => value === null || value.getTime() > Date.now() - TIME_CLOCK_TOLERANCE, {
      message: "Expiration date cannot be in the past",
    })
    .nullable()
    .default(null),
  offer_opening_count: ZJobsPartnersOfferPrivate.shape.offer_opening_count.default(1),
  offer_origin: ZJobsPartnersOfferPrivate.shape.offer_origin,
  offer_status: ZJobsPartnersOfferApi.shape.offer_status.default(JOB_STATUS_ENGLISH.ACTIVE),
  offer_multicast: ZJobsPartnersOfferPrivate.shape.offer_multicast,

  workplace_siret: extensions.siret,
  workplace_description: ZJobsPartnersOfferPrivate.shape.workplace_description.default(null),
  workplace_website: ZJobsPartnersOfferPrivate.shape.workplace_website.default(null),
  workplace_name: ZJobsPartnersOfferPrivate.shape.workplace_name.default(null),
  workplace_address_label: z.string().nullable().default(null),
  apply_email: ZJobsPartnersOfferPrivate.shape.apply_email,
  apply_url: ZJobsPartnersOfferApi.shape.apply_url.nullable().default(null),
  apply_phone: extensions.telephone.nullable().describe("Téléphone de contact").default(null),
})

export const ZJobsPartnersWritableApi = ZJobsPartnersPostApiBodyBase.superRefine((data, ctx) => {
  const keys = ["apply_url", "apply_email", "apply_phone"] as const
  if (keys.every((key) => data[key] == null)) {
    keys.forEach((key) => {
      ctx.addIssue({
        code: "custom",
        message: "At least one of apply_url, apply_email, or apply_phone is required",
        path: [key],
      })
    })
  }
})

export type IJobsPartnersWritableApi = z.output<typeof ZJobsPartnersWritableApi>
export type IJobsPartnersWritableApiInput = z.input<typeof ZJobsPartnersWritableApi>

export default {
  zod: ZJobsPartnersOfferPrivate,
  indexes: [
    [{ workplace_geopoint: "2dsphere", offer_multicast: 1, offer_rome_codes: 1, offer_status: 1, offer_expiration: 1, partner_label: 1, "offer_target_diploma.european": 1 }, {}],
    [{ workplace_geopoint: "2dsphere", offer_status: 1, offer_expiration: 1, partner_label: 1, offer_rome_codes: 1, "offer_target_diploma.european": 1 }, {}],
    [{ offer_status: 1, partner_label: 1, offer_rome_codes: 1, offer_expiration: 1, offer_creation: -1 }, {}],
    [{ offer_status: 1, offer_rome_codes: 1 }, {}],
    [{ offer_multicast: 1, offer_rome_codes: 1, offer_creation: -1 }, {}],
    [{ offer_multicast: 1, "offer_target_diploma.european": 1, offer_creation: -1 }, {}],
    [{ partner_label: 1, partner_job_id: 1 }, { unique: true }],
    [{ partner_job_id: 1 }, {}],
    [{ partner_label: 1 }, {}],
    [{ workplace_siret: 1 }, {}],
    [{ workplace_brand: 1 }, {}],
    [{ workplace_legal_name: 1 }, {}],
    [{ workplace_name: 1 }, {}],
    [{ offer_status: 1 }, {}],
    [{ offer_expiration: 1 }, {}],
    // Cron delta de synchronisation de l'index de recherche (syncSearchItemsDelta).
    [{ updated_at: 1 }, {}],
    // Cron delta de notification IndexNow (pingIndexNow) : branche « offres nouvellement créées » du $or.
    [{ created_at: 1 }, {}],
    // Tri par défaut de la liste admin (/admin/jobs-partners) : évite un $sort en mémoire sur toute la collection
    // quand le filtre partner_label n'est pas assez sélectif pour qu'un index composé serve le tri.
    [{ offer_creation: -1 }, {}],
    [{ contract_is_disabled_elligible: 1 }, {}],
    [{ "duplicates.partner_job_id": 1 }, {}],
    [{ "duplicates.partner_job_label": 1 }, {}],

    [{ managed_by: 1 }, {}],
    [{ relance_mail_expiration_J7: 1 }, {}],
    [{ relance_mail_expiration_J1: 1 }, {}],
    [{ offer_rome_appellation: 1 }, {}],
    [{ mer_sent: 1 }, {}],
  ],
  collectionName,
} as const satisfies IModelDescriptor
