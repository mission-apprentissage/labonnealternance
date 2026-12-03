import type { ObjectId } from "bson"
import type { IFormationCatalogue } from "shared"
import { JOB_STATUS_ENGLISH } from "shared"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import type { IPointGeometry } from "shared/models/address.model"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import type { ISearchItem } from "shared/models/search-corpus.model"
import { isGeiqEntreprise } from "shared/services/is-geiq-entreprise"
import { getJobCompanyDisplayName, getWorkplaceDisplayName } from "shared/utils/company-display-name"
import { logger } from "@/common/logger"
import { getDbCollection, isSearchDisabled } from "@/common/utils/mongodb-utils"
import { sentryCaptureException } from "@/common/utils/sentry-utils"
import { notifyToSlack } from "@/common/utils/slack-utils"
import { sanitizeTextField, sanitizeToPlainText } from "@/common/utils/string-utils"
import type { AdminCodeIndex } from "./search-items-admin-codes"
import { loadAdminCodeIndex, resolveAdminCodes, snapGeopointToCommune } from "./search-items-admin-codes"

/**
 * Construction et synchronisation des documents de l'index de recherche, une collection par mode
 * (`search_jobs`, `search_jobs_with_training`, `search_trainings`, cf. getSearchCorpusCollection).
 *
 * - Builders purs (formation / offre / recruteur) partagés entre le batch nightly
 *   (`fillSearchItemsCollection`) et la synchronisation incrémentale.
 * - Sync incrémentale : `upsertJobPartnersToSearchItems` (appels explicites des actions
 *   unitaires + cron delta `syncSearchItemsDelta` basé sur `updated_at` pour les écritures
 *   de masse), `removeJobPartnersFromSearchItems` pour les suppressions physiques.
 * - Garde-fou : `controlSearchItemsDrift` (alerte Slack si l'index dérive des sources).
 *
 * Le requêtage de l'index vit dans `search.service.ts` — ce fichier n'en dépend pas.
 */

export const formationProjection: Partial<Record<keyof IFormationCatalogue, 1>> = {
  intitule_rco: 1,
  contenu: 1,
  niveau: 1,
  lieu_formation_geopoint: 1,
  lieu_formation_adresse: 1,
  code_postal: 1,
  code_commune_insee: 1,
  localite: 1,
  etablissement_formateur_entreprise_raison_sociale: 1,
  entierement_a_distance: 1,
  cle_ministere_educatif: 1,
  rome_codes: 1,
}

export const jobsProjection: Partial<Record<keyof IJobsPartnersOfferPrivate, 1>> = {
  offer_title: 1,
  offer_description: 1,
  offer_rome_codes: 1,
  offer_target_diploma: 1,
  offer_creation: 1,

  workplace_legal_name: 1,
  workplace_address_label: 1,
  workplace_address_zipcode: 1,
  workplace_geopoint: 1,
  workplace_naf_label: 1,
  workplace_siret: 1,
  workplace_brand: 1,
  workplace_name: 1,
  workplace_opco: 1,

  partner_label: 1,
  apply_email: 1,
  is_delegated: 1,
  cfa_legal_name: 1,
  cfa_address_label: 1,
  contract_type: 1,
  contract_start: 1,
  contract_start_type: 1,
  contract_start_is_flexible: 1,
  contract_is_disabled_elligible: 1,
  offer_multicast: 1,
}

type ProjectedJobFields =
  | "offer_title"
  | "offer_description"
  | "offer_rome_codes"
  | "offer_target_diploma"
  | "offer_creation"
  | "workplace_legal_name"
  | "workplace_address_label"
  | "workplace_address_zipcode"
  | "workplace_geopoint"
  | "workplace_naf_label"
  | "workplace_siret"
  | "workplace_brand"
  | "workplace_name"
  | "workplace_opco"
  | "partner_label"
  | "apply_email"
  | "is_delegated"
  | "cfa_legal_name"
  | "cfa_address_label"
  | "contract_type"
  | "contract_start"
  | "contract_start_type"
  | "contract_start_is_flexible"
  | "contract_is_disabled_elligible"
  | "offer_multicast"

/** Offre jobs_partners projetée + champs dérivés des lookups (batch et sync incrémentale). */
export type IJobPartnerForSearchItem = Pick<IJobsPartnersOfferPrivate, ProjectedJobFields> & {
  _id: ObjectId
  application_count: number
  offer_status?: JOB_STATUS_ENGLISH
  rome_codes?: (string | null)[] | null
}

type ProjectedFormationFields =
  | "intitule_rco"
  | "contenu"
  | "niveau"
  | "lieu_formation_geopoint"
  | "lieu_formation_adresse"
  | "code_postal"
  | "code_commune_insee"
  | "localite"
  | "etablissement_formateur_entreprise_raison_sociale"
  | "entierement_a_distance"
  | "cle_ministere_educatif"
  | "rome_codes"

