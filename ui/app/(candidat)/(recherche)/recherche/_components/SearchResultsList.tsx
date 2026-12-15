import { fr } from "@codegouvfr/react-dsfr"
import Alert from "@codegouvfr/react-dsfr/Alert"
import Button from "@codegouvfr/react-dsfr/Button"
import { Box, Skeleton, Typography } from "@mui/material"
import Image from "next/image"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { isAutoRadiusWidening } from "shared/utils/auto-radius"
import { LiveStatus } from "@/app/_components/LiveStatus"
import { pluralize } from "@/utils/strutils"
import type { EmploisFallbackCount } from "../_hooks/use-emplois-fallback-count"
import type { useSearchResults } from "../_hooks/use-search-results"
import { useSearchViewNotifier } from "../_hooks/use-search-view-notifier"
import type { ISearchPageParams } from "../_utils/search.params.utils"
import { RATE_LIMITED_MESSAGE, searchResultsErrorDisplay } from "../_utils/search-results-error"
import { EmploisModeFallback } from "./EmploisModeFallback"
import { SearchHitCard } from "./SearchHitCard"

type InfiniteResult = ReturnType<typeof useSearchResults>

interface SearchResultsListProps {
  result: InfiniteResult
  params: ISearchPageParams
  /**
   * url_id de la carte à ramener en vue au premier rendu où elle est disponible (retour
   * depuis une fiche détail fermée — cf. useDetailNavigation/withActiveHit). Undefined/null
   * en usage normal.
   */
  scrollToHitId?: string | null
  /** Proposition de bascule en mode emplois à l'état vide (cf. useEmploisFallbackCount). */
  emploisFallback?: { count: EmploisFallbackCount; onSwitch: () => void }
}

/** Bloc du 429 sans résultat affiché. Même bouton pendant la relance, en aria-disabled, pour garder le focus (RGAA 12.8). */
export function RateLimitedNotice({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  // Sans rôle : l'annonce passe par le compteur de SearchPageClient (cf. searchResultsStatus).
  return (
    <Box sx={{ mt: fr.spacing("4v") }}>
      <Alert as="h2" severity="warning" role={undefined} title="Recherche momentanément indisponible" description={RATE_LIMITED_MESSAGE} />
      <Button
        priority="secondary"
        iconId="fr-icon-refresh-line"
        iconPosition="left"
        nativeButtonProps={{ "aria-disabled": retrying }}
        onClick={() => {
          if (!retrying) onRetry()
        }}
        style={{ marginTop: fr.spacing("4v") }}
      >
        {retrying ? "Chargement…" : "Relancer la recherche"}
      </Button>
    </Box>
  )
}

// Marge haute égale au `my` de SearchHitCard : elle se reporte sur le conteneur des résultats (fusion des
// marges), qui bougerait d'un bloc au remplacement des squelettes (CLS).
function LoadingSkeletons({ count = 3 }: { count?: number }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: fr.spacing("3v"), mt: fr.spacing("2v") }}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} variant="rectangular" height={120} sx={{ borderRadius: "4px" }} />
      ))}
    </Box>
  )
}

