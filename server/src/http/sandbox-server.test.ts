import { getApiApprentissageTestingToken, getApiApprentissageTestingTokenFromInvalidPrivateKey } from "@tests/utils/jwt.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { useServer } from "@tests/utils/server.test.utils"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import config from "@/config"
import type { Server } from "./fastify-app"
import { createFastifyApp } from "./fastify-app"
import { assertSandboxEnv, bindSandbox, bindSandboxServer } from "./sandbox-server"

type Method = "GET" | "POST"

const habilitations = { "applications:write": true, "appointments:write": true, "jobs:write": true }
// L'instance sandbox n'accepte que les tokens sandbox (cf. isTokenEnvAccepted).
const validToken = await getApiApprentissageTestingToken({ email: "test@test.fr", organisation: "parcoursup", habilitations, env: "sandbox" })
const invalidToken = await getApiApprentissageTestingTokenFromInvalidPrivateKey({ email: "test@test.fr", organisation: "parcoursup", habilitations })

describe("assertSandboxEnv", () => {
  it("accepte LBA_ENV=sandbox", () => {
    expect(() => assertSandboxEnv("sandbox")).not.toThrow()
  })

  it.each(["local", "recette", "pentest", "preview", "production"])("refuse LBA_ENV=%s", (env) => {
    expect(() => assertSandboxEnv(env)).toThrow("LBA_ENV=sandbox")
  })

  it("lit config.env par défaut (local en test)", () => {
    expect(() => assertSandboxEnv()).toThrow("LBA_ENV=local")
  })
})

describe("routes enregistrées", () => {
  it("se limitent au healthcheck, aux controllers de l'API Apprentissage et aux pages d'aperçu", async () => {
    const app = createFastifyApp()
    const routes: string[] = []
    app.addHook("onRoute", ({ method, url }) => {
      for (const m of Array.isArray(method) ? method : [method]) {
        if (m !== "HEAD" && m !== "OPTIONS") routes.push(`${m} ${url}`)
      }
    })
    await bindSandbox(app)
    await app.ready()
    await app.close()

    expect(routes.toSorted()).toEqual(
      [
        "GET /api",
        "GET /api/healthcheck",
        "GET /api/livez",
        "POST /api/v3/jobs",
        "PUT /api/v3/jobs/:id",
        "GET /api/v3/jobs/search",
        "POST /api/v3/jobs/multi-partner",
        "POST /api/v4/jobs/multi-partner",
        "POST /api/v4/jobs/multi-partner/bulk",
        "GET /api/v3/jobs/:id",
        "GET /api/v3/jobs/:id/publishing-informations",
        "POST /api/v2/application",
        "POST /api/v2/appointment",
        "GET /api/v2/appointment/links",
        "GET /emploi/:type/:id",
        "GET /emploi/:type/:id/*",
        "GET /rdva",
        "GET /recherche",
        // Exclues, déclarées avec le gestionnaire 404 (cf. SANDBOX_EXCLUDED_ROUTES)
        "POST /api/v2/_private/application",
        "POST /api/v3/jobs/:id/stats/:eventType",
        "POST /api/v3/jobs/stats/search_view",
        "GET /api/v3/jobs/export",
      ].toSorted()
    )
  })
})

