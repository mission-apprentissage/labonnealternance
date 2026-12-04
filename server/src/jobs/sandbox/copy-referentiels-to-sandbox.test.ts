import { useMongo } from "@tests/utils/mongo.test.utils"
import type { Db } from "mongodb"
import { ObjectId } from "mongodb"
import { modelDescriptors } from "shared/models/models"
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { ensureInitialization, getDatabase } from "@/common/utils/mongodb-utils"
import config from "@/config"
import { assertSandboxCopyTarget, copyReferentielsToSandbox, SANDBOX_COPIED_COLLECTIONS, SANDBOX_FAKE_EMAIL, SANDBOX_FAKE_PHONE } from "./copy-referentiels-to-sandbox"

const loggerMock = vi.hoisted(() => ({ trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }))
vi.mock("@/common/logger", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/common/logger")>()), logger: loggerMock }))

const REAL_EMAIL = "cfa-reel@domaine-cfa.fr"
const REAL_PHONE = "0123456789"

describe("assertSandboxCopyTarget", () => {
  it.each([
    ["non configurée", undefined],
    ["vide", ""],
    ["blancs seuls", "   "],
  ])("refuse une base cible %s", (_label, target) => {
    expect(() => assertSandboxCopyTarget(target, "labonnealternance")).toThrow(/non configurée/)
  })

  it.each([
    ["identique", "labonnealternance", "labonnealternance"],
    ["identique à la casse près", "LabonneAlternance", "labonnealternance"],
    ["identique, base courante suffixée _sandbox", "lba_sandbox", "lba_sandbox"],
    ["identique avec des blancs autour", " lba_sandbox ", "lba_sandbox"],
  ])("refuse la base de l'application comme cible (%s)", (_label, target, current) => {
    expect(() => assertSandboxCopyTarget(target, current)).toThrow(/base de l'application/)
  })

  it.each(["labonnealternance_recette", "lba-sandbox", "sandbox", "lba_sandbox_old"])("refuse une cible sans le suffixe _sandbox : %s", (target) => {
    expect(() => assertSandboxCopyTarget(target, "labonnealternance")).toThrow(/_sandbox/)
  })

  it("accepte une base distincte suffixée _sandbox", () => {
    expect(assertSandboxCopyTarget(" lba_sandbox ", "labonnealternance")).toBe("lba_sandbox")
  })
})

describe("champs de contact des collections copiées", () => {
  // Champs de contact volontairement copiés en clair, avec leur raison.
  const NOT_MASKED: Record<string, string> = {
    is_lieu_formation_email_customized: "booléen, sans contact",
  }
  const CONTACT_KEY = /mail|courriel|phone|mobile|portable|fax|contact|(^|_)tel(_|$)/i

  const unwrap = (schema: z.ZodType): z.ZodType => {
    if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable || schema instanceof z.ZodDefault) return unwrap(schema.unwrap() as z.ZodType)
    if (schema instanceof z.ZodArray) return unwrap(schema.element as z.ZodType)
    return schema
  }
  const contactPaths = (schema: z.ZodType, prefix = ""): string[] => {
    const inner = unwrap(schema)
    if (!(inner instanceof z.ZodObject)) return []
    return Object.entries(inner.shape as Record<string, z.ZodType>).flatMap(([key, child]) => {
      const path = prefix ? `${prefix}.${key}` : key
      return [...(CONTACT_KEY.test(key) ? [path] : []), ...contactPaths(child, path)]
    })
  }

  it.each(Object.entries(SANDBOX_COPIED_COLLECTIONS))("masque chaque champ de contact du modèle %s", (collection, masked) => {
    const descriptor = modelDescriptors.find(({ collectionName }) => collectionName === collection)
    expect(descriptor, `modèle ${collection} introuvable`).toBeDefined()
    const paths = contactPaths(descriptor!.zod as z.ZodType)
    expect(paths.filter((path) => !(path in masked) && !(path in NOT_MASKED))).toEqual([])
  })

  it("trouve le champ de contact d'un modèle connu (le parcours n'est pas vide)", () => {
    const descriptor = modelDescriptors.find(({ collectionName }) => collectionName === "formationcatalogues")
    expect(contactPaths(descriptor!.zod as z.ZodType)).toEqual(expect.arrayContaining(["email", "num_tel", "etablissement_gestionnaire_courriel"]))
  })
})

describe("copyReferentielsToSandbox", () => {
  useMongo()

  let targetName: string
  let target: Db
  const originalTarget = config.mongodb.sandboxCopyTargetDb
  // Un document par collection source : la copie refuse une source vide.
  const PLACEHOLDER_ID = new ObjectId()

  const createTargetCollections = async () => {
    await target.dropDatabase()
    for (const name of Object.keys(SANDBOX_COPIED_COLLECTIONS)) {
      await target.createCollection(name)
    }
  }

  beforeEach(async () => {
    targetName = `${getDatabase().databaseName}_sandbox`
    target = ensureInitialization().db(targetName)
    config.mongodb.sandboxCopyTargetDb = targetName
    await createTargetCollections()
    for (const name of Object.keys(SANDBOX_COPIED_COLLECTIONS)) {
      await getDatabase().collection(name).insertOne({ _id: PLACEHOLDER_ID }, { bypassDocumentValidation: true })
    }
    vi.clearAllMocks()
  })

  afterEach(() => {
    config.mongodb.sandboxCopyTargetDb = originalTarget
  })

  // Hors du préfixe des bases de test : le teardown global ne la supprime pas.
  afterAll(async () => {
    await target?.dropDatabase()
  })

  const insertSource = async (collection: string, docs: Record<string, unknown>[]) =>
    getDatabase()
      .collection(collection)
      .insertMany(
        docs.map((doc) => ({ _id: new ObjectId(), ...doc })),
        { bypassDocumentValidation: true }
      )

  const findTarget = async (collection: string) =>
    target
      .collection(collection)
      .find({ _id: { $ne: PLACEHOLDER_ID } }, { readPreference: "primary" })
      .toArray()

  it("refuse d'écrire dans la base de l'application, sans rien modifier", async () => {
    await insertSource("eligible_trainings_for_appointments", [{ cle_ministere_educatif: "ouverte", lieu_formation_email: REAL_EMAIL }])

    await expect(copyReferentielsToSandbox(getDatabase().databaseName)).rejects.toThrow(/base de l'application/)

    const docs = await getDatabase()
      .collection("eligible_trainings_for_appointments")
      .find({ _id: { $ne: PLACEHOLDER_ID } })
      .toArray()
    expect(docs.map(({ lieu_formation_email }) => lieu_formation_email)).toEqual([REAL_EMAIL])
  })

  it("refuse de copier quand la base cible n'est pas configurée", async () => {
    config.mongodb.sandboxCopyTargetDb = undefined
    await insertSource("referentielromes", [{ rome: { code_rome: "A1101" } }])

    await expect(copyReferentielsToSandbox()).rejects.toThrow(/non configurée/)
    expect(await findTarget("referentielromes")).toEqual([])
  })

  it("refuse de copier dans une base que le déploiement de la sandbox n'a pas initialisée, sans rien écrire", async () => {
    await target.dropCollection("referentiel_engagement_entreprise")
    await insertSource("referentielromes", [{ rome: { code_rome: "A1101" } }])

    await expect(copyReferentielsToSandbox()).rejects.toThrow(/referentiel_engagement_entreprise/)
    expect(await findTarget("referentielromes")).toEqual([])
  })

  it("masque les emails renseignés et laisse fermées les formations sans email", async () => {
    await insertSource("eligible_trainings_for_appointments", [
      { cle_ministere_educatif: "renseigne", lieu_formation_email: REAL_EMAIL },
      { cle_ministere_educatif: "null", lieu_formation_email: null },
      { cle_ministere_educatif: "vide", lieu_formation_email: "" },
      { cle_ministere_educatif: "absent" },
    ])

    await copyReferentielsToSandbox()

    const byKey = Object.fromEntries((await findTarget("eligible_trainings_for_appointments")).map((doc) => [doc.cle_ministere_educatif, doc]))
    expect(byKey.renseigne.lieu_formation_email).toBe(SANDBOX_FAKE_EMAIL)
    expect(byKey.null.lieu_formation_email).toBeNull()
    expect(byKey.vide.lieu_formation_email).toBe("")
    expect(byKey.absent).not.toHaveProperty("lieu_formation_email")

    const open = { lieu_formation_email: { $nin: [null, ""] } }
    expect(await target.collection("eligible_trainings_for_appointments").countDocuments(open)).toBe(
      await getDatabase().collection("eligible_trainings_for_appointments").countDocuments(open)
    )
  })

  it("masque chaque champ de contact des formations et des établissements, seulement s'il est renseigné", async () => {
    await insertSource("formationcatalogues", [
      { cle_ministere_educatif: "complet", email: REAL_EMAIL, etablissement_gestionnaire_courriel: REAL_EMAIL, etablissement_formateur_courriel: REAL_EMAIL, num_tel: REAL_PHONE },
      { cle_ministere_educatif: "vide", email: "", etablissement_gestionnaire_courriel: null, num_tel: null },
    ])
    await insertSource("etablissements", [
      { formateur_siret: "renseigne", gestionnaire_email: REAL_EMAIL },
      { formateur_siret: "vide", gestionnaire_email: "" },
    ])

    await copyReferentielsToSandbox()

    const formations = Object.fromEntries((await findTarget("formationcatalogues")).map((doc) => [doc.cle_ministere_educatif, doc]))
    expect(formations.complet).toMatchObject({
      email: SANDBOX_FAKE_EMAIL,
      etablissement_gestionnaire_courriel: SANDBOX_FAKE_EMAIL,
      etablissement_formateur_courriel: SANDBOX_FAKE_EMAIL,
      num_tel: SANDBOX_FAKE_PHONE,
    })
    expect(formations.vide).toMatchObject({ email: "", etablissement_gestionnaire_courriel: null, num_tel: null })
    expect(formations.vide).not.toHaveProperty("etablissement_formateur_courriel")

    const etablissements = Object.fromEntries((await findTarget("etablissements")).map((doc) => [doc.formateur_siret, doc]))
    expect(etablissements.renseigne.gestionnaire_email).toBe(SANDBOX_FAKE_EMAIL)
    expect(etablissements.vide.gestionnaire_email).toBe("")
  })

  it("remplace le contenu de la cible en gardant ses index et son validateur, malgré des documents hors schéma", async () => {
    await target.dropCollection("referentielromes")
    await target.createCollection("referentielromes", { validator: { $jsonSchema: { required: ["champ_obligatoire"] } }, validationLevel: "strict", validationAction: "error" })
    await target.collection("referentielromes").createIndex({ "rome.code_rome": 1 }, { name: "index_sandbox" })
    await target.collection("referentielromes").insertOne({ _id: new ObjectId(), champ_obligatoire: true, perime: true })
    await insertSource("referentielromes", [{ rome: { code_rome: "A1101" } }, { rome: { code_rome: "B2202" } }])

    await copyReferentielsToSandbox()

    const docs = await findTarget("referentielromes")
    expect(docs.map(({ rome }) => rome.code_rome).sort()).toEqual(["A1101", "B2202"])
    const indexes = await target.collection("referentielromes").indexes()
    expect(indexes.map(({ name }) => name)).toContain("index_sandbox")
    const [info] = await target.listCollections({ name: "referentielromes" }).toArray()
    expect((info as { options?: { validator?: unknown } }).options?.validator).toEqual({ $jsonSchema: { required: ["champ_obligatoire"] } })
  })

  it("copie les référentiels sans contact à l'identique", async () => {
    const onisep = { _id: new ObjectId(), id_action_ideo2: "AF.1", cle_ministere_educatif: "cle" }
    const engagement = { _id: new ObjectId(), siret: "11111111111111", engagement: "handicap", sources: ["lba"] }
    await getDatabase().collection("referentieloniseps").insertOne(onisep, { bypassDocumentValidation: true })
    await getDatabase().collection("referentiel_engagement_entreprise").insertOne(engagement, { bypassDocumentValidation: true })

    const results = await copyReferentielsToSandbox()

    expect(await findTarget("referentieloniseps")).toEqual([onisep])
    expect(await findTarget("referentiel_engagement_entreprise")).toEqual([engagement])
    expect(results.map(({ collection }) => collection).sort()).toEqual(Object.keys(SANDBOX_COPIED_COLLECTIONS).sort())
  })

  it("ne copie pas les champs absents du modèle", async () => {
    await insertSource("eligible_trainings_for_appointments", [{ cle_ministere_educatif: "hors-modele", lieu_formation_email: "", contact_hors_modele: REAL_EMAIL }])

    await copyReferentielsToSandbox()

    const [doc] = await findTarget("eligible_trainings_for_appointments")
    expect(doc).toMatchObject({ cle_ministere_educatif: "hors-modele", lieu_formation_email: "" })
    expect(doc).not.toHaveProperty("contact_hors_modele")
  })

  it("refuse de vider une collection cible quand sa source est vide, et copie les autres", async () => {
    const { error } = loggerMock
    await getDatabase().collection("referentieloniseps").deleteMany({})
    const existing = { _id: new ObjectId(), id_action_ideo2: "AF.1", cle_ministere_educatif: "cle" }
    await target.collection("referentieloniseps").insertOne(existing)
    await insertSource("referentielromes", [{ rome: { code_rome: "A1101" } }])

    await expect(copyReferentielsToSandbox()).rejects.toThrow(/échec pour referentieloniseps$/)

    expect(await findTarget("referentieloniseps")).toEqual([existing])
    expect(await findTarget("referentielromes")).toHaveLength(1)
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ collection: "referentieloniseps", reason: "collection source vide" }), expect.any(String))
  })

  it("copie les autres collections quand l'une échoue, puis échoue sans citer de valeur", async () => {
    const { error } = loggerMock
    // Index unique propre à la cible : la source accepte les deux documents, $out les refuse.
    await target.collection("referentiel_engagement_entreprise").createIndex({ engagement: 1 }, { unique: true })
    await insertSource("referentiel_engagement_entreprise", [
      { siret: "22222222222221", engagement: "valeur-en-doublon" },
      { siret: "22222222222222", engagement: "valeur-en-doublon" },
    ])
    await insertSource("referentielromes", [{ rome: { code_rome: "A1101" } }])

    await expect(copyReferentielsToSandbox()).rejects.toThrow(/échec pour referentiel_engagement_entreprise$/)

    expect(await findTarget("referentielromes")).toHaveLength(1)
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ collection: "referentiel_engagement_entreprise", code: 11000 }), expect.any(String))
    expect(JSON.stringify(error.mock.calls)).not.toContain("valeur-en-doublon")
  })

  it("ne journalise aucun contact", async () => {
    const { info, error } = loggerMock
    await insertSource("eligible_trainings_for_appointments", [{ cle_ministere_educatif: "renseigne", lieu_formation_email: REAL_EMAIL }])
    await insertSource("formationcatalogues", [{ cle_ministere_educatif: "renseigne", email: REAL_EMAIL, num_tel: REAL_PHONE }])

    await copyReferentielsToSandbox()

    const logged = JSON.stringify([...info.mock.calls, ...error.mock.calls])
    expect(info).toHaveBeenCalled()
    expect(logged).not.toContain(REAL_EMAIL)
    expect(logged).not.toContain(REAL_PHONE)
  })
})
