import { fr } from "@codegouvfr/react-dsfr"
import { Box } from "@mui/material"
import type { Metadata } from "next"
import { Suspense } from "react"
import { RechercheSeoContent } from "./_components/RechercheSeoContent"
import { SearchPageClient } from "./_components/SearchPageClient"
import { buildRecherchePageMetadata } from "./_utils/recherche.metadata.utils"
import { toURLSearchParams } from "./_utils/recherche.route.utils"
import { parseSearchPageParamsWithLegacy } from "./_utils/search-legacy-utils"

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
      {/* Le fallback reprend la hauteur et le fond de SearchPageClient : vide, il laisserait le footer
          du layout remonter sous le header, puis être chassé à l'arrivée des résultats (CLS). */}
      <Suspense fallback={<Box sx={{ minHeight: "100dvh", backgroundColor: fr.colors.decisions.background.alt.grey.default }} />}>
        <SearchPageClient initialParams={params} />
      </Suspense>
    </>
  )
}
