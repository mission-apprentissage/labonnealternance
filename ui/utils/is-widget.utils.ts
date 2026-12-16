/**
 * Script inline du <head> : marque <html> dès le parsing quand la page est dans une iframe. La classe
 * `lba-hidden-in-widget` (application.css) masque ainsi au premier rendu ce que useIsWidget ne retire
 * qu'après l'hydratation, sans décaler la page hors widget.
 */
export const WIDGET_FRAME_SCRIPT = `if(window.self!==window.top)document.documentElement.setAttribute("data-lba-widget","")`

/** Page dans une iframe (widget embarqué chez un partenaire). Même test que WIDGET_FRAME_SCRIPT. */
export const isWidget = () => {
  if (typeof window === "undefined") return false
  return window.self !== window.top
}
