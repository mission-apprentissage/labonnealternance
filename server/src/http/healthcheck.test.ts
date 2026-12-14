import { useMongo } from "@tests/utils/mongo.test.utils"
import { useServer } from "@tests/utils/server.test.utils"
import { describe, expect, it } from "vitest"
import config from "@/config"
import { setupJobProcessor } from "@/jobs/jobs"

describe("healthcheckRoutes", () => {
  useMongo()
  const httpClient = useServer()
  it("Vérifie que le server fonctionne", async () => {
    await setupJobProcessor()
    const response = await httpClient().inject({ method: "GET", path: "/api" })

    expect.soft(response.statusCode).toEqual(200)
    const json = JSON.parse(response.body)
    expect.soft(json).toMatchObject({
      commitHash: "hash-test",
      name: "La bonne alternance",
      version: config.version,
      env: "local",
      mongo: true,
    })
  })

  it("répond en sandbox, environnement compris dans le schéma de réponse", async () => {
    const originalEnv = config.env
    config.env = "sandbox"
    try {
      const response = await httpClient().inject({ method: "GET", path: "/api/healthcheck" })
      expect.soft(response.statusCode).toEqual(200)
      expect.soft(JSON.parse(response.body)).toMatchObject({ env: "sandbox" })
    } finally {
      config.env = originalEnv
    }
  })
})
