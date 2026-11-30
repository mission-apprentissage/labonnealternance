import { fr } from "@codegouvfr/react-dsfr"
import { Box, Typography } from "@mui/material"
import type { Metadata } from "next"

import { Breadcrumb } from "@/app/_components/Breadcrumb"
import DefaultContainer from "@/app/_components/Layout/DefaultContainer"
import { DsfrLink } from "@/components/dsfr/DsfrLink"
import { ETAT_CRITERES } from "@/rgaa/etat-criteres"
import { METADATA } from "@/utils/routes.metadata.utils"
import { PAGES } from "@/utils/routes.utils"
import { formaterDate, formaterNombre } from "./_components/format-rgaa"
import { ThematiqueRgaa } from "./_components/ThematiqueRgaa"

export const metadata: Metadata = {
  title: METADATA.static.grilleAccessibilite().title,
  description: METADATA.static.grilleAccessibilite().description,
}

export default function GrilleAccessibilitePage() {
  const { synthese, perimetre, referentiel, miseAJour, thematiques } = ETAT_CRITERES
  const criteresApplicables = synthese.conformes + synthese.nonConformes

  return (
    <div>
      <Breadcrumb pages={[PAGES.static.accessibilite, PAGES.static.grilleAccessibilite]} />
      <DefaultContainer>
        <Box sx={{ mb: fr.spacing("10v") }}>
          <Typography component="h1" variant="h1" sx={{ mb: fr.spacing("4v") }}>
            Grille d'accessibilité
          </Typography>
          <p className={fr.cx("fr-text--lead")}>
            État de conformité de La bonne alternance au référentiel général d'amélioration de l'accessibilité (RGAA) {referentiel.version}, critère par critère.
          </p>
          <p>
            Mise à jour le <time dateTime={miseAJour}>{formaterDate(miseAJour)}</time>. Voir aussi la{" "}
            <DsfrLink href={PAGES.static.accessibilite.getPath()}>déclaration d'accessibilité</DsfrLink>.
          </p>

          <Typography component="h2" variant="h2" sx={{ mt: fr.spacing("8v"), mb: fr.spacing("4v") }}>
            Synthèse
          </Typography>
          <p className={fr.cx("fr-h4")}>Taux de conformité : {synthese.tauxConformite === null ? "non calculable" : `${formaterNombre(synthese.tauxConformite)} %`}</p>
          <ul>
            <li>{synthese.conformes} critères conformes</li>
            <li>{synthese.nonConformes} critères non conformes</li>
            <li>{synthese.nonApplicables} critères non applicables</li>
            <li>{synthese.nonEvalues} critères non évalués</li>
          </ul>

          <Typography component="h2" variant="h2" sx={{ mt: fr.spacing("8v"), mb: fr.spacing("4v") }}>
            Méthode
          </Typography>
          <ul>
            <li>
              Le taux de conformité est le nombre de critères conformes divisé par le nombre de critères applicables (conformes et non conformes). Les critères non applicables et
              non évalués n'entrent pas dans le calcul.
            </li>
            <li>
              Toutes les pages du site sont contrôlées : {perimetre.pagesControlees} pages au{" "}
              <time dateTime={perimetre.dateInventaire}>{formaterDate(perimetre.dateInventaire)}</time>, plus {perimetre.etats} pages d'erreur et de chargement. Le taux porte sur{" "}
              {perimetre.pagesComptees} d'entre elles : les pages d'administration, réservées à l'équipe, sont contrôlées mais hors score.
            </li>
            <li>Un critère est non conforme dès qu'une page comptée ne le respecte pas. Il ne redevient conforme qu'une fois corrigé sur toutes ces pages.</li>
            <li>La colonne « Vérification » donne, pour chaque critère, la date et la méthode du dernier contrôle.</li>
            <li>
              Intitulés des critères et des tests :{" "}
              <DsfrLink href={referentiel.source} external>
                référentiel RGAA {referentiel.version}
              </DsfrLink>
              .
            </li>
          </ul>

          <Typography component="h2" variant="h2" sx={{ mt: fr.spacing("8v"), mb: fr.spacing("4v") }}>
            Résultats par thématique
          </Typography>
          <div className={fr.cx("fr-accordions-group")}>
            {thematiques.map((thematique) => (
              <ThematiqueRgaa key={thematique.numero} thematique={thematique} criteresApplicables={criteresApplicables} />
            ))}
          </div>
        </Box>
      </DefaultContainer>
    </div>
  )
}
