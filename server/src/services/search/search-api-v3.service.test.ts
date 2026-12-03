import { useMongo } from "@tests/utils/mongo.test.utils"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import { NIVEAU_DIPLOME_LABEL } from "shared/constants/recruteur"
import { generateSearchItemFixture } from "shared/fixtures/search-items.fixture"
import { NIVEAUX_DIPLOMES_EUROPEENS } from "shared/models/jobs-partners.model"
import { zSearchApiV3Hit } from "shared/routes/v3/search/search.routes.v3"
import { beforeAll, describe, expect, it, vi } from "vitest"

import * as mongodbUtils from "@/common/utils/mongodb-utils"
import { createSearchIndexes, getDbCollection } from "@/common/utils/mongodb-utils"
import config from "@/config"
import { searchItems } from "./search.service"
import { searchForApiV3 } from "./search-api-v3.service"
import { convertFormationNiveauDiplome, getSearchCorpusCollection } from "./search-items.service"

type Pipeline = Array<Record<string, any>>

// Capture les pipelines envoyés à mongot (même principe que mockSearchAggregations, search.service.test.ts).
function captureSearchPipelines(rows: object[]) {
  const pipelines: Array<{ collection: string; pipeline: Pipeline }> = []
  const spy = vi.spyOn(mongodbUtils, "getDbCollection").mockImplementation(
    (collection) =>
      ({
        aggregate: (pipeline: Pipeline) => {
          pipelines.push({ collection, pipeline })
          const [{ $search, $searchMeta }] = pipeline
          if ($search) return { toArray: async () => rows }
          if ($searchMeta?.facet) return { toArray: async () => [{ facet: {} }] }
          return { toArray: async () => [{ count: { total: 0 } }] }
        },
      }) as never
  )
  const searchStage = () => pipelines.find(({ pipeline: [stage] }) => stage.$search)!
  return { spy, pipelines, searchStage }
}

const row = (data: Parameters<typeof generateSearchItemFixture>[0], total = 1) => ({ ...generateSearchItemFixture(data), highlights: [], _meta: { count: { total } } })

const MULTICAST_CLAUSE = { equals: { path: "is_multicast", value: true } }
const OFFERS_ONLY_CLAUSE = { equals: { path: "is_algo_company", value: false } }

const baseQuery = { q: "boulanger", radius: 30, page: 0, hitsPerPage: 20 }

describe("searchForApiV3 — requête envoyée au moteur", () => {
  it("en mode emplois, filtre sur les offres diffusables, hors entreprises à contacter, pour la recherche comme pour les comptages", async () => {
    const { spy, pipelines, searchStage } = captureSearchPipelines([])
    try {
      await searchForApiV3({ ...baseQuery, mode: "emplois", page: 1 })
    } finally {
      spy.mockRestore()
    }

    expect(searchStage().collection).toBe("search_jobs")
    expect(searchStage().pipeline[0].$search.compound.filter).toEqual(expect.arrayContaining([MULTICAST_CLAUSE, OFFERS_ONLY_CLAUSE]))
    const counts = pipelines.filter(({ pipeline: [stage] }) => stage.$searchMeta?.compound)
    expect(counts.length).toBeGreaterThan(0)
    for (const { pipeline } of counts) {
      expect(pipeline[0].$searchMeta.compound.filter).toEqual(expect.arrayContaining([MULTICAST_CLAUSE]))
    }
  })

  it("en mode formations, n'ajoute aucun filtre de diffusion", async () => {
    const { spy, searchStage } = captureSearchPipelines([])
    try {
      await searchForApiV3({ ...baseQuery, mode: "formations" })
    } finally {
      spy.mockRestore()
    }

    expect(searchStage().collection).toBe("search_trainings")
    const filter = JSON.stringify(searchStage().pipeline[0].$search.compound.filter)
    expect(filter).not.toContain("is_multicast")
    expect(filter).not.toContain("is_algo_company")
  })

  it("convertit le niveau européen en libellé du corpus", async () => {
    const { spy, searchStage } = captureSearchPipelines([])
    try {
      await searchForApiV3({ ...baseQuery, mode: "emplois", level: "5" })
    } finally {
      spy.mockRestore()
    }

    expect(searchStage().pipeline[0].$search.compound.filter).toEqual(expect.arrayContaining([{ in: { path: "level", value: ["BTS, DEUST (Bac+2)", "", "Indifférent"] } }]))
  })

  // Les libellés des formations sont écrits par convertFormationNiveauDiplome : un écart entre les deux
  // tables ferait sortir de la recherche toutes les formations du niveau demandé.
  it.each(NIVEAUX_DIPLOMES_EUROPEENS.map(({ value }) => value))("le libellé du niveau %s est celui indexé pour les formations", (level) => {
    const niveauCatalogue = { "3": "3 (CAP...)", "4": "4 (BAC...)", "5": "5 (BTS, DEUST...)", "6": "6 (Licence, BUT...)", "7": "7 (Master, titre ingénieur...)" }[level]
    expect(NIVEAU_DIPLOME_LABEL[level]).toBe(convertFormationNiveauDiplome(niveauCatalogue))
  })
})

