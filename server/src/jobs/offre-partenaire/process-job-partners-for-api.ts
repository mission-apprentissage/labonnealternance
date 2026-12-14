import { addJob } from "job-processor"
import type { Filter } from "mongodb"
import { ObjectId } from "mongodb"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import type { IComputedJobsPartners } from "shared/models/jobs-partners-computed.model"
import { logger } from "@/common/logger"
import { getDbCollection, isSearchDisabled } from "@/common/utils/mongodb-utils"
import { sentryCaptureException } from "@/common/utils/sentry-utils"
import { syncJobPartnersToSearchItemsInChunks } from "@/services/search/search-items.service"
import { fillComputedJobsPartners } from "./fill-computed-jobs-partners"
import { fillLbaUrl } from "./fill-lba-url"
import { importFromComputedToJobsPartners } from "./import-from-computed-to-jobs-partners"
import { withPartnerLocks } from "./partner-processing-lock"

const excludedJobPartnersFromApi = Object.values(JOBPARTNERS_LABEL)

/**
 * Indexe dans l'index de recherche les offres que le run vient d'écrire, sans attendre le cron delta : les
 * deux crons ne sont pas synchronisés, et lancé sur la même minute le delta peut lire jobs_partners
 * avant le commit de l'import (observé en recette le 28/08/2026 : offre visible 15 min plus tard).
 *
 * Ciblage sur les _id importés plutôt qu'une fenêtre `updated_at` : une fenêtre absorberait tout
 * ce que les autres jobs écrivent pendant le run (jusqu'à 4 min de travail mesurées pendant les
 * imports nocturnes), assez pour dépasser l'intervalle de 5 min et faire chevaucher deux runs.
 *
 * Ne fait pas échouer le run : l'import est déjà commité, et le cron delta puis la réconciliation
 * nightly rattrapent l'indexation.
 */
const syncImportedJobsToSearchItems = async (jobPartnerIds: ObjectId[]) => {
  // La plupart des runs n'importent rien : pas de ligne de log toutes les 5 min pour 0 offre.
  if (!jobPartnerIds.length) {
    return
  }
  if (isSearchDisabled()) {
    logger.info(`processJobPartnersForApi: ${jobPartnerIds.length} offres importées, indexation ignorée en sandbox`)
    return
  }
  try {
    const { upserted, removed } = await syncJobPartnersToSearchItemsInChunks(jobPartnerIds)
    logger.info(`processJobPartnersForApi: indexation de ${jobPartnerIds.length} offres importées — ${upserted} upserts, ${removed} retraits`)
  } catch (err) {
    // Loggué en plus de Sentry : le run sort en succès, sans cette ligne la dégradation serait
    // indiscernable d'un bon run dans les logs, où se diagnostique la latence d'indexation.
    logger.error({ err, count: jobPartnerIds.length }, "processJobPartnersForApi: indexation en échec, rattrapage laissé au cron delta")
    sentryCaptureException(err)
  }
}

/**
 * Au-delà de ce délai, un `currently_processed_id` est considéré orphelin et ses documents sont
 * réattribués. Sans cette échappatoire, un run tué net (redéploiement swarm en cours de traitement)
 * laisserait ses documents revendiqués pour toujours, donc jamais publiés — le `finally` ci-dessous
 * ne couvre que les arrêts propres. Le seuil est très au-dessus des durées observées (30 s en
 * régime normal, ~4 min pendant les imports nocturnes) pour ne jamais voler les documents d'un run
 * légitimement lent.
 */
const STALE_PROCESS_ID_AFTER_MS = 60 * 60 * 1000

/**
 * Documents libres ou revendiqués par un run périmé (cf. STALE_PROCESS_ID_AFTER_MS). Les 4 premiers
 * octets d'un ObjectId encodent sa date de création et l'hexadécimal se compare dans le même ordre :
 * un `$lt` sur la chaîne suffit à détecter un processId périmé.
 */
export const buildUnlockedComputedJobPartnersFilter = (): Filter<IComputedJobsPartners> => {
  const staleProcessIdBefore = ObjectId.createFromTime(Math.floor((Date.now() - STALE_PROCESS_ID_AFTER_MS) / 1000)).toString()
  return { $or: [{ currently_processed_id: null }, { currently_processed_id: { $lt: staleProcessIdBefore } }] }
}

