import { Box } from "@mui/material"
import type { Metadata } from "next"
import { Suspense } from "react"
import { RechercheSeoContent } from "./_components/RechercheSeoContent"
import { SearchPageClient } from "./_components/SearchPageClient"
import { buildRecherchePageMetadata } from "./_utils/recherche.metadata.utils"
import { toURLSearchParams } from "./_utils/recherche.route.utils"
import { parseSearchPageParamsWithLegacy } from "./_utils/search-legacy-utils"
import { SEARCH_PAGE_ROOT_SX } from "./_utils/search-page.styles"

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// Titre ajusté à la recherche (métier / lieu / mode), comme le moteur legacy.
// Les navigations client (router.replace) re-fetchent le payload RSC → Next met à jour
// document.title à chaque recherche. Repli sur les URL legacy `?job_name=` (cf. buildRecherchePageMetadata) pour ne
// pas servir un titre générique aux pages métier indexées par Google.
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return buildRecherchePageMetadata(toURLSearchParams(await searchParams))
}

export default async function RecherchePage({ searchParams }: Props) {
  const urlSearchParams = toURLSearchParams(await searchParams)
  const params = parseSearchPageParamsWithLegacy(urlSearchParams)

  return (
    <>
      <RechercheSeoContent params={params} />
      {/* Vide, le fallback laisserait le footer du layout remonter sous le header, puis être chassé à
          l'arrivée des résultats (CLS). */}
      <Suspense fallback={<Box sx={SEARCH_PAGE_ROOT_SX} />}>
        <SearchPageClient initialParams={params} />
      </Suspense>
    </>
  )
}
