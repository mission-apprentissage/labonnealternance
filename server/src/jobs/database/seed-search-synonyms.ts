import fs from "fs"
import { ObjectId } from "mongodb"
import path from "path"

import { logger } from "@/common/logger"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"

export const seedSearchSynonyms = async () => {
  // Synonymes servis par les index de recherche, absents en sandbox (cf. createSearchIndexes).
  if (config.env === "sandbox") {
    logger.info("seedSearchSynonyms : ignoré en sandbox")
    return
  }
  const configPath = path.resolve(process.cwd(), "../docs/mongodb/search-synonyms.json")
  const synonymGroups = JSON.parse(fs.readFileSync(configPath, "utf-8")) as Array<{ mappingType: "equivalent"; synonyms: string[] }>

  const docs = synonymGroups.map(({ synonyms }) => ({
    _id: new ObjectId(),
    mappingType: "equivalent" as const,
    synonyms: synonyms.map((s) => s.trim()).filter(Boolean),
    origin: "seed" as const,
  }))

  // Ne remplace QUE les groupes du seed : les groupes issus des recherches utilisateurs
  // (origin "user_queries", insérés par analyzeSearchQueries) doivent survivre au re-seed.
  await getDbCollection("search_synonyms").deleteMany({ origin: { $ne: "user_queries" } })
  await getDbCollection("search_synonyms").insertMany(docs)
  logger.info(`${docs.length} synonymes importés dans search_synonyms`)
}