export const processJobPartnersForApi = async () => {
  logger.info("début de processJobPartnersForApi")
  const processId: string = new ObjectId().toString()
  const last2Days = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)

  // Ne revendiquer que les documents libres, comme processMissingRomeAndImportToJobPartners : ce
  // job n'est pas réentrant, et sans ce filtre un run concurrent réattribue les documents du run en
  // cours, dont l'import ne matche alors plus rien et se perd sans erreur.
  await getDbCollection("computed_jobs_partners").updateMany(
    {
      partner_label: { $nin: excludedJobPartnersFromApi },
      updated_at: { $gte: last2Days },
      ...buildUnlockedComputedJobPartnersFilter(),
    },
    { $set: { currently_processed_id: processId, errors: [] } }
  )

  const filter = { currently_processed_id: processId }
  let importedIds: ObjectId[] = []
  try {
    await fillComputedJobsPartners({ addedMatchFilter: filter })
    await importFromComputedToJobsPartners(filter, (ids) => {
      importedIds = ids
    })
    await fillLbaUrl()
    await getDbCollection("computed_jobs_partners").deleteMany({ $and: [filter, { validated: true }] })
  } finally {
    // Sur échec, des documents restés revendiqués seraient invisibles au run suivant pendant une
    // heure (cf. STALE_PROCESS_ID_AFTER_MS).
    await getDbCollection("computed_jobs_partners").updateMany(filter, { $set: { currently_processed_id: null } })
  }
  await syncImportedJobsToSearchItems(importedIds)
  logger.info("fin de processJobPartnersForApi")
}

/**
 * Point d'entrée CLI (`yarn cli reprocessJobPartners --filter '{"partner_label":"Hellowork","validated":false}'`)
 * pour relancer la chaîne de traitement sur un périmètre arbitraire sans redéploiement — levier
 * d'incident (offres libérées par le filet de sécurité de la classification, reprise après un
 * traitement nocturne tué). Le filtre est du JSON : pas d'ObjectId possible, cibler par
 * partner_label / partner_job_id / validated / business_error.
 */
export const reprocessJobPartners = async (payload?: { filter?: string }) => {
  const raw = payload?.filter
  if (!raw) {
    throw new Error(`reprocessJobPartners: --filter requis (JSON, ex. '{"partner_label":"Hellowork","validated":false}')`)
  }
  let filter: Filter<IComputedJobsPartners>
  try {
    filter = JSON.parse(raw)
  } catch (err) {
    throw new Error(`reprocessJobPartners: --filter n'est pas un JSON valide (${err instanceof Error ? err.message : String(err)})`)
  }
  if (!filter || typeof filter !== "object" || Array.isArray(filter) || !Object.keys(filter).length) {
    throw new Error("reprocessJobPartners: --filter doit être un objet JSON non vide")
  }
  return processJobPartnersWithFilter(filter)
}

export const PROCESS_WITH_FILTER_RETRY_DELAY_MS = 15 * 60 * 1000

/**
 * Supprime les computed validés après import : sans verrou, un passage entre l'import et l'annulation d'un cycle
 * de journée ferait annuler ces offres. Un partenaire verrouillé n'est pas attendu (job sans tag, il bloquerait
 * le worker `main`) : sa part du filtre est replanifiée, reprise au plus tard à l'expiration du verrou (PARTNER_LOCK_TTL_MS).
 */
export const processJobPartnersWithFilter = async (filter: Filter<IComputedJobsPartners>) => {
  const partnerLabels: string[] = await getDbCollection("computed_jobs_partners").distinct("partner_label", filter)
  if (!partnerLabels.length) {
    logger.info({ filter }, "processJobPartnersWithFilter : aucune offre")
    return
  }
  const importedIds = await withPartnerLocks(
    partnerLabels,
    async (lockedPartnerLabels) => {
      const deferredPartnerLabels = partnerLabels.filter((partnerLabel) => !lockedPartnerLabels.includes(partnerLabel))
      if (deferredPartnerLabels.length) {
        const scheduledFor = new Date(Date.now() + PROCESS_WITH_FILTER_RETRY_DELAY_MS)
        await addJob({
          name: "processJobPartnersWithFilter",
          payload: { $and: [filter, { partner_label: { $in: deferredPartnerLabels } }] },
          queued: true,
          scheduled_for: scheduledFor,
        })
        logger.info({ deferredPartnerLabels, scheduledFor }, "processJobPartnersWithFilter : partenaires verrouillés, reprise replanifiée")
      }
      if (!lockedPartnerLabels.length) return []

      const lockedFilter = { $and: [filter, { partner_label: { $in: lockedPartnerLabels } }] }
      logger.info({ filter: lockedFilter }, "début de processJobPartnersWithFilter")
      let ids: ObjectId[] = []
      await fillComputedJobsPartners({ addedMatchFilter: lockedFilter })
      await importFromComputedToJobsPartners(lockedFilter, (imported) => {
        ids = imported
      })
      await fillLbaUrl({ addedMatchFilter: { partner_label: { $in: lockedPartnerLabels } } })
      await getDbCollection("computed_jobs_partners").deleteMany({ $and: [lockedFilter, { validated: true }] })
      logger.info({ filter: lockedFilter }, "fin de processJobPartnersWithFilter")
      return ids
    },
    { requireAll: false }
  )
  await syncImportedJobsToSearchItems(importedIds)
}
