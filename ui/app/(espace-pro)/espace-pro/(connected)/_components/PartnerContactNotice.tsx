import { fr } from "@codegouvfr/react-dsfr"
import { Typography } from "@mui/material"

/** Finalité des coordonnées d'une entreprise partenaire, affichée au-dessus des champs de contact (#5438). */
export const PartnerContactNotice = () => (
  <>
    <Typography className={fr.cx("fr-text--lg")} sx={{ mb: fr.spacing("2v"), color: fr.colors.decisions.text.default.info.default }}>
      <strong>Important :</strong> indiquez les coordonnées d’une personne de l’entreprise partenaire, pas celles de votre CFA.
    </Typography>
    <Typography className={fr.cx("fr-text--lg")} sx={{ mb: fr.spacing("6v") }}>
      Ces informations ne seront pas visibles sur l’offre. Elles sont réservées à l’équipe La bonne alternance, qui opère des contrôles :{" "}
      <strong>votre entreprise partenaire va être contactée par La bonne alternance</strong> afin de s’assurer de la conformité des offres proposées aux candidats. La transmission
      de données inexactes ou fausses pourra donner lieu à la suppression de l’entreprise et/ou à la désactivation de votre compte.
    </Typography>
  </>
)
