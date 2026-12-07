import { logger } from "@/common/logger"
import { getDbCollection } from "@/common/utils/mongodb-utils"

// Même règle que redactReferer : sur un hôte LBA, valeur de tout paramètre de query dont le nom contient « token ».
// Marqueur figé en littéral : la migration ne doit pas suivre une évolution de REDACTED.
const FILTERED = "[Filtered]"
const LBA_REFERER_WITH_TOKEN = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*labonnealternance[^?]*\?(?:[^#]*&)?[^=&#]*token[^=&#]*=(?!\[Filtered\](?:[&#]|$))/i
const TOKEN_PARAM = "([?&][^=&#]*token[^=&#]*=)[^&#]*"

export const up = async () => {
  // Une seule requête exécutée par MongoDB : le filtre parcourt l'index { referer: 1 } et seuls les documents
  // concernés sont réécrits, sans transiter par Node.
  const { modifiedCount } = await getDbCollection("trafficsources").updateMany(
    { referer: LBA_REFERER_WITH_TOKEN },
    [
      {
        $set: {
          referer: {
            $reduce: {
              input: { $regexFindAll: { input: "$referer", regex: TOKEN_PARAM, options: "i" } },
              initialValue: "$referer",
              in: {
                $replaceOne: {
                  input: "$$value",
                  find: "$$this.match",
                  replacement: { $concat: [{ $arrayElemAt: ["$$this.captures", 0] }, FILTERED] },
                },
              },
            },
          },
        },
      },
    ],
    { bypassDocumentValidation: true }
  )

  logger.info(`redact trafficsources referer token 6169 : ${modifiedCount} referers nettoyés`)
}

// set to false ONLY IF migration does not imply a breaking change (ex: update field value or add index)
export const requireShutdown: boolean = false