/** Formation catalogue projetée (batch nightly). */
export type IFormationForSearchItem = Pick<IFormationCatalogue, ProjectedFormationFields> & { _id: ObjectId }

/**
 * Charge une fois le référentiel ROME en mémoire : code_rome → intitulé.
 * Réutilisé pour dériver `rome_labels` (signal métier déterministe) sur les 3 types de docs.
 */
export const loadRomeLabelByCode = async (): Promise<Map<string, string>> => {
  const docs = await getDbCollection("referentielromes")
    .find({}, { projection: { _id: 0, "rome.code_rome": 1, "rome.intitule": 1 } })
    .toArray()
  const map = new Map<string, string>()
  for (const doc of docs) {
    const code = doc.rome?.code_rome
    const intitule = doc.rome?.intitule
    if (code && intitule) map.set(code, intitule)
  }
  return map
}

// Une heure : importReferentielRome vide la collection puis la remplit fiche par fiche, depuis un
// autre process que l'API. Une lecture pendant l'import met en cache un référentiel tronqué.
const ROME_LABELS_CACHE_TTL_MS = 60 * 60 * 1000
let romeLabelsCache: { value: Promise<Map<string, string>>; expiresAt: number } | null = null

/** loadRomeLabelByCode mis en cache, pour les chemins de requête. */
export const getCachedRomeLabelByCode = (): Promise<Map<string, string>> => {
  if (!romeLabelsCache || romeLabelsCache.expiresAt <= Date.now()) {
    const value = loadRomeLabelByCode()
    romeLabelsCache = { value, expiresAt: Date.now() + ROME_LABELS_CACHE_TTL_MS }
    // Un échec de chargement ne doit pas rester en cache.
    value.catch(() => {
      if (romeLabelsCache?.value === value) romeLabelsCache = null
    })
  }
  return romeLabelsCache.value
}

export const resetRomeLabelByCodeCache = () => {
  romeLabelsCache = null
}

/** Résout des codes ROME en intitulés uniques (ignore les codes inconnus / vides). */
export const resolveRomeLabels = (codes: (string | null | undefined)[] | null | undefined, romeLabelByCode: Map<string, string>): string[] => {
  const labels = (codes ?? []).map((code) => (code ? romeLabelByCode.get(code) : undefined)).filter((label): label is string => Boolean(label))
  return [...new Set(labels)]
}

/**
 * Canonicalisation de casse des champs de facette (organization_name, activity_sector) : les
 * sources livrent "CARREFOUR" et "Carrefour", deux options distinctes pour un champ `token`
 * (match exact). Les variantes convergent vers la plus "propre" déjà en base (ni tout-majuscules
 * ni tout-minuscules), sinon la plus fréquente : on préserve "SNCF Voyageurs" plutôt que de
 * réécrire la casse.
 */
const pickCanonicalVariant = (variants: { v: string; c: number }[]): string => {
  let best = variants[0].v
  let bestScore = -1
  for (const { v, c } of variants) {
    const isAllUpper = v === v.toUpperCase()
    const isAllLower = v === v.toLowerCase()
    const score = (isAllUpper || isAllLower ? 0 : 1_000_000) + c
    if (score > bestScore) {
      bestScore = score
      best = v
    }
  }
  return best
}

export const buildCanonicalCaseMap = async (field: "organization_name" | "activity_sector"): Promise<Map<string, string>> => {
  // Canonicalisation commune aux trois corpus : un organisme qui publie offres et formations garde une seule casse.
  const rows = await getDbCollection("search_jobs")
    .aggregate<{ _id: string; variants: { v: string; c: number }[] }>([
      { $unionWith: { coll: "search_jobs_with_training" } },
      { $unionWith: { coll: "search_trainings" } },
      { $match: { [field]: { $nin: [null, ""] } } },
      { $group: { _id: { lower: { $toLower: `$${field}` }, exact: `$${field}` }, count: { $sum: 1 } } },
      { $group: { _id: "$_id.lower", variants: { $push: { v: "$_id.exact", c: "$count" } } } },
    ])
    .toArray()
  return new Map(rows.map((row) => [row._id, pickCanonicalVariant(row.variants)]))
}

/** Applique la forme canonique ; une valeur inédite devient la référence de son groupe (cohérence intra-run). */
export const canonicalizeCase = (map: Map<string, string>, value: string): string => {
  if (!value) return value
  const key = value.toLowerCase()
  const canonical = map.get(key)
  if (!canonical) {
    map.set(key, value)
    return value
  }
  return canonical
}

