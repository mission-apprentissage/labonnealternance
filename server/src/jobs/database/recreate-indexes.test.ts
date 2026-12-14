import path from "node:path"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { Collection } from "mongodb"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSearchIndexes, getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"
import { recreateIndexes } from "./recreate-indexes"
import { seedSearchSynonyms } from "./seed-search-synonyms"

// Sans mongot en test : les appels de gestion des index de recherche sont interceptés et comptés.
const spySearchIndexCalls = () => ({
  list: vi.spyOn(Collection.prototype, "listSearchIndexes").mockReturnValue({ toArray: async () => [] } as never),
  create: vi.spyOn(Collection.prototype, "createSearchIndex").mockResolvedValue("index"),
  update: vi.spyOn(Collection.prototype, "updateSearchIndex").mockResolvedValue(),
})

describe("index de recherche en sandbox", () => {
  useMongo()

  const originalEnv = config.env

  // seedSearchSynonyms lit son fichier relativement au dossier server, cwd du process en production.
  beforeEach(() => {
    vi.spyOn(process, "cwd").mockReturnValue(path.resolve(import.meta.dirname, "../../.."))
  })

  afterEach(() => {
    config.env = originalEnv
    vi.restoreAllMocks()
  })

  it("createSearchIndexes crée les index de recherche déclarés hors sandbox", async () => {
    config.env = "local"
    const calls = spySearchIndexCalls()

    await createSearchIndexes()

    expect(calls.create).toHaveBeenCalled()
  })

  it("createSearchIndexes ne touche à aucun index de recherche en sandbox", async () => {
    config.env = "sandbox"
    const calls = spySearchIndexCalls()

    await createSearchIndexes()

    expect(calls.list).not.toHaveBeenCalled()
    expect(calls.create).not.toHaveBeenCalled()
    expect(calls.update).not.toHaveBeenCalled()
  })

  it("seedSearchSynonyms importe les synonymes hors sandbox", async () => {
    config.env = "local"

    await seedSearchSynonyms()

    expect(await getDbCollection("search_synonyms").countDocuments()).toBeGreaterThan(0)
  })

  it("seedSearchSynonyms n'écrit rien en sandbox", async () => {
    config.env = "sandbox"

    await seedSearchSynonyms()

    expect(await getDbCollection("search_synonyms").countDocuments()).toBe(0)
  })

  it("recreateIndexes recrée les index classiques en sandbox, sans index de recherche ni synonymes", async () => {
    config.env = "sandbox"
    const calls = spySearchIndexCalls()

    await recreateIndexes({ drop: true })

    const jobsPartnersIndexes = await getDbCollection("jobs_partners").indexes()
    expect(jobsPartnersIndexes.some((index) => Object.values(index.key).includes("2dsphere"))).toBe(true)
    expect(calls.list).not.toHaveBeenCalled()
    expect(calls.create).not.toHaveBeenCalled()
    expect(await getDbCollection("search_synonyms").countDocuments()).toBe(0)
  })
})