export function SearchResultsList({ result, params, scrollToHitId, emploisFallback }: SearchResultsListProps) {
  const { data, isLoading, isFetching, fetchNextPage, hasNextPage, isFetchingNextPage, refetch } = result
  // Relance depuis le bloc du 429 : « requested » jusqu'au départ de la requête, puis « fetching »
  // jusqu'à sa fin, pour ne pas lâcher le bloc sur un rendu intermédiaire.
  const [rateLimitRetry, setRateLimitRetry] = useState<"idle" | "requested" | "fetching">("idle")
  useEffect(() => {
    if (rateLimitRetry === "requested" && isFetching) setRateLimitRetry("fetching")
    if (rateLimitRetry === "fetching" && !isFetching) setRateLimitRetry("idle")
  }, [rateLimitRetry, isFetching])
  const errorDisplay = searchResultsErrorDisplay(result, { retrying: rateLimitRetry !== "idle" })

  const cardRefs = useRef(new Map<string, HTMLElement>())
  const hitsListRef = useRef<HTMLUListElement>(null)
  // Index du premier résultat de la page demandée par « Voir plus de résultats » : le focus y est
  // placé à son arrivée, le bouton pouvant disparaître avec la dernière page (RGAA 12.8).
  const focusHitIndexRef = useRef<number | null>(null)
  const hitsCount = data?.pages.reduce((count, page) => count + page.hits.length, 0) ?? 0
  const allHits = data?.pages.flatMap((p) => p.hits) ?? []

  useSearchViewNotifier(allHits.filter((hit) => hit.type !== "formation").map((hit) => String(hit._id)))

  useEffect(() => {
    const index = focusHitIndexRef.current
    if (index === null || isFetchingNextPage) return
    focusHitIndexRef.current = null
    hitsListRef.current?.children[index]?.querySelector<HTMLElement>(".fr-card__title a")?.focus()
  }, [hitsCount, isFetchingNextPage])

  const [highlightedHitId, setHighlightedHitId] = useState<string | null>(null)

  // `scrollToHitId` repasse par null entre deux fermetures de fiche (nettoyage de l'URL par
  // SearchPageClient) : chaque transition null → valeur arme une demande, même pour la même
  // fiche. Ref plutôt que consommation à la volée : la demande doit survivre au retour à null si
  // la carte n'est pas encore rendue. Pas de booléen « déjà scrollé » : le routeur réutilise le
  // composant au fil des allers-retours liste ↔ fiche, un garde définitif ne marcherait qu'une fois.
  const pendingScrollRef = useRef<string | null>(null)
  const prevScrollToHitIdRef = useRef<string | null | undefined>(null)
  if (scrollToHitId !== prevScrollToHitIdRef.current) {
    prevScrollToHitIdRef.current = scrollToHitId
    if (scrollToHitId) pendingScrollRef.current = scrollToHitId
  }

  // Retour depuis une fiche détail : useLayoutEffect + behavior "instant" pour que la première
  // image peinte soit déjà sur la carte consultée, sans flash du haut de liste. Pas de deps :
  // ré-essayé à chaque rendu jusqu'à ce que la carte existe ; jamais chargée, la demande reste
  // armée sans effet. Le halo est déclenché dans le même commit que le scroll.
  useLayoutEffect(() => {
    const target = pendingScrollRef.current
    if (!target) return
    const card = cardRefs.current.get(target)
    if (!card) return
    pendingScrollRef.current = null
    card.scrollIntoView({ block: "center", behavior: "instant" })
    setHighlightedHitId(target)
  })

  // L'animation (0,5 s) est portée par le CSS de SearchHitCard : ce reset réarme seulement le
  // state pour la consultation suivante. Sous la durée de l'animation, il la couperait net.
  useEffect(() => {
    if (!highlightedHitId) return
    const timer = setTimeout(() => setHighlightedHitId(null), 1000)
    return () => clearTimeout(timer)
  }, [highlightedHitId])

  if (errorDisplay === "rate_limited" || errorDisplay === "rate_limited_retrying") {
    return (
      <RateLimitedNotice
        retrying={errorDisplay === "rate_limited_retrying"}
        onRetry={() => {
          setRateLimitRetry("requested")
          refetch()
        }}
      />
    )
  }

  if (isLoading) return <LoadingSkeletons />

  if (errorDisplay === "generic") {
    return (
      <Box sx={{ mt: fr.spacing("4v") }}>
        <Alert as="h2" severity="error" title="Erreur" description="Une erreur est survenue lors du chargement des résultats. Veuillez réessayer." />
      </Box>
    )
  }

  if (!data) return null

  // L'API plafonne la pagination (cf. PUBLIC_MAX_PAGES dans search.controller.ts). Seulement après
  // « Voir plus » : le rendu d'une page unique par les robots n'affiche pas ce message.
  const truncatedHint =
    !hasNextPage && data.pages.length > 1 && allHits.length < (data.pages.at(-1)?.nbHits ?? 0)
      ? `Les ${allHits.length} premiers résultats sont affichés. Affinez votre recherche (mots-clés, lieu, filtres) pour voir les autres.`
      : ""
  // Une seule page ou un 429 : rien à annoncer ici, le compteur de SearchPageClient s'en charge.
  const loadMoreStatus = isFetchingNextPage
    ? "Chargement de résultats supplémentaires"
    : data.pages.length > 1 && errorDisplay === "none"
      ? `${pluralize(allHits.length, "résultat affiché", "résultats affichés")}`
      : ""

  if (allHits.length === 0) {
    // L'élargissement automatique du rayon (useAutoRadius) est encore en cours : l'état vide
    // ne s'affiche qu'une fois tous les paliers épuisés (100 km).
    if (isAutoRadiusWidening(params, 0)) return <LoadingSkeletons />
    // Comptage en mode emplois en cours : l'état vide attend pour s'afficher en une fois.
    if (emploisFallback?.count.status === "pending") return <LoadingSkeletons />
    const fallbackCount = emploisFallback?.count.status === "done" ? emploisFallback.count.count : 0

    return (
      <Box sx={{ mt: fr.spacing("8v"), textAlign: "center" }}>
        {/* Illustration legacy réutilisée (pas d'export Figma pour cet état). */}
        <Image src="/images/dosearch.svg" alt="" aria-hidden="true" width={266} height={190} />
        <Typography sx={{ mt: fr.spacing("4v"), fontWeight: 700, color: fr.colors.decisions.text.default.grey.default }}>Aucun résultat trouvé pour votre recherche.</Typography>
        <Typography sx={{ mt: fr.spacing("2v"), color: fr.colors.decisions.text.mention.grey.default }}>
          Nous vous conseillons de modifier vos critères : mots-clés, zone géographique, engagement handicap, etc.
        </Typography>
        {emploisFallback && fallbackCount > 0 && <EmploisModeFallback count={fallbackCount} onSwitch={emploisFallback.onSwitch} />}
      </Box>
    )
  }

  return (
    <Box>
      <Box component="ul" className="fr-raw-list" ref={hitsListRef}>
        {allHits.map((hit, index) => (
          <li key={String(hit._id)}>
            <SearchHitCard
              hit={hit}
              currentParams={params}
              position={index + 1}
              isHighlighted={Boolean(hit.url_id) && hit.url_id === highlightedHitId}
              cardRef={
                hit.url_id
                  ? (node) => {
                      if (node) cardRefs.current.set(hit.url_id!, node)
                      else cardRefs.current.delete(hit.url_id!)
                    }
                  : undefined
              }
            />
          </li>
        ))}
      </Box>

      {errorDisplay === "rate_limited_after_results" && (
        <Box sx={{ mt: fr.spacing("4v") }}>
          <Alert severity="warning" small role={undefined} description={RATE_LIMITED_MESSAGE} />
        </Box>
      )}

      {/* Dès le clic, au moins un écran de squelettes : le pied de page sort de l'écran dans les 500 ms
          que le CLS ignore après une interaction. Poussé à l'arrivée de la page (souvent plus tard), il
          compterait. */}
      {isFetchingNextPage && (
        <Box aria-hidden="true" sx={{ minHeight: "100dvh" }}>
          <LoadingSkeletons count={6} />
        </Box>
      )}

      {/* RGAA : chargement à la demande (CTA), pas de scroll infini — le chargement doit
          rester déclenchable au clavier et ne pas se produire sans action de l'utilisateur. */}
      {/* Le bouton reste monté pendant le chargement pour garder le focus (RGAA 12.8). aria-disabled
          plutôt que disabled : un bouton désactivé perd le focus. */}
      {hasNextPage && (
        <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", mt: fr.spacing("4v") }}>
          <Button
            priority="secondary"
            nativeButtonProps={{ "aria-disabled": isFetchingNextPage }}
            onClick={() => {
              if (isFetchingNextPage) return
              focusHitIndexRef.current = allHits.length
              fetchNextPage()
            }}
          >
            {isFetchingNextPage ? "Chargement…" : "Voir plus de résultats"}
          </Button>
        </Box>
      )}
      {truncatedHint && <Typography sx={{ mt: fr.spacing("4v"), textAlign: "center", color: fr.colors.decisions.text.mention.grey.default }}>{truncatedHint}</Typography>}
      <LiveStatus message={loadMoreStatus} />
    </Box>
  )
}