// Vocabulaire de niveau UNIFIÉ avec celui des offres (offer_target_diploma.label, référentiel
// standard de jobs_partners) : sinon la facette Niveau affiche deux libellés quasi-identiques
// par niveau (un côté formations, un côté offres) et cocher l'un ne remonte pas l'autre.
export const convertFormationNiveauDiplome = (niveau: string) => {
  switch (niveau) {
    case "3 (CAP...)":
      return "CAP, BEP (Infrabac)"
    case "4 (BAC...)":
      return "Bac, Bac Pro, BP (Bac)"
    case "5 (BTS, DEUST...)":
      return "BTS, DEUST (Bac+2)"
    case "6 (Licence, BUT...)":
      return "Licence, BUT, Licence Pro (Bac+3)"
    case "7 (Master, titre ingénieur...)":
      return "Master, titre ingénieur, grande école (Bac+5)"
    default:
      // Niveau inconnu = indifférent — remonte quel que soit le niveau coché (filtre inclusif).
      return "Indifférent"
  }
}

/**
 * Descriptions en texte brut : les sources livrent du HTML (balises + entités) qui s'affiche
 * tel quel dans les previews et pollue l'index (tokens parasites p/li/ul). Les fins de blocs
 * deviennent des sauts de ligne pour ne pas coller les mots.
 */