describe("searchForApiV3 — résultats seuls", () => {
  const run = async <T>(rows: object[], call: () => Promise<T>) => {
    const { spy, pipelines } = captureSearchPipelines(rows)
    try {
      return { result: await call(), aggregations: pipelines.length }
    } finally {
      spy.mockRestore()
    }
  }

  it("ne lance ni facettes ni compteurs de chips : une agrégation en page 0, plus le comptage au-delà", async () => {
    const site = await run([], () => searchItems({ ...baseQuery, mode: "emplois" }))
    const page0 = await run([], () => searchForApiV3({ ...baseQuery, mode: "emplois" }))
    const page1 = await run([], () => searchForApiV3({ ...baseQuery, mode: "emplois", page: 1 }))

    expect(site.aggregations).toBeGreaterThan(2)
    expect(page0.aggregations).toBe(1)
    expect(page1.aggregations).toBe(2)
  })

  it("garde l'ordre du moteur en page 0, sans remonter les offres à candidature simplifiée", async () => {
    const rows = ["a", "b", "c", "d"].map((url_id) => row({ url_id, sub_type: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES, smart_apply: url_id === "c" || url_id === "d" }))

    const site = await run(rows, () => searchItems({ ...baseQuery, mode: "emplois" }))
    const api = await run(rows, () => searchForApiV3({ ...baseQuery, mode: "emplois" }))

    expect(site.result.hits.map((hit) => hit.url_id)).toEqual(["c", "d", "a", "b"])
    expect(api.result.hits.map((hit) => hit.url_id)).toEqual(["a", "b", "c", "d"])
  })

  it("plafonne nbPages à 20", async () => {
    const { result } = await run([row({ sub_type: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES }, 1000)], () => searchForApiV3({ ...baseQuery, mode: "emplois", hitsPerPage: 20 }))

    expect(result).toMatchObject({ nbHits: 1000, nbPages: 20 })
  })
})

describe("searchForApiV3 — réponse", () => {
  it("ne renvoie que les champs du contrat, avec le lien vers la fiche", async () => {
    const offre = row({
      url_id: "6687165396d52b5e01b40954",
      sub_type: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES,
      title: "Boulanger H/F",
      organization_name: "",
      level: "",
      activity_sector: null,
    })
    const { spy } = captureSearchPipelines([offre])
    let result: Awaited<ReturnType<typeof searchForApiV3>>
    try {
      result = await searchForApiV3({ ...baseQuery, mode: "emplois" })
    } finally {
      spy.mockRestore()
    }

    expect(result.hits).toEqual([
      {
        url_id: "6687165396d52b5e01b40954",
        lba_url: `${config.publicUrl}/emploi/offres_emploi_partenaires/6687165396d52b5e01b40954/boulanger-h-f`,
        title: "Boulanger H/F",
        description: offre.description,
        address: offre.address,
        organization_name: null,
        contract_type: ["Apprentissage"],
        level: null,
        activity_sector: null,
        start_date: null,
        publication_date: offre.publication_date,
        distance: null,
      },
    ])
    expect(zSearchApiV3Hit.strict().safeParse(result.hits[0]).success).toBe(true)
  })

  it("construit le lien d'une formation vers sa fiche formation", async () => {
    const { spy } = captureSearchPipelines([row({ url_id: "088281P01313885594860007#L01", type: "formation", sub_type: LBA_ITEM_TYPE.FORMATION, title: "BTS Commerce" })])
    let result: Awaited<ReturnType<typeof searchForApiV3>>
    try {
      result = await searchForApiV3({ ...baseQuery, mode: "formations" })
    } finally {
      spy.mockRestore()
    }

    expect(result.hits[0].lba_url).toBe(`${config.publicUrl}/formation/088281P01313885594860007%23L01/bts-commerce`)
  })
})

