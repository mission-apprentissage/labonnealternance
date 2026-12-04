import type { FastifyReply, FastifyRequest } from "fastify"

import { getDbCollection } from "@/common/utils/mongodb-utils"
import type { Server } from "@/http/fastify-app"
import { getParameterByCleMinistereEducatif } from "@/services/eligible-trainings-for-appointment.service"

import { escapeHtml, getQueryParam, renderPreviewFields, renderPreviewPage, sendPreviewHtml } from "./preview-page"

const renderNotFound = (message: string) => renderPreviewPage("Formation introuvable", `<h1>Formation introuvable</h1>\n<p>${escapeHtml(message)}</p>`)

// Cible de form_url et url_rdva (routes /v2/appointment). Champs de findElligibleTrainingForAppointmentV2, sans le formulaire.
// Ni referrer ni ouverture aux rendez-vous contrôlés : l'API ne renvoie ces URL que pour une formation ouverte.
async function handleAppointmentPreview(request: FastifyRequest, reply: FastifyReply) {
  const cleMinistereEducatif = getQueryParam(request.url, "cleMinistereEducatif")
  if (!cleMinistereEducatif) {
    return sendPreviewHtml(reply, 404, renderNotFound("Le paramètre cleMinistereEducatif est absent."))
  }

  const training = await getParameterByCleMinistereEducatif({ cleMinistereEducatif })
  if (!training) {
    return sendPreviewHtml(reply, 404, renderNotFound(`Aucune formation ne correspond à la clé ${cleMinistereEducatif}. Si la clé contient « # », encodez-le en %23.`))
  }
  // Sans établissement formateur, l'API répond 500 : la page affiche la formation sans raison sociale.
  const etablissement = training.etablissement_formateur_siret
    ? await getDbCollection("etablissements").findOne({ formateur_siret: training.etablissement_formateur_siret }, { projection: { raison_sociale: 1, formateur_siret: 1 } })
    : null

  const title = training.training_intitule_long || "Formation"
  return sendPreviewHtml(
    reply,
    200,
    renderPreviewPage(
      "Demande de rendez-vous",
      `<h1>${escapeHtml(title)}</h1>
<p>Aperçu de la page de demande de rendez-vous. En sandbox, aucune demande n'est envoyée à l'organisme de formation.</p>
${renderPreviewFields([
  ["Organisme de formation", etablissement?.raison_sociale],
  ["SIRET de l'organisme formateur", etablissement?.formateur_siret],
  ["Adresse", training.lieu_formation_street],
  ["Localité", [training.lieu_formation_zip_code, training.lieu_formation_city].filter(Boolean).join(" ")],
  ["Code formation diplôme (CFD)", training.training_code_formation_diplome],
  ["Clé ministère éducatif", training.cle_ministere_educatif],
])}`
    )
  )
}

export function appointmentPreviewRoutes(server: Server) {
  server.get("/rdva", handleAppointmentPreview)
}