export const stripHtmlToText = (text: string | null | undefined): string => {
  if (!text) return ""
  const withBreaks = text.replace(/<\/(p|li|ul|ol|div|h[1-6])>|<br\s*\/?>/gi, "\n")
  return sanitizeTextField(withBreaks)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export const getTypeFilterLabel = (partner_label: string, fromCfa?: boolean | null) => {
  if (fromCfa) return "Offres d'emploi postées par des écoles"
  switch (partner_label) {
    case "offres_emploi_lba":
      return "Offres d'emploi La bonne alternance"
    case "recruteurs_lba":
      return "Candidatures spontanées"
    default:
      return "Offres d'emploi partenaires"
  }
}

// Certains intitulés sources arrivent dupliqués (« BTS bâtiment BTS bâtiment » — formations
// catalogue comme offres partenaires) : on ne garde qu'une occurrence, sinon le doublon
// pollue les suggestions d'autocomplétion et les titres affichés. Titres passés en texte
// brut (sanitizeToPlainText) : rendus en children React côté UI, jamais en innerHTML.
export const dedupeRepeatedTitle = (title: string): string => {
  const trimmed = sanitizeToPlainText(title)
  if (trimmed.length <= 6) return trimmed
  const half = Math.floor(trimmed.length / 2)
  const first = trimmed.slice(0, half).trim()
  const second = trimmed.slice(half).trim()
  return first.toLowerCase() === second.toLowerCase() ? first : trimmed
}

// contract_start à l'epoch (01/01/1970) = date manquante mal encodée côté source partenaire →
// null (sinon ces offres passent tous les filtres start_date $lte et trient en tête du tri
// par date de début).
export const sanitizeContractStart = (date: Date | null | undefined): Date | null => (date && date.getTime() > 0 ? date : null)

/**
 * « Emploi avec formation incluse » : offre émise par un CFA (délégation à un mandataire)
 * ou par un GEIQ (whitelist SIRET). Ces offres sont exclues du mode « Emplois uniquement ».
 */
export const isFormationIncluded = (job: { is_delegated?: boolean | null; workplace_siret?: string | null }): boolean =>
  job.is_delegated === true || isGeiqEntreprise(job.workplace_siret)

export const getJobType = (partner_label: string) => {
  switch (partner_label) {
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA:
      return LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA
    case LBA_ITEM_TYPE.RECRUTEURS_LBA:
      return LBA_ITEM_TYPE.RECRUTEURS_LBA
    default:
      return LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES
  }
}

/** Référentiels chargés une fois et partagés par les builders (batch comme sync incrémentale). */
export type SearchItemBuildContext = {
  romeLabelByCode: Map<string, string>
  organizationCaseMap: Map<string, string>
  sectorCaseMap: Map<string, string>
  adminCodes: AdminCodeIndex
  /**
   * Compteurs des corrections et renoncements sur les données source pendant le build, à logger
   * par l'appelant en fin de run : une correction silencieuse serait indiscernable d'une donnée
   * saine. Ne concernent que les formations, donc seul le nightly (contexte frais) les fait
   * bouger ; sur le contexte mémoïsé de la sync delta ils restent à zéro.
   */
  corrections: { formations_recentrees: number; formations_sans_geopoint: number }
}

export const loadSearchItemBuildContext = async (): Promise<SearchItemBuildContext> => {
  const [romeLabelByCode, organizationCaseMap, sectorCaseMap, adminCodes] = await Promise.all([
    loadRomeLabelByCode(),
    buildCanonicalCaseMap("organization_name"),
    buildCanonicalCaseMap("activity_sector"),
    loadAdminCodeIndex(),
  ])
  return { romeLabelByCode, organizationCaseMap, sectorCaseMap, adminCodes, corrections: { formations_recentrees: 0, formations_sans_geopoint: 0 } }
}

// buildCanonicalCaseMap = 2 agrégations $group sur TOUS les corpus : trop
// coûteux pour être payé à chaque appel unitaire (fire-and-forget des actions métier) ou à
// chaque chunk du cron delta → mémoïsation avec TTL. Les référentiels évoluent lentement ;
// canonicalizeCase enrichit les maps en mémoire entre deux rechargements (cohérence intra-process).
const CTX_CACHE_TTL_MS = 10 * 60 * 1000
let ctxCache: { ctx: SearchItemBuildContext; loadedAt: number } | null = null

export const getSearchItemBuildContext = async (): Promise<SearchItemBuildContext> => {
  if (ctxCache && Date.now() - ctxCache.loadedAt < CTX_CACHE_TTL_MS) return ctxCache.ctx
  const ctx = await loadSearchItemBuildContext()
  ctxCache = { ctx, loadedAt: Date.now() }
  return ctx
}

/** Invalide la mémoïsation du contexte (isolation des tests). */
export const resetSearchItemBuildContextCache = (): void => {
  ctxCache = null
}

export const buildFormationSearchItem = (formation: IFormationForSearchItem, ctx: SearchItemBuildContext): ISearchItem => {
  // Géopoint hors de l'emprise de la commune INSEE → recentré sur la commune (cf. snapGeopointToCommune).
  const { location, snapped } = snapGeopointToCommune({ insee: formation.code_commune_insee, geopoint: formation.lieu_formation_geopoint }, ctx.adminCodes)
  if (snapped) ctx.corrections.formations_recentrees++
  const point = location ?? formation.lieu_formation_geopoint!
  return buildFormationSearchItemFrom(formation, point, ctx)
}

const buildFormationSearchItemFrom = (formation: IFormationForSearchItem, point: IPointGeometry, ctx: SearchItemBuildContext): ISearchItem => ({
  _id: formation._id,
  url_id: formation.cle_ministere_educatif,
  type: "formation",
  type_filter_label: formation.entierement_a_distance ? "Formation à distance" : "Formation en présentiel",
  sub_type: LBA_ITEM_TYPE.FORMATION,
  contract_type: null,
  publication_date: null,
  is_disabled_elligible: null,
  start_date: null,
  start_type: null,
  is_start_flexible: null,
  is_algo_company: false,
  is_formation_included: null,
  is_multicast: null,
  smart_apply: null,
  application_count: null,
  title: dedupeRepeatedTitle(formation.intitule_rco || ""),
  description: stripHtmlToText(formation.contenu),
  address: [formation.lieu_formation_adresse, formation.code_postal, formation.localite].filter(Boolean).join(" "),
  location: {
    type: "Point",
    coordinates: [point.coordinates[0], point.coordinates[1]],
  },
  // Codes dérivés du géopoint SOURCE, pas du point recentré : l'INSEE prime de toute façon, et le
  // géopoint ne sert qu'à trancher un CP à cheval.
  ...resolveAdminCodes({ insee: formation.code_commune_insee, zipcode: formation.code_postal, geopoint: formation.lieu_formation_geopoint }, ctx.adminCodes),
  organization_name: canonicalizeCase(ctx.organizationCaseMap, formation.etablissement_formateur_entreprise_raison_sociale || ""),
  opco: null,
  level: convertFormationNiveauDiplome(formation.niveau || ""),
  activity_sector: null,
  keywords: null,
  rome_labels: resolveRomeLabels(formation.rome_codes, ctx.romeLabelByCode),
})

/**
 * Nom d'organisme affiché sur la carte de résultat, et valeur indexée du champ de facette
 * `organization_name` (calculé par `search.service` et filtrable par paramètre d'URL ; aucune
 * liste d'options ne l'expose aujourd'hui dans les filtres de l'interface).
 *
 * Offre déléguée = offre déposée par un CFA pour le compte d'une entreprise d'accueil : c'est le
 * nom du CFA qui doit apparaître, jamais la raison sociale de l'entreprise (cf. issue #5343).
 * Même règle que la fiche détail (`partner-job.service`) et l'API v3 (`jobs.routes.v3.model`).
 *
 * Aucun repli sur les champs `workplace_*` quand `cfa_legal_name` est absent : ce repli
 * réafficherait exactement le nom que l'on masque. La carte affiche alors « Offre anonyme ».
 * `||` et non `??` sur la chaîne de repli entreprise : les champs sont sanitizés en amont et
 * peuvent valoir "" (cf. `formatTextFieldsJobsPartners`), ce qui court-circuiterait un `??`.
 */
export const getJobOrganizationName = (
  job: Pick<IJobPartnerForSearchItem, "is_delegated" | "cfa_legal_name" | "workplace_name" | "workplace_brand" | "workplace_legal_name">,
  ctx: SearchItemBuildContext
): string => {
  return canonicalizeCase(ctx.organizationCaseMap, getJobCompanyDisplayName(job) ?? "")
}

export const buildJobOfferSearchItem = (job: IJobPartnerForSearchItem, ctx: SearchItemBuildContext): ISearchItem => ({
  _id: job._id,
  url_id: job._id.toString(),
  type: "offre",
  type_filter_label: getTypeFilterLabel(job.partner_label, job.is_delegated),
  sub_type: getJobType(job.partner_label),
  contract_type: job.contract_type,
  publication_date: job.offer_creation ?? null,
  is_disabled_elligible: job.contract_is_disabled_elligible ?? false,
  start_date: sanitizeContractStart(job.contract_start),
  start_type: job.contract_start_type ?? null,
  is_start_flexible: job.contract_start_is_flexible ?? null,
  is_algo_company: false,
  is_formation_included: isFormationIncluded(job),
  is_multicast: job.offer_multicast === true,
  smart_apply: job.apply_email ? true : false,
  application_count: job.application_count,
  title: dedupeRepeatedTitle(job.offer_title || ""),
  description: stripHtmlToText(job.offer_description),
  // Offre déléguée : adresse du CFA, comme la fiche détail (`partner-job.service`) — afficher
  // celle de l'entreprise d'accueil la réidentifierait alors qu'on masque son nom (issue #5343).
  // `location` reste en revanche le geopoint de l'entreprise : c'est lui qui porte la pertinence
  // géographique et la distance affichée. Même compromis que la fiche détail, où l'adresse du CFA
  // cohabite déjà avec les coordonnées de l'entreprise.
  address: (job.is_delegated ? job.cfa_address_label : job.workplace_address_label) || "",
  location: {
    type: "Point",
    coordinates: [job.workplace_geopoint.coordinates[0], job.workplace_geopoint.coordinates[1]],
  },
  // Toujours l'entreprise d'accueil, comme `location` : l'emprise suit le lieu de travail.
  ...resolveAdminCodes({ zipcode: job.workplace_address_zipcode, geopoint: job.workplace_geopoint }, ctx.adminCodes),
  organization_name: getJobOrganizationName(job, ctx),
  // Entreprise d'accueil, y compris pour une offre déléguée : le filtre OPCO vise l'employeur.
  opco: job.workplace_opco ?? null,
  level: job.offer_target_diploma?.label || "",
  activity_sector: job.workplace_naf_label ? canonicalizeCase(ctx.sectorCaseMap, job.workplace_naf_label) : job.workplace_naf_label,
  keywords: null,
  rome_labels: resolveRomeLabels(job.offer_rome_codes, ctx.romeLabelByCode),
})

export const buildRecruteurSearchItem = (job: IJobPartnerForSearchItem, ctx: SearchItemBuildContext): ISearchItem => {
  // title des recruteurs = nom d'entreprise → même canonicalisation que organization_name.
  const organizationName = canonicalizeCase(ctx.organizationCaseMap, getWorkplaceDisplayName(job) ?? "")
  return {
    _id: job._id,
    // url_id des recruteurs = SIRET (page détail /emploi/recruteurs_lba/{siret}) ; fallback
    // _id pour satisfaire le schéma si le SIRET manque (cas théorique).
    url_id: job.workplace_siret ?? job._id.toString(),
    type: "offre",
    type_filter_label: getTypeFilterLabel(job.partner_label),
    sub_type: getJobType(job.partner_label),
    contract_type: ["Apprentissage", "Professionnalisation"],
    publication_date: job.offer_creation ?? null,
    is_disabled_elligible: job.contract_is_disabled_elligible ?? false,
    // Candidature spontanée, pas une offre : aucune date/mode de démarrage de contrat.
    start_date: null,
    start_type: null,
    is_start_flexible: null,
    is_algo_company: true,
    // Entreprise, pas une offre : ni CFA ni GEIQ au sens « formation incluse ».
    is_formation_included: false,
    is_multicast: job.offer_multicast === true,
    smart_apply: job.apply_email ? true : false,
    application_count: job.application_count,
    title: organizationName,
    // Pas une offre d'emploi → pas de vraie description. Le signal métier vit dans rome_labels.
    description: "",
    address: job.workplace_address_label || "",
    location: {
      type: "Point",
      coordinates: [job.workplace_geopoint.coordinates[0], job.workplace_geopoint.coordinates[1]],
    },
    ...resolveAdminCodes({ zipcode: job.workplace_address_zipcode, geopoint: job.workplace_geopoint }, ctx.adminCodes),
    organization_name: organizationName,
    opco: job.workplace_opco ?? null,
    level: job.offer_target_diploma?.label || "",
    activity_sector: job.workplace_naf_label ? canonicalizeCase(ctx.sectorCaseMap, job.workplace_naf_label) : job.workplace_naf_label,
    keywords: null,
    rome_labels: resolveRomeLabels(job.rome_codes, ctx.romeLabelByCode),
  }
}

// ─── Synchronisation incrémentale jobs_partners → corpus d'offres ──────────────────────────

/**
 * Stages partagés nightly/sync. applications.job_id est un ObjectId : jointure directe (comparer
 * à $toString(_id) ne matche rien, compteur à 0). Le $count dans le pipeline du $lookup évite de
 * matérialiser les candidatures en mémoire.
 */
export const applicationCountByJobIdStages = [
  { $lookup: { from: "applications", localField: "_id", foreignField: "job_id", as: "applications", pipeline: [{ $count: "count" }] } },
  { $addFields: { application_count: { $ifNull: [{ $first: "$applications.count" }, 0] } } },
]

/**
 * Candidatures d'un recruteur LBA par siret : volume non plafonné (checkMaxApplicationCount exclut
 * RECRUTEURS_LBA), d'où le $count dans le pipeline, cf. applicationCountByJobIdStages.
 */
export const applicationCountBySiretLookupStage = {
  $lookup: { from: "applications", localField: "workplace_siret", foreignField: "company_siret", as: "applications", pipeline: [{ $count: "count" }] },
}

/** Pipelines de récupération des jobs_partners avec leurs champs dérivés (application_count, rome_codes recruteurs). */
const fetchJobPartnersForSync = async (ids: ObjectId[]): Promise<{ offers: IJobPartnerForSearchItem[]; recruteurs: IJobPartnerForSearchItem[] }> => {
  const [offers, recruteurs] = await Promise.all([
    getDbCollection("jobs_partners")
      .aggregate<IJobPartnerForSearchItem>([
        { $match: { _id: { $in: ids }, partner_label: { $ne: JOBPARTNERS_LABEL.RECRUTEURS_LBA } } },
        ...applicationCountByJobIdStages,
        { $project: { ...jobsProjection, application_count: 1, offer_status: 1 } },
      ])
      .toArray(),
    getDbCollection("jobs_partners")
      .aggregate<IJobPartnerForSearchItem>([
        { $match: { _id: { $in: ids }, partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA } },
        applicationCountBySiretLookupStage,
        { $lookup: { from: "raw_recruteurslba", localField: "workplace_siret", foreignField: "siret", as: "rawR" } },
        {
          // rome_codes : priorité au classement de raw_recruteurslba (codes ordonnés par
          // pertinence par l'algo), fallback sur offer_rome_codes de jobs_partners si la
          // collection raw est vide/absente — même logique que le batch nightly.
          $addFields: {
            rome_codes: {
              $let: {
                vars: { fromRaw: { $map: { input: { $ifNull: [{ $first: "$rawR.rome_codes" }, []] }, as: "rc", in: "$$rc.rome_code" } } },
                in: { $slice: [{ $cond: [{ $gt: [{ $size: "$$fromRaw" }, 0] }, "$$fromRaw", { $ifNull: ["$offer_rome_codes", []] }] }, 6] },
              },
            },
            application_count: { $ifNull: [{ $first: "$applications.count" }, 0] },
          },
        },
        { $project: { ...jobsProjection, application_count: 1, rome_codes: 1, offer_status: 1 } },
      ])
      .toArray(),
  ])
  return { offers, recruteurs }
}

/** Collections d'offres par mode (#5389) ; une offre n'appartient qu'à l'une des deux. */
export const SEARCH_JOBS_COLLECTIONS = ["search_jobs", "search_jobs_with_training"] as const

type SearchCorpusCollection = (typeof SEARCH_JOBS_COLLECTIONS)[number] | "search_trainings"

/** Collection du mode de recherche qui sert l'item, lue par search.service.ts (SEARCH_CORPORA). */
export const getSearchCorpusCollection = (doc: Pick<ISearchItem, "type" | "is_formation_included">): SearchCorpusCollection => {
  if (doc.type === "formation") return "search_trainings"
  return doc.is_formation_included ? "search_jobs_with_training" : "search_jobs"
}

/**
 * Upsert préservant les `keywords` (enrichissement Mistral asynchrone) des docs déjà indexés.
 * Utilisé par la sync incrémentale ET le nightly : un `replaceOne` remettrait `keywords: null`
 * sur un doc inséré/enrichi par un autre chemin entre deux lectures (course sync ↔ cron keywords).
 *
 * Une offre change de collection quand `is_delegated` ou la liste GEIQ change : elle est retirée de
 * l'autre collection d'offres.
 */
export const upsertSearchItem = async (doc: ISearchItem) => {
  const { keywords: _keywords, _id, ...fields } = doc
  const corpus = getSearchCorpusCollection(doc)
  const otherJobsCollection = SEARCH_JOBS_COLLECTIONS.find((name) => corpus !== "search_trainings" && name !== corpus)
  await Promise.all([
    getDbCollection(corpus).updateOne({ _id }, { $set: fields, $setOnInsert: { keywords: null } }, { upsert: true }),
    otherJobsCollection ? getDbCollection(otherJobsCollection).deleteOne({ _id }) : null,
  ])
}

/**
 * Synchronise des jobs_partners identifiés vers les corpus d'offres :
 * - offre ou recruteur ACTIVE → upsert (keywords Mistral préservés) ;
 * - non-ACTIVE ou _id disparu de jobs_partners → retrait de l'index (même règle que le
 *   $match du batch nightly — sinon un recruteur inactif purgé réapparaîtrait via le cron
 *   delta entre deux nightly).
 * Ne touche JAMAIS les documents `type: "formation"`.
 */
export const upsertJobPartnersToSearchItems = async (ids: ObjectId[], sharedCtx?: SearchItemBuildContext): Promise<{ upserted: number; removed: number }> => {
  if (!ids.length) return { upserted: 0, removed: 0 }

  const { offers, recruteurs } = await fetchJobPartnersForSync(ids)
  const ctx = sharedCtx ?? (await getSearchItemBuildContext())

  const toRemove: ObjectId[] = []
  let upserted = 0

  for (const offer of offers) {
    if (offer.offer_status !== JOB_STATUS_ENGLISH.ACTIVE) {
      toRemove.push(offer._id)
      continue
    }
    await upsertSearchItem(buildJobOfferSearchItem(offer, ctx))
    upserted++
  }

  for (const recruteur of recruteurs) {
    if (recruteur.offer_status !== JOB_STATUS_ENGLISH.ACTIVE) {
      toRemove.push(recruteur._id)
      continue
    }
    await upsertSearchItem(buildRecruteurSearchItem(recruteur, ctx))
    upserted++
  }

  // _id demandés mais absents de jobs_partners (suppression physique) → retrait de l'index.
  const found = new Set([...offers, ...recruteurs].map((doc) => doc._id.toString()))
  toRemove.push(...ids.filter((id) => !found.has(id.toString())))

  const removed = await removeJobPartnersFromSearchItems(toRemove)
  return { upserted, removed }
}

/** Retire des jobs_partners de l'index. Ne touche jamais les formations : elles n'ont pas de collection d'offres. */
export const removeJobPartnersFromSearchItems = async (ids: ObjectId[]): Promise<number> => {
  if (!ids.length) return 0
  const results = await Promise.all(SEARCH_JOBS_COLLECTIONS.map((name) => getDbCollection(name).deleteMany({ _id: { $in: ids } })))
  return results.reduce((total, result) => total + result.deletedCount, 0)
}

// Fenêtre du delta : 2× l'intervalle du cron (5 min), un run raté est rattrapé par le suivant.
// À garder aligné : une fenêtre plus large ne protège pas davantage mais réécrit chaque document
// autant de fois qu'il y a de runs dans la fenêtre, ce qui pèse pendant les imports de masse.
const DELTA_DEFAULT_WINDOW_MS = 10 * 60 * 1000
const DELTA_CHUNK_SIZE = 500

/**
 * Point d'entrée UNIQUE de la synchronisation incrémentale vers l'index, quelle que soit la
 * taille de la liste : cron delta, import des offres API, et actions métier unitaires via la
 * variante fire-and-forget ci-dessous.
 *
 * Deux garanties que les appelants n'ont pas à reproduire : découpage en chunks (la désinscription
 * des recruteurs, `unsubscribeCompanies`, passe toutes les offres des entreprises désinscrites), et
 * contexte de build chargé une fois pour tout l'appel, pas par chunk.
 *
 * Contexte mémoïsé (cf. getSearchItemBuildContext) : ses agrégations dominent le coût d'un run utile
 * (mesuré en prod sur le cron delta : 2 à 3 s avec une poignée de documents contre 30 à 50 ms à vide),
 * et l'import des offres API appelle ce point d'entrée toutes les 5 min. Le nightly, reconstruction
 * complète, garde le chargement frais.
 */
export const syncJobPartnersToSearchItemsInChunks = async (ids: ObjectId[]): Promise<{ upserted: number; removed: number }> => {
  // Corpus absent en sandbox (cf. isSearchDisabled), comme pour la reconstruction fillSearchItemsCollection.
  if (isSearchDisabled()) return { upserted: 0, removed: 0 }

  const ctx = ids.length ? await getSearchItemBuildContext() : undefined

  let upserted = 0
  let removed = 0
  for (let i = 0; i < ids.length; i += DELTA_CHUNK_SIZE) {
    const result = await upsertJobPartnersToSearchItems(ids.slice(i, i + DELTA_CHUNK_SIZE), ctx)
    upserted += result.upserted
    removed += result.removed
  }

  return { upserted, removed }
}

/**
 * Variante fire-and-forget pour les actions métier unitaires (création, activation, annulation,
 * pourvue…) : la synchronisation de l'index ne doit JAMAIS faire échouer l'action — erreur
 * capturée Sentry, rattrapage par le cron delta puis le nightly.
 */
export const syncJobPartnersToSearchItemsInBackground = (ids: ObjectId[]): void => {
  syncJobPartnersToSearchItemsInChunks(ids).catch((err) => sentryCaptureException(err))
}

/**
 * Cron delta : synchronise les jobs_partners modifiés depuis `since` (défaut : 10 min).
 * Couvre les écritures de masse (expiration, imports, dédoublonnage…) qui bumpent
 * `updated_at` — les suppressions physiques, invisibles ici, sont traitées par les appels
 * explicites et la purge des orphelins du nightly.
 */
export const syncSearchItemsDelta = async (payload?: { since?: Date | string }) => {
  // `since` peut arriver sérialisé en string (payload CLI / job queued JSON) : sans coercition,
  // `$gte: "2026-…"` (string vs Date BSON) ne matcherait silencieusement aucun document.
  const since = payload?.since ? new Date(payload.since) : new Date(Date.now() - DELTA_DEFAULT_WINDOW_MS)
  if (Number.isNaN(since.getTime())) throw new Error(`syncSearchItemsDelta: paramètre since invalide (${payload?.since})`)
  const ids = await getDbCollection("jobs_partners")
    .find({ updated_at: { $gte: since } }, { projection: { _id: 1 } })
    .map((doc) => doc._id)
    .toArray()

  const { upserted, removed } = await syncJobPartnersToSearchItemsInChunks(ids)

  logger.info(`syncSearchItemsDelta: ${ids.length} jobs_partners modifiés depuis ${since.toISOString()} — ${upserted} upserts, ${removed} retraits`)
  return { scanned: ids.length, upserted, removed }
}

// Dérive tolérée entre les sources et l'index : la fenêtre du delta (cf. DELTA_DEFAULT_WINDOW_MS)
// et les candidatures en continu créent un écart transitoire normal.
const DRIFT_ABSOLUTE_THRESHOLD = 500
const DRIFT_RELATIVE_THRESHOLD = 0.01

/**
 * Garde-fou : compare les volumes attendus (jobs_partners) aux volumes indexés dans les corpus
 * d'offres et alerte Slack en cas de dérive — symptôme d'une sync cassée (cron delta muet,
 * écriture de masse sans bump updated_at…).
 */
export const controlSearchItemsDrift = async () => {
  const [expectedOffers, expectedRecruteurs, indexedJobsOffers, indexedWithTraining, indexedRecruteurs] = await Promise.all([
    getDbCollection("jobs_partners").countDocuments({ partner_label: { $ne: JOBPARTNERS_LABEL.RECRUTEURS_LBA }, offer_status: JOB_STATUS_ENGLISH.ACTIVE }),
    getDbCollection("jobs_partners").countDocuments({ partner_label: JOBPARTNERS_LABEL.RECRUTEURS_LBA, offer_status: JOB_STATUS_ENGLISH.ACTIVE }),
    getDbCollection("search_jobs").countDocuments({ sub_type: { $ne: LBA_ITEM_TYPE.RECRUTEURS_LBA } }),
    getDbCollection("search_jobs_with_training").countDocuments({}),
    getDbCollection("search_jobs").countDocuments({ sub_type: LBA_ITEM_TYPE.RECRUTEURS_LBA }),
  ])
  const indexedOffers = indexedJobsOffers + indexedWithTraining

  const drifts = [
    { label: "offres", expected: expectedOffers, indexed: indexedOffers },
    { label: "recruteurs", expected: expectedRecruteurs, indexed: indexedRecruteurs },
  ].filter(({ expected, indexed }) => {
    const gap = Math.abs(expected - indexed)
    return gap > Math.max(DRIFT_ABSOLUTE_THRESHOLD, expected * DRIFT_RELATIVE_THRESHOLD)
  })

  if (drifts.length) {
    const message = drifts.map(({ label, expected, indexed }) => `${label} : ${indexed} indexés vs ${expected} attendus (écart ${Math.abs(expected - indexed)})`).join(" — ")
    await notifyToSlack({ subject: "Dérive de l'index de recherche", message: `La synchronisation jobs_partners → index de recherche dérive. ${message}`, error: true })
  }

  logger.info(
    `controlSearchItemsDrift: offres ${indexedOffers}/${expectedOffers} (dont ${indexedWithTraining} avec formation incluse), recruteurs ${indexedRecruteurs}/${expectedRecruteurs}${drifts.length ? " — DÉRIVE DÉTECTÉE" : ""}`
  )
  return { expectedOffers, expectedRecruteurs, indexedOffers, indexedRecruteurs, drift: drifts.length > 0 }
}
