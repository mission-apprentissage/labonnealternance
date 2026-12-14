import { getApiApprentissageTestingToken } from "@tests/utils/jwt.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { useServer } from "@tests/utils/server.test.utils"
import { describe, expect, it, vi } from "vitest"

import * as searchApiV3Service from "@/services/search/search-api-v3.service"

const httpClient = useServer()

const token = await getApiApprentissageTestingToken({
  email: "test@test.fr",
  organisation: "Un super Partenaire",
  habilitations: { "applications:write": false, "appointments:write": false, "jobs:write": false },
})

describe("GET /v3/search", () => {
  useMongo()

  const get = (querystring: string, authorization: string | null = `Bearer ${token}`) =>
    httpClient().inject({ method: "GET", path: `/api/v3/search${querystring}`, headers: authorization ? { authorization } : {} })

  it("refuse un appel sans jeton", async () => {
    const response = await get("?q=boulanger", null)
    expect(response.statusCode).toBe(401)
  })

  it.each([
    ["sans q", ""],
    ["q vide", "?q=%20"],
    ["mode inconnu", "?q=boulanger&mode=emplois_formation"],
    ["niveau hors 3 à 7", "?q=boulanger&level=8"],
    ["page au-delà de 19", "?q=boulanger&page=20"],
    ["plus de 20 résultats par page", "?q=boulanger&hitsPerPage=21"],
    ["latitude sans longitude", "?q=boulanger&latitude=48.85"],
    ["longitude sans latitude", "?q=boulanger&longitude=2.35"],
  ])("répond 400 : %s", async (_label, querystring) => {
    const spy = vi.spyOn(searchApiV3Service, "searchForApiV3")
    try {
      const response = await get(querystring)
      expect.soft(response.statusCode).toBe(400)
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  it("transmet les critères au service, valeurs par défaut comprises", async () => {
    const spy = vi.spyOn(searchApiV3Service, "searchForApiV3").mockResolvedValue({ hits: [], nbHits: 0, page: 1, nbPages: 0 })
    try {
      const response = await get("?q=boulanger&latitude=48.85&longitude=2.35&radius=10&level=4&page=1&hitsPerPage=20")

      expect.soft(response.statusCode).toBe(200)
      expect(response.json()).toEqual({ hits: [], nbHits: 0, page: 1, nbPages: 0 })
      expect(spy).toHaveBeenCalledWith({ q: "boulanger", mode: "emplois", latitude: 48.85, longitude: 2.35, radius: 10, level: "4", page: 1, hitsPerPage: 20 })
    } finally {
      spy.mockRestore()
    }
  })
})
