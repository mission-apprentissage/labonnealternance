import type { CritereRgaa } from "@/rgaa/etat-criteres"

/** `2026-10-21` -> `21/10/2026`, sans passer par Date pour ne pas dépendre du fuseau. */
export const formaterDate = (date: string) => date.split("-").reverse().join("/")

/** La date de la grille est celle de la vérification, affichée à côté. */
export function libelleMethode(methode: string) {
  if (methode.startsWith("grille-dgefp-")) return "grille DGEFP"
  return { statique: "analyse du code", runtime: "test dans le navigateur", manuel: "contrôle manuel" }[methode] ?? methode
}

export const formaterNombre = (valeur: number) => valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 })

/** Effet du critère sur le taux global C / (C + NC) : chaque critère applicable y pèse 100 / (C + NC) points. */
export function libelleEffet(critere: CritereRgaa, criteresApplicables: number) {
  const poids = criteresApplicables === 0 ? 0 : 100 / criteresApplicables
  switch (critere.statut) {
    case "C":
      return `Compté conforme : ${formaterNombre(poids)} point`
    case "NC":
      return `0 point, ${formaterNombre(poids)} point une fois corrigé sur toutes les pages comptées`
    case "NA":
      return "Hors calcul : non applicable"
    case "non_evalue":
      return "Hors calcul : non évalué"
  }
}
