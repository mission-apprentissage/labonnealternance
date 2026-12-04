import type { FastifyReply, FastifyRequest } from "fastify"
import he from "he"
import { ObjectId } from "mongodb"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import { JOB_STATUS_ENGLISH_PUBLIC } from "shared/models/job.model"
import { jobPartnersExcludedFromFlux } from "shared/models/jobs-partners.model"
import type { IJobOfferApiReadV3 } from "shared/routes/v3/jobs/jobs.routes.v3.model"
import { JOB_PUBLISHING_STATUS } from "shared/routes/v3/jobs/jobs.routes.v3.model"

import { sanitizeTextField } from "@/common/utils/string-utils"
import type { Server } from "@/http/fastify-app"
import { getJobsPartnersByIdAsJobOfferApi, getJobsPartnersPublishing } from "@/services/jobs/job-opportunity/job-opportunity.service"

// Chemin produit par buildLbaUrl. Le joker couvre le slug, ignoré, y compris vide quand le titre n'a aucun caractère alphanumérique.
const JOB_PREVIEW_ROUTES = ["/emploi/:type/:id", "/emploi/:type/:id/*"]

type JobPublishing = NonNullable<Awaited<ReturnType<typeof getJobsPartnersPublishing>>>

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i

const STYLE = `
body { margin: 0; font-family: Marianne, Arial, sans-serif; color: #161616; line-height: 1.5; }
.sandbox { background: #000091; color: #fff; padding: .5rem 1rem; font-weight: bold; }
main { max-width: 48rem; margin: 0 auto; padding: 1rem; }
dt { font-weight: bold; margin-top: .75rem; }
dd { margin: 0; }
.description { white-space: pre-line; }
`

// Les champs texte sont stockés avec leurs entités encodées (cf. formatTextFieldsJobsPartners) : décodés avant l'échappement.
const esc = (value: string) => he.escape(he.decode(value))

const OFFER_STATUS_LABELS: Record<JOB_STATUS_ENGLISH_PUBLIC, string> = {
  [JOB_STATUS_ENGLISH_PUBLIC.ACTIVE]: "offre publiée",
  [JOB_STATUS_ENGLISH_PUBLIC.EN_ATTENTE]: "offre en attente",
  [JOB_STATUS_ENGLISH_PUBLIC.POURVUE]: "offre pourvue",
  [JOB_STATUS_ENGLISH_PUBLIC.ANNULEE]: "offre annulée",
}

function renderPage(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} – La bonne alternance (sandbox)</title>
<style>${STYLE}</style>
</head>
<body>
<div class="sandbox" role="note">Environnement sandbox — données de test</div>
<main>
${body}
</main>
</body>
</html>`
}

function renderFields(fields: [label: string, value: string | null | undefined][]): string {
  const items = fields.filter((field): field is [string, string] => Boolean(field[1])).map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`)
  return items.length ? `<dl>${items.join("")}</dl>` : ""
}

function renderPublishedJob(job: IJobOfferApiReadV3): string {
  const { workplace, contract, offer } = job
  return renderPage(
    offer.title,
    `<h1>${esc(offer.title)}</h1>
<p>Statut : ${esc(OFFER_STATUS_LABELS[offer.status])}.</p>
${renderFields([
  ["Entreprise", workplace.brand || workplace.name || workplace.legal_name],
  ["Lieu", workplace.location.address],
  ["Type de contrat", contract.type?.join(", ")],
  ["Niveau de diplôme", offer.target_diploma?.label],
])}
<h2>Description</h2>
<div class="description">${sanitizeTextField(offer.description, true)}</div>`
  )
}

function renderPublishing({ publishing }: JobPublishing, id: string): string {
  if (publishing.status === JOB_PUBLISHING_STATUS.WILL_NOT_BE_PUBLISHED) {
    return renderPage(
      "Offre non publiée",
      `<h1>Offre non publiée</h1>
<p>L'offre ${esc(id)} ne sera pas publiée.</p>
${renderFields([
  ["Code", publishing.error?.code],
  ["Motif", publishing.error?.label],
])}`
    )
  }
  return renderPage(
    "Offre en cours de traitement",
    `<h1>Offre en cours de traitement</h1>
<p>L'offre ${esc(id)} est en cours de traitement : elle sera publiée dans environ 10 minutes.</p>`
  )
}

const renderNotFound = (message: string) => renderPage("Offre introuvable", `<h1>Offre introuvable</h1>\n<p>${esc(message)}</p>`)

function sendHtml(reply: FastifyReply, statusCode: number, html: string) {
  return reply
    .status(statusCode)
    .header("Content-Type", "text/html; charset=utf-8")
    .header("X-Robots-Tag", "noindex, nofollow")
    .header("Cache-Control", "no-store")
    .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
    .send(html)
}

// L'offre en base l'emporte sur une mise à jour plus récente, en traitement ou refusée.
type JobPreviewRoute = { Params: { type: string; id: string } }

async function handleJobPreview(request: FastifyRequest<JobPreviewRoute>, reply: FastifyReply) {
  const { type, id } = request.params

  if (type !== LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES) {
    return sendHtml(reply, 404, renderNotFound(`L'aperçu sandbox ne couvre que les offres de type ${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}, pas ${type}.`))
  }
  const notFound = renderNotFound(`Aucune offre ne correspond à l'identifiant ${id}.`)
  if (!OBJECT_ID_PATTERN.test(id)) {
    return sendHtml(reply, 404, notFound)
  }

  const objectId = new ObjectId(id)
  const job = await getJobsPartnersByIdAsJobOfferApi(objectId)
  if (job) {
    const isPartnerOffer = !(jobPartnersExcludedFromFlux as string[]).includes(job.identifier.partner_label)
    return isPartnerOffer ? sendHtml(reply, 200, renderPublishedJob(job)) : sendHtml(reply, 404, notFound)
  }
  const publishing = await getJobsPartnersPublishing(objectId)
  if (!publishing || publishing.publishing.status === JOB_PUBLISHING_STATUS.PUBLISHED) {
    return sendHtml(reply, 404, notFound)
  }
  return sendHtml(reply, 200, renderPublishing(publishing, id))
}

export function jobPreviewRoutes(server: Server) {
  for (const url of JOB_PREVIEW_ROUTES) {
    server.get<JobPreviewRoute>(url, handleJobPreview)
  }
}