/**
 * Exécution réelle contre mongot, gated comme search-result.test.ts :
 *   SEARCH_RELEVANCE_TESTS=true yarn test server/src/services/search/search-api-v3.service.test.ts
 */
const RUN_MONGOT = process.env.SEARCH_RELEVANCE_TESTS === "true"

const MONGOT_CORPUS = [
  generateSearchItemFixture({ url_id: "diffusable", sub_type: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES, title: "Boulanger", is_multicast: true }),
  generateSearchItemFixture({ url_id: "non-diffusable", sub_type: LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES, title: "Boulanger", is_multicast: false }),
  // Item indexé avant l'ajout du champ (backfill pas encore passé).
  generateSearchItemFixture({ url_id: "sans-champ", sub_type: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA, title: "Boulanger" }),
  generateSearchItemFixture({
    url_id: "12345678901234",
    sub_type: LBA_ITEM_TYPE.RECRUTEURS_LBA,
    title: "Boulangerie Dupont",
    rome_labels: ["Boulangerie - viennoiserie"],
    is_algo_company: true,
    is_multicast: true,
  }),
  generateSearchItemFixture({ url_id: "formation-boulanger", type: "formation", sub_type: LBA_ITEM_TYPE.FORMATION, title: "CAP Boulanger", is_multicast: null }),
]

async function seedMongotCorpus() {
  for (const doc of MONGOT_CORPUS) await getDbCollection(getSearchCorpusCollection(doc)).insertOne(doc)
}

async function waitForIndexedJobs(expected: number, timeoutMs = 120_000) {
  const start = Date.now()
  for (;;) {
    try {
      const [jobs] = await getDbCollection("search_jobs")
        .aggregate<{ count?: { total?: number } }>([{ $searchMeta: { index: "search_jobs_index", exists: { path: "type" }, count: { type: "total" } } }])
        .toArray()
      if ((jobs?.count?.total ?? 0) >= expected) return
    } catch {
      // index pas encore créé côté mongot
    }
    if (Date.now() - start > timeoutMs) throw new Error(`mongot n'a pas indexé les ${expected} offres en ${timeoutMs}ms`)
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
}

describe.runIf(RUN_MONGOT)("searchForApiV3 — contre mongot", () => {
  useMongo(seedMongotCorpus, "beforeAll")

  beforeAll(async () => {
    await createSearchIndexes()
    await waitForIndexedJobs(MONGOT_CORPUS.filter((doc) => getSearchCorpusCollection(doc) === "search_jobs").length)
  }, 150_000)

  it("en mode emplois, ne renvoie que l'offre diffusable", async () => {
    const result = await searchForApiV3({ ...baseQuery, mode: "emplois" })

    expect(result.hits.map((hit) => hit.url_id)).toEqual(["diffusable"])
    expect(result.nbHits).toBe(1)
  })

  it("sans filtre de diffusion, le même texte trouve les offres écartées", async () => {
    const { searchItems } = await import("./search.service")
    const result = await searchItems({ ...baseQuery, mode: "emplois", hitsPerPage: 20 })

    expect(result.hits.map((hit) => hit.url_id).sort()).toEqual(["12345678901234", "diffusable", "non-diffusable", "sans-champ"])
  })

  it("en mode formations, renvoie les formations", async () => {
    const result = await searchForApiV3({ ...baseQuery, mode: "formations" })

    expect(result.hits.map((hit) => hit.url_id)).toEqual(["formation-boulanger"])
  })
})
