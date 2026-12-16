"use client"

import SkipLinks from "@codegouvfr/react-dsfr/SkipLinks"
import { Box } from "@mui/material"
import { createContext, type ReactNode, useContext } from "react"
import { footerId, headerId, zoneScopedId } from "@/app/_components/zone-ids"
import { useIsWidget as useDetectWidget } from "@/app/hooks/use-is-widget"

const IsWidgetContext = createContext(false)

// Lecture de la détection widget partagée à tout le sous-arbre recherche (une seule détection pour N consommateurs).
export function useIsWidget() {
  return useContext(IsWidgetContext)
}

export function RechercheLayoutClient({ header, children }: { header: ReactNode; children: ReactNode }) {
  const isWidget = useDetectWidget()

  // En widget, le header (et donc son id) n'est pas rendu : le lien "Menu" ciblerait une ancre inexistante.
  const menuLink = isWidget ? [] : [{ label: "Menu", anchor: `#${headerId("recherche")}` }]
  const footerLink = [{ label: "Pied de page", anchor: `#${footerId("recherche")}` }]

  return (
    <>
      {/* Deux jeux de SkipLinks selon le breakpoint : desktop et mobile sont deux arbres DOM
              disjoints (l'un `display: none` selon la largeur, cf. plus bas) — un seul id ne peut
              pas cibler les deux à la fois, donc chaque jeu pointe vers les ids de SA branche et
              n'est lui-même atteignable au clavier que sur son propre breakpoint. */}
      <Box sx={{ display: { xs: "none", lg: "block" } }}>
        <SkipLinks
          links={[
            ...menuLink,
            { label: "Recherche", anchor: `#${zoneScopedId("recherche", "search-form")}` },
            { label: "Résultat de la recherche", anchor: `#${zoneScopedId("recherche", "search-content-container")}` },
            ...footerLink,
          ]}
        />
      </Box>
      <Box sx={{ display: { xs: "block", lg: "none" } }}>
        <SkipLinks
          links={[
            ...menuLink,
            { label: "Recherche", anchor: `#${zoneScopedId("recherche", "search-form-mobile")}` },
            { label: "Résultat de la recherche", anchor: `#${zoneScopedId("recherche", "search-content-container-mobile")}` },
            ...footerLink,
          ]}
        />
      </Box>

      <IsWidgetContext.Provider value={isWidget}>
        {/* Rendu par défaut : le masquer jusqu'à la détection décalerait toute la page hors widget. En
            widget, la classe le cache dès le premier rendu (cf. WIDGET_FRAME_SCRIPT). */}
        {!isWidget && <div className="lba-hidden-in-widget">{header}</div>}
        {children}
      </IsWidgetContext.Provider>
    </>
  )
}
