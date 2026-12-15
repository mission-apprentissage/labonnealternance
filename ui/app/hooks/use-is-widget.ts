"use client"

import { useEffect, useState } from "react"

/**
 * Détecte si la page est affichée dans une iframe (mode widget embarqué chez un partenaire).
 * Source de vérité unique de la détection widget, réutilisée partout (pages détail, layout recherche).
 *
 * Vaut `false` jusqu'au montage : la détection se fait côté client (sinon hydration mismatch,
 * `window` n'existant pas côté serveur). Pour ne pas afficher brièvement un élément dans le widget,
 * lui donner la classe `lba-hidden-in-widget` (cf. WIDGET_FRAME_SCRIPT).
 */
export function useIsWidget() {
  const [isWidget, setIsWidget] = useState(false)

  useEffect(() => {
    setIsWidget(window.self !== window.top)
  }, [])

  return isWidget
}
