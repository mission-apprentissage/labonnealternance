import { Link } from "@mui/material"
import { PsstBlock } from "@/components/ItemDetail/PsstBlock"

const CONSEILS_ENTRETIEN_URL = "https://dinum.didask.com/courses/demonstration/60d21bf5be76560000ae916e"

/**
 * Encart « Psst ! » renvoyant vers les conseils de préparation à l'entretien.
 * Rendu à l'identique en bas des quatre fiches offre : LBA, CFA, GEIQ et partenaire.
 */
export function ConseilsEntretienBlock() {
  return (
    <PsstBlock>
      Pour convaincre l'entreprise de vous embaucher,{" "}
      <Link href={CONSEILS_ENTRETIEN_URL} target="_blank" rel="noopener noreferrer" underline="always">
        on vous donne des conseils ici pour vous aider !<span className="fr-sr-only"> - nouvelle fenêtre</span>
      </Link>
    </PsstBlock>
  )
}
