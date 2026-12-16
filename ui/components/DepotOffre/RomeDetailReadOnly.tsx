import { fr } from "@codegouvfr/react-dsfr"
import Accordion from "@codegouvfr/react-dsfr/Accordion"
import styled from "@emotion/styled"
import { Box, Typography } from "@mui/material"
import type { IReferentielRomeForJobJson } from "shared"

const CompetencesGroupDiv = styled.div`
  margin-bottom: 20px;

  .competences-group-title {
    font-size: 16px;
    line-height: 24px;
    font-weight: 700;
    margin-bottom: 12px;
  }

  li {
    margin-left: 24px;
  }
`

// Les compétences forment une liste : un <li> hors <ul>/<ol> rend un document invalide (RGAA 8.2)
// et prive les lecteurs d'écran du nombre d'éléments. Marges neutralisées pour conserver le rendu
// d'origine, qui reposait sur le seul `margin-left` des <li>.
const CompetencesList = styled.ul`
  margin: 0;
  padding: 0;
`

export const RomeDetailReadOnly = ({
  appellation,
  romeReferentiel: { definition, acces_metier },
  competences,
}: {
  romeReferentiel: IReferentielRomeForJobJson
  competences: IReferentielRomeForJobJson["competences"]
  appellation: string
}) => {
  return (
    <Box>
      <Typography component="h2" sx={{ fontSize: "24px !important", lineHeight: "32px !important", fontWeight: 700, mb: fr.spacing("6v") }}>
        Description
      </Typography>
      <Typography sx={{ fontSize: "12px", mb: fr.spacing("6v") }}>La fiche métier se base sur la classification ROME de France Travail</Typography>
      <Typography component="h3" sx={{ fontSize: "20px !important", lineHeight: "32px !important", fontWeight: 700, mb: fr.spacing("4v") }}>
        {appellation}
      </Typography>
      <Accordion titleAs="h4" defaultExpanded={true} id="metier" label="Descriptif du métier">
        {definition}
      </Accordion>
      {competences?.savoir_etre_professionnel && (
        <Accordion titleAs="h4" defaultExpanded={true} id="qualites" label="Qualités souhaitées pour ce métier">
          <CompetencesGroupDiv>
            <CompetencesList>
              {competences.savoir_etre_professionnel.map(({ libelle }) => (
                <li key={libelle}>{libelle}</li>
              ))}
            </CompetencesList>
          </CompetencesGroupDiv>
        </Accordion>
      )}
      {competences?.savoir_faire && (
        <Accordion titleAs="h4" id="competences" label="Compétences qui seront acquises durant l’alternance">
          {competences.savoir_faire.map(({ libelle, items = [] }) => (
            <CompetencesGroupDiv key={libelle}>
              <Typography component="h5" className="competences-group-title">
                {libelle}
              </Typography>
              <CompetencesList>
                {items.map(({ libelle }) => (
                  <li key={libelle}>{libelle}</li>
                ))}
              </CompetencesList>
            </CompetencesGroupDiv>
          ))}
        </Accordion>
      )}
      {competences?.savoirs?.length ? (
        <Accordion titleAs="h4" id="techniques" label="Domaines et techniques de travail">
          {competences.savoirs.map(({ libelle, items = [] }) => (
            <CompetencesGroupDiv key={libelle}>
              <Typography component="h5" className="competences-group-title">
                {libelle}
              </Typography>
              <CompetencesList>
                {items.map(({ libelle }) => (
                  <li key={libelle}>{libelle}</li>
                ))}
              </CompetencesList>
            </CompetencesGroupDiv>
          ))}
        </Accordion>
      ) : null}

      <Accordion titleAs="h4" id="accessibilite" label="À qui ce métier est-il accessible ?">
        <Typography>{acces_metier}</Typography>
      </Accordion>
    </Box>
  )
}
