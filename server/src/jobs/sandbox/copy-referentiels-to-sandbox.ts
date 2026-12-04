import type { Document } from "mongodb"
import { MongoServerError } from "mongodb"
import type { CollectionName } from "shared/models/models"
import { modelDescriptors } from "shared/models/models"

import { logger } from "@/common/logger"
import { ensureInitialization, getDatabase, READ_OWN_WRITES } from "@/common/utils/mongodb-utils"
import config from "@/config"

// Domaine réservé (RFC 2606) : un RDV pris en sandbox n'atteint jamais un CFA réel.
export const SANDBOX_FAKE_EMAIL = "contact-sandbox@example.org"
export const SANDBOX_FAKE_PHONE = "0601010106"

// Référentiels copiés vers l'instance sandbox (#6070), et leurs champs de contact (cf. obfuscate-collections.ts).
// Ni changelog (copie unique), ni jobs_partners, ni computed_jobs_partners, ni les caches du pipeline des offres (#6078).
export const SANDBOX_COPIED_COLLECTIONS = {
  eligible_trainings_for_appointments: { lieu_formation_email: SANDBOX_FAKE_EMAIL },
  etablissements: { gestionnaire_email: SANDBOX_FAKE_EMAIL },
  formationcatalogues: {
    email: SANDBOX_FAKE_EMAIL,
    etablissement_gestionnaire_courriel: SANDBOX_FAKE_EMAIL,
    etablissement_formateur_courriel: SANDBOX_FAKE_EMAIL,
    num_tel: SANDBOX_FAKE_PHONE,
  },
  referentielromes: {},
  referentieloniseps: {},
  referentiel_engagement_entreprise: {},
} as const satisfies Partial<Record<CollectionName, Record<string, string>>>

type CopiedCollection = keyof typeof SANDBOX_COPIED_COLLECTIONS

const SANDBOX_DB_SUFFIX = "_sandbox"

export const assertSandboxCopyTarget = (target: string | undefined, currentDb: string): string => {
  const name = target?.trim() ?? ""
  if (!name) {
    throw new Error("Copie sandbox refusée : base cible non configurée (LBA_SANDBOX_COPY_TARGET_DB)")
  }
  // Les noms de bases MongoDB ne peuvent différer seulement par la casse.
  if (name.toLowerCase() === currentDb.toLowerCase()) {
    throw new Error(`Copie sandbox refusée : la base cible ${name} est la base de l'application`)
  }
  if (!name.endsWith(SANDBOX_DB_SUFFIX)) {
    throw new Error(`Copie sandbox refusée : la base cible ${name} ne se termine pas par ${SANDBOX_DB_SUFFIX}`)
  }
  return name
}

// Liste blanche des champs de premier niveau du modèle : le validateur de prod n'est qu'en `warn`, un champ
// hors modèle (contact compris) pourrait exister en base sans que la table de masquage le connaisse.
const modelFieldsStage = (collection: CopiedCollection): Document => {
  const shape = (modelDescriptors.find(({ collectionName }) => collectionName === collection)?.zod as { shape?: Record<string, unknown> } | undefined)?.shape
  if (!shape) {
    throw new Error(`Copie sandbox : champs du modèle ${collection} introuvables`)
  }
  return { $project: Object.fromEntries(Object.keys(shape).map((field) => [field, 1])) }
}

// Une valeur vide ferme la formation au RDV : seules les valeurs renseignées sont remplacées.
const maskStage = (fields: Record<string, string>): Document[] => {
  const entries = Object.entries(fields)
  if (entries.length === 0) return []
  return [
    {
      $set: Object.fromEntries(entries.map(([field, fake]) => [field, { $cond: [{ $in: [{ $ifNull: [`$${field}`, null] }, [null, ""]] }, `$${field}`, fake] }])),
    },
  ]
}

type CopyResult = { collection: CopiedCollection; sourceCount: number; targetCount: number; durationMs: number }

// `$out` remplace la collection cible d'un bloc en gardant ses index et son validateur : elle doit avoir été
// créée par le premier démarrage de la sandbox (configureDbSchemaValidation), et indexée, avant la première copie.
export const copyReferentielsToSandbox = async (target: string | undefined = config.mongodb.sandboxCopyTargetDb): Promise<CopyResult[]> => {
  const source = getDatabase()
  const targetName = assertSandboxCopyTarget(target, source.databaseName)
  const targetDb = ensureInitialization().db(targetName)
  const collectionNames = Object.keys(SANDBOX_COPIED_COLLECTIONS) as CopiedCollection[]

  const existing = new Set((await targetDb.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name))
  const missing = collectionNames.filter((name) => !existing.has(name))
  if (missing.length > 0) {
    throw new Error(`Copie sandbox refusée : collections absentes de ${targetName}, à créer par le déploiement de la sandbox : ${missing.join(", ")}`)
  }

  const results: CopyResult[] = []
  const failures: string[] = []
  for (const collection of collectionNames) {
    const start = Date.now()
    try {
      // Une source vide viderait la cible sans erreur.
      const sourceCount = await source.collection(collection).estimatedDocumentCount()
      if (sourceCount === 0) {
        throw new Error("collection source vide")
      }

      await source
        .collection(collection)
        .aggregate([modelFieldsStage(collection), ...maskStage(SANDBOX_COPIED_COLLECTIONS[collection]), { $out: { db: targetName, coll: collection } }], {
          bypassDocumentValidation: true,
          allowDiskUse: true,
        })
        .toArray()

      const result: CopyResult = {
        collection,
        sourceCount,
        targetCount: await targetDb.collection(collection).countDocuments({}, READ_OWN_WRITES),
        durationMs: Date.now() - start,
      }
      results.push(result)
      logger.info(result, "copie sandbox : collection copiée")
    } catch (error) {
      failures.push(collection)
      // Code seul pour une erreur serveur : le message d'un E11000 cite la valeur de la clé en doublon.
      const detail = error instanceof MongoServerError ? { code: error.code, codeName: error.codeName } : { reason: error instanceof Error ? error.message : String(error) }
      logger.error({ collection, ...detail }, "copie sandbox : échec de la collection")
    }
  }

  if (failures.length > 0) {
    throw new Error(`Copie sandbox : échec pour ${failures.join(", ")}`)
  }
  return results
}
