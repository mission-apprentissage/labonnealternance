import { badRequest } from "@hapi/boom"
import { zRoutes } from "shared"

import type { Server } from "@/http/server"
import { searchForApiV3 } from "@/services/search/search-api-v3.service"

export const searchApiV3Routes = (server: Server) => {
  // Rate-limit posé côté api-apprentissage par consommateur (issue #4806)
  server.get("/v3/search", { schema: zRoutes.get["/v3/search"], onRequest: server.auth(zRoutes.get["/v3/search"]) }, async (req, res) => {
    if ((req.query.latitude === undefined) !== (req.query.longitude === undefined)) {
      throw badRequest("latitude et longitude doivent être fournies ensemble")
    }
    const result = await searchForApiV3(req.query)
    return res.status(200).send(result)
  })
}
