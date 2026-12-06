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

import { escapeHtml, renderPreviewFields, renderPreviewPage, sendPreviewHtml } from "./preview-page"

// Chemin produit par buildLbaUrl. Le joker couvre le slug, ignoré, y compris vide quand le titre n'a aucun caractère alphanumérique.
const JOB_PREVIEW_ROUTES = ["/emploi/:type/:id", "/emploi/:type/:id/*"]

type JobPublishing = NonNullable<Awaited<ReturnType<typeof getJobsPartnersPublishing>>>

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i

// Les champs texte sont stockés avec leurs entités encodées (cf. formatTextFieldsJobsPartners) : décodés avant l'échappement de preview-page.
const decoded = (value: string | null | undefined) => (value ? he.decode(value) : value)

const OFFER_STATUS_LABELS: Record<JOB_STATUS_ENGLISH_PUBLIC, string> = {
  [JOB_STATUS_ENGLISH_PUBLIC.ACTIVE]: "offre publiée",
  [JOB_STATUS_ENGLISH_PUBLIC.EN_ATTENTE]: "offre en attente",
  [JOB_STATUS_ENGLISH_PUBLIC.POURVUE]: "offre pourvue",
  [JOB_STATUS_ENGLISH_PUBLIC.ANNULEE]: "offre annulée",
}

function renderPublishedJob(job: IJobOfferApiReadV3): string {
  const { workplace, contract, offer } = job
  const title = he.decode(offer.title)
  return renderPreviewPage(
    title,
    `<h1>${escapeHtml(title)}</h1>
<p>Statut : ${escapeHtml(OFFER_STATUS_LABELS[offer.status])}.</p>
${renderPreviewFields([
  ["Entreprise", decoded(workplace.brand || workplace.name || workplace.legal_name)],
  ["Lieu", decoded(workplace.location.address)],
  ["Type de contrat", decoded(contract.type?.join(", "))],
  ["Niveau de diplôme", decoded(offer.target_diploma?.label)],
])}
<h2>Description</h2>
<div class="description">${sanitizeTextField(offer.description, true)}</div>`
  )
}

function renderPublishing({ publishing }: JobPublishing, id: string): string {
  if (publishing.status === JOB_PUBLISHING_STATUS.WILL_NOT_BE_PUBLISHED) {
    return renderPreviewPage(
      "Offre non publiée",
      `<h1>Offre non publiée</h1>
<p>L'offre ${escapeHtml(id)} ne sera pas publiée.</p>
${renderPreviewFields([
  ["Code", decoded(publishing.error?.code)],
  ["Motif", decoded(publishing.error?.label)],
])}`
    )
  }
  return renderPreviewPage(
    "Offre en cours de traitement",
    `<h1>Offre en cours de traitement</h1>
<p>L'offre ${escapeHtml(id)} est en cours de traitement : elle sera publiée dans environ 10 minutes.</p>`
  )
}

const renderNotFound = (message: string) => renderPreviewPage("Offre introuvable", `<h1>Offre introuvable</h1>\n<p>${escapeHtml(message)}</p>`)

// L'offre en base l'emporte sur une mise à jour plus récente, en traitement ou refusée.
type JobPreviewRoute = { Params: { type: string; id: string } }

async function handleJobPreview(request: FastifyRequest<JobPreviewRoute>, reply: FastifyReply) {
  const { type, id } = request.params

  if (type !== LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES) {
    return sendPreviewHtml(reply, 404, renderNotFound(`L'aperçu sandbox ne couvre que les offres de type ${LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES}, pas ${type}.`))
  }
  const notFound = renderNotFound(`Aucune offre ne correspond à l'identifiant ${id}.`)
  if (!OBJECT_ID_PATTERN.test(id)) {
    return sendPreviewHtml(reply, 404, notFound)
  }

  const objectId = new ObjectId(id)
  const job = await getJobsPartnersByIdAsJobOfferApi(objectId)
  if (job) {
    const isPartnerOffer = !(jobPartnersExcludedFromFlux as string[]).includes(job.identifier.partner_label)
    return isPartnerOffer ? sendPreviewHtml(reply, 200, renderPublishedJob(job)) : sendPreviewHtml(reply, 404, notFound)
  }
  const publishing = await getJobsPartnersPublishing(objectId)
  if (!publishing || publishing.publishing.status === JOB_PUBLISHING_STATUS.PUBLISHED) {
    return sendPreviewHtml(reply, 404, notFound)
  }
  return sendPreviewHtml(reply, 200, renderPublishing(publishing, id))
}

export function jobPreviewRoutes(server: Server) {
  for (const url of JOB_PREVIEW_ROUTES) {
    server.get<JobPreviewRoute>(url, handleJobPreview)
  }
}
