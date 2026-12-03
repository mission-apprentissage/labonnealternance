import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import { NIVEAU_DIPLOME_LABEL } from "shared/constants/recruteur"
import { buildTrainingUrl } from "shared/metier/lbaitemutils"
import type { INiveauDiplomeEuropeen } from "shared/models/jobs-partners.model"
import type { ISearchApiV3Hit } from "shared/routes/v3/search/search.routes.v3"
import { SEARCH_API_V3_MAX_PAGES } from "shared/routes/v3/search/search.routes.v3"

import config from "@/config"
import { buildLbaUrl } from "@/services/jobs/job-opportunity/job-opportunity.service"
import type { SearchHit } from "./search.service"
import { searchItems } from "./search.service"

type SearchApiV3Query = {
  q: string
  mode: "emplois" | "formations"
  latitude?: number
  longitude?: number
  radius: number
  level?: INiveauDiplomeEuropeen
  page: number
  hitsPerPage: number
}

const toLbaUrl = (hit: SearchHit): string => {
  if (hit.sub_type === LBA_ITEM_TYPE.FORMATION) {
    return `${config.publicUrl}${buildTrainingUrl(hit.url_id, hit.title)}`
  }
  return buildLbaUrl(hit.sub_type as LBA_ITEM_TYPE, hit.url_id, null, hit.title)
}

// Liste blanche : rien d'autre du corpus ne sort de cette route (cf. zSearchApiV3Hit). Les champs
// texte du corpus valent "" quand la source est vide.
const toApiHit = (hit: SearchHit): ISearchApiV3Hit => ({
  url_id: hit.url_id,
  lba_url: toLbaUrl(hit),
  title: hit.title,
  description: hit.description || null,
  address: hit.address || null,
  organization_name: hit.organization_name || null,
  contract_type: hit.contract_type,
  level: hit.level || null,
  activity_sector: hit.activity_sector || null,
  start_date: hit.start_date,
  publication_date: hit.publication_date,
  distance: hit.distance,
})

/**
 * Recherche texte de l'API v3 (#5985), sur le moteur du site. En mode emplois, seules les offres
 * diffusables sur les sites partenaires sortent, sans les entreprises à contacter (candidatures
 * spontanées), qui ne sont pas des offres. Le corpus stocke le libellé du niveau, d'où la conversion.
 */
export async function searchForApiV3(query: SearchApiV3Query): Promise<{ hits: ISearchApiV3Hit[]; nbHits: number; page: number; nbPages: number }> {
  const { level, mode, ...rest } = query
  const { hits, nbHits, page, nbPages } = await searchItems(
    {
      ...rest,
      mode,
      level: level ? [NIVEAU_DIPLOME_LABEL[level]] : undefined,
      ...(mode === "emplois" ? { multicast_only: true, is_algo_company: false } : {}),
    },
    { resultsOnly: true }
  )

  return { hits: hits.map(toApiHit), nbHits, page, nbPages: Math.min(nbPages, SEARCH_API_V3_MAX_PAGES) }
}
