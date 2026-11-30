import { logger } from "@/common/logger"
import { upsertSecteursLot1 } from "@/migrations/20261116120000-seo-secteurs-lot1"

/**
 * Retours de relecture sur la page informatique (#6007) : le contenu de `seo_secteurs` est réécrit pour les environnements
 * où la migration du lot 1 est déjà passée (une migration ne se rejoue pas). Les champs calculés sont conservés.
 */
export const up = async () => {
  const count = await upsertSecteursLot1()
  logger.info(`seo-secteurs-lot1-retours-relecture : ${count} pages secteur mises à jour`)
}

// set to false ONLY IF migration does not imply a breaking change (ex: update field value or add index)
export const requireShutdown: boolean = false
