import type { FastifyReply, FastifyRequest } from "fastify"

import config from "@/config"
import type { Server } from "@/http/fastify-app"

import { escapeHtml, getQueryParam, renderPreviewFields, renderPreviewPage, sendPreviewHtml } from "./preview-page"

// Liste blanche plutôt que noire : un futur paramètre de suivi (utm_*, search_source, source…) n'atteint pas la prod.
export const PROD_SEARCH_PARAMS = ["mode", "q", "lieu_label", "latitude", "longitude", "radius", "admin_area"] as const

// Map et non objet : un mode « constructor » ou « __proto__ » lirait le prototype.
const MODE_LABELS = new Map([
  ["emplois", "Emplois"],
  ["formations", "Formations"],
  ["emplois_formation", "Emplois et formations"],
])

export function buildProdSearchUrl(requestUrl: string): string {
  const url = new URL("/recherche", config.prodPublicUrl)
  for (const key of PROD_SEARCH_PARAMS) {
    const value = getQueryParam(requestUrl, key)
    if (value) url.searchParams.set(key, value)
  }
  return url.toString()
}

// Cible de url_emploi (GET /v2/appointment/links). La recherche n'existe pas en sandbox (#6071) : paramètres et lien vers la prod.
function handleSearchPreview(request: FastifyRequest, reply: FastifyReply) {
  const param = (key: (typeof PROD_SEARCH_PARAMS)[number]) => getQueryParam(request.url, key)
  const mode = param("mode")
  const radius = param("radius")

  return sendPreviewHtml(
    reply,
    200,
    renderPreviewPage(
      "Recherche",
      `<h1>Recherche</h1>
<p>La recherche n'est pas disponible en sandbox. Le lien ci-dessous ouvre la même recherche sur La bonne alternance, avec des données réelles.</p>
${renderPreviewFields([
  ["Métier", param("q")],
  ["Lieu", param("lieu_label")],
  ["Rayon", radius && `${radius} km`],
  ["Zone administrative", param("admin_area")],
  ["Mode", mode && (MODE_LABELS.get(mode) ?? mode)],
])}
<p><a href="${escapeHtml(buildProdSearchUrl(request.url))}">Voir cette recherche sur La bonne alternance</a></p>`
    )
  )
}

export function searchPreviewRoutes(server: Server) {
  server.get("/recherche", handleSearchPreview)
}
