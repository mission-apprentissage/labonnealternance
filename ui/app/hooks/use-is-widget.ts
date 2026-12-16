"use client"

import { useEffect, useState } from "react"
import { isWidget as detectWidget } from "@/utils/is-widget.utils"

/**
 * Version React d'isWidget, pour le rendu des composants (pages détail, layout recherche).
 *
 * Vaut `false` jusqu'au montage : la détection se fait côté client (sinon hydration mismatch,
 * `window` n'existant pas côté serveur). Pour ne pas afficher brièvement un élément dans le widget,
 * lui donner la classe `lba-hidden-in-widget` (cf. WIDGET_FRAME_SCRIPT).
 */
export function useIsWidget() {
  const [isWidget, setIsWidget] = useState(false)

  useEffect(() => {
    setIsWidget(detectWidget())
  }, [])

  return isWidget
}
