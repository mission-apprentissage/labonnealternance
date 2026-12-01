import { logger } from "@/common/logger"
import { getDbCollection } from "@/common/utils/mongodb-utils"

/**
 * Le salaire des pages diplôme est porté par l'ui (diplomeData, sinon fourchette légale calculée depuis le SMIC) :
 * le champ kpis.salaire est retiré de la base (#5953).
 */
export const up = async () => {
  const { modifiedCount } = await getDbCollection("seo_diplomes").updateMany(
    { "kpis.salaire": { $exists: true } },
    { $unset: { "kpis.salaire": "" }, $set: { updated_at: new Date() } },
    { bypassDocumentValidation: true }
  )

  logger.info(`unset salaire seo diplomes 5953 : ${modifiedCount} pages diplôme mises à jour`)
}

// set to false ONLY IF migration does not imply a breaking change (ex: update field value or add index)
export const requireShutdown: boolean = false
