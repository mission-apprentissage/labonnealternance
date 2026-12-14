import { addJob } from "job-processor"

import { logger } from "@/common/logger"
import { createSearchIndexes } from "@/common/utils/mongodb-utils"

/**
 * Filtre de diffusion de `/v3/search` (#5985) : les corpus d'offres portent `is_multicast`, indexé en
 * `boolean`. Comme pour `opco` (cf. 20261009120000-search-items-opco) : définition des index Atlas
 * Search mise à jour ici, peuplement des items existants mis en file. D'ici la fin du job, le mode
 * emplois de `/v3/search` ne renvoie rien, un `equals` sur un champ absent ne matchant rien.
 */
export const up = async () => {
  logger.info("search_jobs / search_jobs_with_training / search_trainings : mise à jour des index Atlas Search (is_multicast)")
  await createSearchIndexes()

  logger.info("mise en file de fillSearchItemsCollection pour peupler is_multicast")
  await addJob({ name: "fillSearchItemsCollection", queued: true, payload: {} })
}
