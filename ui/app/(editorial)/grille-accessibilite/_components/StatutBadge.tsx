import { fr } from "@codegouvfr/react-dsfr"
import type { StatutRgaa } from "@/rgaa/etat-criteres"

const LIBELLES_STATUT: Record<StatutRgaa, string> = {
  C: "Conforme",
  NC: "Non conforme",
  NA: "Non applicable",
  non_evalue: "Non évalué",
}

// Balisage DSFR écrit à la main : le Badge de react-dsfr tire un id de useId(), qui se répète d'une page à
// l'autre en Server Component (cf. DsfrBreadcrumb). Le statut se lit dans le texte ; la couleur, l'icône des
// badges success / error et la bordure pointillée de « Non évalué » ne font que le doubler.
export function StatutBadge({ statut }: { statut: StatutRgaa }) {
  return (
    <span
      className={fr.cx("fr-badge", "fr-badge--sm", { "fr-badge--success": statut === "C", "fr-badge--error": statut === "NC" })}
      style={statut === "non_evalue" ? { backgroundColor: "transparent", border: "1px dashed currentColor" } : undefined}
    >
      {LIBELLES_STATUT[statut]}
    </span>
  )
}
