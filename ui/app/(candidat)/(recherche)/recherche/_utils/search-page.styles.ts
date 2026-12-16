import { fr } from "@codegouvfr/react-dsfr"

/** Hauteur et fond de SearchPageClient, repris par le fallback de son Suspense (page.tsx) pour éviter un CLS. */
export const SEARCH_PAGE_ROOT_SX = {
  minHeight: "100dvh",
  backgroundColor: fr.colors.decisions.background.alt.grey.default,
} as const
