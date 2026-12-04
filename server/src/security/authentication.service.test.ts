import { getApiApprentissageTestingToken } from "@tests/utils/jwt.test.utils"
import type { IApiAlternanceTokenData } from "api-alternance-sdk"
import type { FastifyRequest } from "fastify"
import type { ISecuredRouteSchema } from "shared/routes/common.routes"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import config from "@/config"
import { authenticationMiddleware } from "./authentication.service"

const apiApprentissageRoute = {
  method: "get",
  path: "/v3/jobs/search",
  response: {},
  securityScheme: { auth: "api-apprentissage", access: null, resources: {} },
} as unknown as ISecuredRouteSchema

const consumer = {
  email: "consommateur.fictif@exemple.fr",
  organisation: "Partenaire fictif",
  habilitations: { "applications:write": false, "appointments:write": false, "jobs:write": false },
}

type TokenEnv = IApiAlternanceTokenData["env"] | "absent"

const authenticate = async (tokenEnv: TokenEnv) => {
  const payload = tokenEnv === "absent" ? consumer : { ...consumer, env: tokenEnv }
  const token = await getApiApprentissageTestingToken(payload)
  const req = { headers: { authorization: `Bearer ${token}` } } as FastifyRequest
  await authenticationMiddleware(apiApprentissageRoute, req)
  return req.user
}

const unauthorized = { isBoom: true, output: { statusCode: 401 } }

describe("authenticationMiddleware api-apprentissage : claim env du token", () => {
  let originalEnv: typeof config.env

  beforeEach(() => {
    originalEnv = config.env
  })

  afterEach(() => {
    config.env = originalEnv
  })

  describe("instance production", () => {
    beforeEach(() => {
      config.env = "production"
    })

    it("rejette en 401 un token sandbox", async () => {
      await expect(authenticate("sandbox")).rejects.toMatchObject(unauthorized)
    })

    it.each(["absent", "production"] as const)("accepte un token dont le claim env est %s", async (tokenEnv) => {
      await expect(authenticate(tokenEnv)).resolves.toMatchObject({ type: "IApiApprentissage", value: { email: consumer.email } })
    })
  })

  describe.each(["recette", "preview", "pentest", "local"] as const)("instance %s", (instanceEnv) => {
    beforeEach(() => {
      config.env = instanceEnv
    })

    it.each(["absent", "production", "sandbox"] as const)("accepte un token dont le claim env est %s", async (tokenEnv) => {
      await expect(authenticate(tokenEnv)).resolves.toMatchObject({ type: "IApiApprentissage", value: { email: consumer.email } })
    })
  })

  describe("instance sandbox", () => {
    beforeEach(() => {
      config.env = "sandbox"
    })

    it("accepte un token sandbox", async () => {
      await expect(authenticate("sandbox")).resolves.toMatchObject({ type: "IApiApprentissage", value: { env: "sandbox" } })
    })

    it.each(["absent", "production"] as const)("rejette en 401 un token dont le claim env est %s", async (tokenEnv) => {
      await expect(authenticate(tokenEnv)).rejects.toMatchObject(unauthorized)
    })
  })

  // L'enum du SDK rejette la valeur avant isTokenEnvAccepted : c'est lui qui rend sûr le `tokenEnv !== "sandbox"` de production.
  it("instance production : le SDK rejette en 401 un claim env hors enum, même proche de sandbox", async () => {
    config.env = "production"
    await expect(authenticate("Sandbox" as IApiAlternanceTokenData["env"])).rejects.toMatchObject({
      ...unauthorized,
      message: "Unable to parse token invalid-format",
    })
  })
})