describe("requêtes", () => {
  useMongo()
  const mainServer = useServer()
  let sandbox: Server
  let originalEnv: typeof config.env

  beforeAll(async () => {
    originalEnv = config.env
    config.env = "sandbox"
    sandbox = await bindSandboxServer()
  })

  afterAll(async () => {
    await sandbox?.close()
    config.env = originalEnv
  })

  // /livez plutôt que /healthcheck : setupJobProcessor pose un état global que healthcheck.test.ts initialise déjà.
  it("répond au healthcheck sans dépendre du job processor", async () => {
    const response = await sandbox.inject({ method: "GET", path: "/api/livez" })
    expect.soft(response.statusCode).toBe(200)
    expect.soft(response.json()).toMatchObject({ name: "La bonne alternance", mongo: true })
  })

  // Chaque route existe sur le serveur principal : un 404 sandbox ne vient pas d'un chemin mal écrit.
  it.each<{ method: Method; route: string; path: string }>([
    { method: "GET", route: "/api/v1/search", path: "/api/v1/search?q=boulanger" },
    { method: "GET", route: "/api/v1/search/suggest", path: "/api/v1/search/suggest?q=boulanger" },
    { method: "GET", route: "/api/v3/search", path: "/api/v3/search" },
    { method: "GET", route: "/api/_private/seo/ville/:ville", path: "/api/_private/seo/ville/paris" },
    { method: "GET", route: "/api/admin/formations", path: "/api/admin/formations" },
    { method: "POST", route: "/api/login/magiclink", path: "/api/login/magiclink" },
  ])("$method $route répond 404", async ({ method, route, path }) => {
    expect.soft(mainServer().hasRoute({ method, url: route })).toBe(true)
    expect.soft(sandbox.hasRoute({ method, url: route })).toBe(false)

    const response = await sandbox.inject({ method, path, headers: { authorization: `Bearer ${validToken}` } })
    const unknownRoute = await mainServer().inject({ method, path: "/api/route-inexistante" })
    expect.soft(response.statusCode).toBe(404)
    expect.soft(response.json()).toEqual(unknownRoute.json())
  })

  it.each<{ method: Method; path: string }>([
    { method: "POST", path: "/api/v2/_private/application" },
    { method: "POST", path: "/api/v3/jobs/507f1f77bcf86cd799439011/stats/detail_view" },
    { method: "POST", path: "/api/v3/jobs/stats/search_view" },
    { method: "GET", path: "/api/v3/jobs/export" },
  ])("$method $path, exclue des controllers exposés, répond 404", async ({ method, path }) => {
    const unknownRoute = await mainServer().inject({ method, path: "/api/route-inexistante" })

    for (const headers of [{}, { authorization: `Bearer ${validToken}` }]) {
      const response = await sandbox.inject({ method, path, headers, body: {} })
      expect.soft(response.statusCode).toBe(404)
      expect.soft(response.json()).toEqual(unknownRoute.json())
    }
  })

  it.each<{ method: "GET" | "POST" | "PUT"; path: string }>([
    { method: "GET", path: "/api/v3/jobs/search?romes=D864" },
    { method: "POST", path: "/api/v3/jobs" },
    { method: "PUT", path: "/api/v3/jobs/507f1f77bcf86cd799439011" },
    { method: "GET", path: "/api/v3/jobs/507f1f77bcf86cd799439011" },
    { method: "GET", path: "/api/v3/jobs/507f1f77bcf86cd799439011/publishing-informations" },
    { method: "POST", path: "/api/v2/application" },
    { method: "POST", path: "/api/v2/appointment" },
    { method: "GET", path: "/api/v2/appointment/links" },
  ])("$method $path refuse un token absent ou mal signé", async ({ method, path }) => {
    const withoutToken = await sandbox.inject({ method, path, body: {} })
    expect.soft(withoutToken.statusCode).toBe(401)
    expect.soft(withoutToken.json()).toMatchObject({ message: "Unable to parse token missing-bearer" })

    const withInvalidToken = await sandbox.inject({ method, path, body: {}, headers: { authorization: `Bearer ${invalidToken}` } })
    expect.soft(withInvalidToken.statusCode).toBe(401)
    expect.soft(withInvalidToken.json()).toMatchObject({ message: "Unable to parse token invalid-signature" })
  })

  it.each(["/api/v3/jobs/multi-partner", "/api/v4/jobs/multi-partner", "/api/v4/jobs/multi-partner/bulk"])("POST %s refuse une clé d'API absente ou inconnue", async (path) => {
    for (const headers of [{}, { authorization: "Bearer cle-inconnue" }]) {
      const response = await sandbox.inject({ method: "POST", path, headers, body: {} })
      expect.soft(response.statusCode).toBe(401)
      expect.soft(response.json()).toMatchObject({ error: "Unauthorized" })
    }
  })

  // Un 400 avec un token valide montre que l'authentification est passée avant la validation du contenu.
  it.each<{ method: Method; path: string }>([
    { method: "GET", path: "/api/v3/jobs/search?romes=D864" },
    { method: "POST", path: "/api/v3/jobs" },
    { method: "POST", path: "/api/v2/application" },
    { method: "POST", path: "/api/v2/appointment" },
  ])("$method $path accepte un token valide", async ({ method, path }) => {
    const withValidToken = await sandbox.inject({ method, path, body: {}, headers: { authorization: `Bearer ${validToken}` } })
    expect.soft(withValidToken.statusCode).toBe(400)
    expect.soft(withValidToken.json()).toMatchObject({ error: "Bad Request" })
  })
})
