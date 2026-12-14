import fastifyCookie from "@fastify/cookie"
import fastifyCors from "@fastify/cors"
import fastifyRateLimt from "@fastify/rate-limit"
import { notFound } from "@hapi/boom"
import type { FastifyBaseLogger, FastifyInstance, RawReplyDefaultExpression, RawRequestDefaultExpression, RawServerDefault } from "fastify"
import fastify from "fastify"
import type { ZodTypeProvider } from "fastify-type-provider-zod"
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod"
import { Netmask } from "netmask"
import { setZodLanguage } from "shared/helpers/zod-with-open-api"
import type { IRouteSchema, WithSecurityScheme } from "shared/routes/common.routes"
import { enterRequestLoggerContext, getRootLogger } from "@/common/logger"
import { initSentryFastify } from "@/common/sentry/sentry.fastify"
import { localOrigin } from "@/common/utils/is-origin-local"
import { PRIVATE_NETWORKS } from "@/common/utils/private-network"
import config from "@/config"
import { auth } from "./middlewares/auth-middleware"
import { errorMiddleware } from "./middlewares/error-middleware"

export type Server = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression<RawServerDefault>,
  RawReplyDefaultExpression<RawServerDefault>,
  FastifyBaseLogger,
  ZodTypeProvider
>

export async function registerCommonPlugins(app: Server) {
  // Premier hook onRequest (avant Sentry) : propage le logger de requête (reqId) au contexte async
  app.addHook("onRequest", (request, _reply, done) => {
    enterRequestLoggerContext(request.log)
    done()
  })
  initSentryFastify(app)
  setZodLanguage("en")
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)

  const allowedIps = [...PRIVATE_NETWORKS, ...config.apiApprentissage.serverIps.map((ip) => new Netmask(`${ip}/32`))]
  await app.register(fastifyRateLimt, {
    global: false,
    allowList: (req) => {
      // Ne pas rate-limiter les IPs privées/internes ni les serveurs api-apprentissage
      // (rate-limit posé en amont par consommateur, cf. issue #4806)
      return allowedIps.some((block) => block.contains(req.ip))
    },
  })

  app.register(fastifyCookie)

  app.decorate("auth", <S extends IRouteSchema & WithSecurityScheme>(scheme: S) => auth(scheme))

  if (config.env === "local") {
    app.register(fastifyCors, {
      origin: config.publicUrl,
      credentials: true,
      methods: ["GET", "POST", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS"],
    })
  } else {
    app.register(fastifyCors, {
      origin: [...localOrigin, /\.gouv\.fr$/],
    })
  }
}

export function registerNotFoundAndErrorHandlers(app: Server) {
  app.setNotFoundHandler((_, res) => {
    res.status(404).send(notFound().output)
  })

  errorMiddleware(app)
}

export const createFastifyApp = (): Server =>
  fastify({
    loggerInstance: getRootLogger(),
    trustProxy: 1,
    routerOptions: {
      caseSensitive: false,
    },
  }).withTypeProvider<ZodTypeProvider>()
