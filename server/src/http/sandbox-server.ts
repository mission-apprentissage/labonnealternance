import type { ZodTypeProvider } from "fastify-type-provider-zod"

import config from "@/config"
import { coreRoutes } from "./controllers/core.controller"
import applicationRouteV2 from "./controllers/v2/application.controller.v2"
import appointmentRequestRouteV2 from "./controllers/v2/appointment.controller.v2"
import { jobsApiV3Routes } from "./controllers/v3/jobs/jobs.controller.v3"
import type { Server } from "./server"
import { createFastifyApp, registerCommonPlugins, registerNotFoundAndErrorHandlers } from "./server"

export function assertSandboxEnv(env: string = config.env) {
  if (env !== "sandbox") {
    throw new Error(`Le serveur sandbox ne démarre qu'avec LBA_ENV=sandbox (LBA_ENV=${env})`)
  }
}

// Controllers de l'API Apprentissage, entiers : ils embarquent aussi des routes du front (/v2/_private/application, stats v3).
// Pas d'index de recherche en sandbox, donc ni /v1/search ni /v3/search (#6071).
export async function bindSandbox(app: Server) {
  await registerCommonPlugins(app)

  app.register(
    (subApp, _, done) => {
      const typedSubApp = subApp.withTypeProvider<ZodTypeProvider>()
      coreRoutes(typedSubApp)
      jobsApiV3Routes(typedSubApp)
      applicationRouteV2(typedSubApp)
      appointmentRequestRouteV2(typedSubApp)

      // Pages d'aperçu : #6073, #6075

      done()
    },
    { prefix: "/api" }
  )

  registerNotFoundAndErrorHandlers(app)
  return app
}

export const bindSandboxServer = async (): Promise<Server> => bindSandbox(createFastifyApp())
