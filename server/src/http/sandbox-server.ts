import type { FastifyReply, FastifyRequest } from "fastify"
import type { ZodTypeProvider } from "fastify-type-provider-zod"

import config from "@/config"
import { coreRoutes } from "./controllers/core.controller"
import { appointmentPreviewRoutes } from "./controllers/sandbox/appointment-preview.controller"
import { jobPreviewRoutes } from "./controllers/sandbox/job-preview.controller"
import { searchPreviewRoutes } from "./controllers/sandbox/search-preview.controller"
import applicationRouteV2 from "./controllers/v2/application.controller.v2"
import appointmentRequestRouteV2 from "./controllers/v2/appointment.controller.v2"
import { jobsApiV3Routes } from "./controllers/v3/jobs/jobs.controller.v3"
import type { Server } from "./fastify-app"
import { createFastifyApp, registerCommonPlugins, registerNotFoundAndErrorHandlers } from "./fastify-app"

export function assertSandboxEnv(env: string = config.env) {
  if (env !== "sandbox") {
    throw new Error(`Le serveur sandbox ne démarre qu'avec LBA_ENV=sandbox (LBA_ENV=${env})`)
  }
}

// Routes du front LBA (candidature, compteurs) ou sans données en sandbox (export S3), embarquées par les controllers exposés.
const SANDBOX_EXCLUDED_ROUTES = new Set(["POST /v2/_private/application", "POST /v3/jobs/:id/stats/:eventType", "POST /v3/jobs/stats/search_view", "GET /v3/jobs/export"])

const ROUTE_SHORTHANDS = new Set(["get", "post", "put", "patch", "delete"])

// Remplace le handler des routes exclues par le gestionnaire 404, sans modifier les controllers. La route est déclarée
// plutôt qu'omise : GET /v3/jobs/export tomberait sinon sur le handler de GET /v3/jobs/:id.
function withoutExcludedRoutes(server: Server): Server {
  return new Proxy(server, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (typeof value !== "function") {
        return value
      }
      if (typeof prop === "string" && ROUTE_SHORTHANDS.has(prop)) {
        return (path: string, ...rest: unknown[]) =>
          SANDBOX_EXCLUDED_ROUTES.has(`${prop.toUpperCase()} ${path}`)
            ? value.call(target, path, async (_req: FastifyRequest, reply: FastifyReply) => reply.callNotFound())
            : value.call(target, path, ...rest)
      }
      return value.bind(target)
    },
  })
}

// Pas d'index de recherche en sandbox, donc ni /v1/search ni /v3/search (#6071).
export async function bindSandbox(app: Server) {
  await registerCommonPlugins(app)

  app.register(
    (subApp, _, done) => {
      const typedSubApp = subApp.withTypeProvider<ZodTypeProvider>()
      const apiApprentissageApp = withoutExcludedRoutes(typedSubApp)
      coreRoutes(typedSubApp)
      jobsApiV3Routes(apiApprentissageApp)
      applicationRouteV2(apiApprentissageApp)
      appointmentRequestRouteV2(apiApprentissageApp)

      done()
    },
    { prefix: "/api" }
  )

  // Pages d'aperçu, à la racine comme les URL renvoyées par l'API (cf. buildLbaUrl, buildRdvaUrl, buildEmploiUrl)
  jobPreviewRoutes(app)
  appointmentPreviewRoutes(app)
  searchPreviewRoutes(app)

  registerNotFoundAndErrorHandlers(app)
  return app
}

export const bindSandboxServer = async (): Promise<Server> => bindSandbox(createFastifyApp())
