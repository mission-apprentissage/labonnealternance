import { fr } from "@codegouvfr/react-dsfr"
import Accordion from "@codegouvfr/react-dsfr/Accordion"
import { Box, List, ListItem, Stack, Typography } from "@mui/material"
import Image from "next/image"
import { useEffect } from "react"
import type { ILbaItemLbaCompanyJson } from "shared"
import { DsfrLink } from "@/components/dsfr/DsfrLink"
import { EmployeurPresentationBlock } from "@/components/ItemDetail/ItemDetailServices/EmployeurPresentationBlock"
import { getCompanyGoogleSearchLink } from "@/components/ItemDetail/ItemDetailServices/get-company-google-search-link"
import { notifyJobDetailViewV3 } from "@/utils/api"
import { SendPlausibleEvent } from "@/utils/plausible"

const RecruteurLbaDetail = ({ recruteurLba, jobSearchedByUser }: { recruteurLba: ILbaItemLbaCompanyJson; jobSearchedByUser: string | null }) => {
  useEffect(() => {
    SendPlausibleEvent("Affichage - Fiche emploi", {
      partner_label: recruteurLba.ideaType,
      info_fiche: `${recruteurLba?.company?.siret}${jobSearchedByUser ? ` - ${jobSearchedByUser}` : ""}`,
    })
    notifyJobDetailViewV3(recruteurLba)
  }, [recruteurLba?.company?.siret])

  return (
    <Box sx={{ mx: { xs: 0, md: "auto" } }}>
      <Box sx={{ pt: 2, pb: 3, px: 3, position: "relative", bgcolor: "white", mt: fr.spacing("6v") }}>
        <Typography variant="h4" component="h2" sx={{ mb: fr.spacing("4v"), color: fr.colors.decisions.text.actionHigh.blueFrance.default }}>
          Comment fonctionnent les candidatures spontanées La bonne alternance ?
        </Typography>
        <Stack
          direction={{ xs: "column", md: "row" }}
          sx={{
            display: "flex",
            alignItems: "center",
          }}
        >
          <Box>
            <Typography>Nous sélectionnons pour vous des entreprises dont nous jugeons qu’il est possible qu’elles recrutent des alternants.</Typography>
            <Typography sx={{ mb: fr.spacing("6v") }}>
              <strong>L’entreprise {recruteurLba?.company?.name} n’a pas déposé d’offre mais serait susceptible de recruter.</strong> Renseignez-vous sur ses activités et les
              métiers qu’elle exerce avant de soumettre votre candidature spontanée.
            </Typography>
            <Typography sx={{ fontWeight: 700 }}>Les candidats envoyant des candidatures spontanées ont plus de chance de trouver un employeur.</Typography>
          </Box>
          <Box
            sx={{
              px: fr.spacing("4v"),
              paddingTop: fr.spacing("4v"),
              paddingBottom: fr.spacing("2v"),
            }}
          >
            <Image style={{ minWidth: 194 }} src="/images/lba_recruteur_advice.svg" width={194} height={131} alt="" aria-hidden={true} />
          </Box>
        </Stack>
      </Box>

      <EmployeurPresentationBlock
        title={`Présentation de l'entreprise ${recruteurLba?.company?.name ?? ""}`}
        item={recruteurLba}
        emptyStateText=""
        showPhone
        showGoogleSearch={true}
      />

      <Box sx={{ pt: 2, pb: 3, px: 3, position: "relative", bgcolor: "white", mt: fr.spacing("6v") }}>
        <Typography variant="h4" component="h2" sx={{ mb: fr.spacing("4v"), color: fr.colors.decisions.text.actionHigh.blueFrance.default }}>
          Comment candidater ?
        </Typography>

        <Box
          component="ol"
          className={fr.cx("fr-accordions-group")}
          // En contraste forcé, le DSFR retire la bordure doublée par `.fr-accordion + .fr-accordion`, que les li rendent inopérant.
          sx={{ m: 0, p: 0, "@media (forced-colors: active)": { "& > li + li > .fr-accordion": { borderTop: "none" } } }}
        >
          <li>
            <Accordion label="1. Renseignez-vous sur l’entreprise" defaultExpanded>
              <Typography>
                Avant de candidater, il est indispensable de prendre le temps de vous renseigner sur les activités de l'entreprise.{" "}
                <DsfrLink href={getCompanyGoogleSearchLink(recruteurLba)}>Démarrez une recherche</DsfrLink> et visitez son site internet. Posez-vous les questions suivantes :
              </Typography>
              <List sx={{ pl: fr.spacing("6v"), listStyleType: "disc", "& .MuiListItem-root": { display: "list-item" } }}>
                <ListItem>Est-ce que les activités de l’entreprise correspondent au métier que je souhaite exercer, en lien avec ma formation ?</ListItem>
                <ListItem>Pourquoi cette entreprise plutôt que ses concurrents ?</ListItem>
                <ListItem>Quelles compétences souhaiteriez-vous développer en intégrant cette entreprise ?</ListItem>
                <ListItem>Parmi mes qualités, lesquelles pourraient être utiles à cette entreprise ?</ListItem>
              </List>
            </Accordion>
          </li>
          <li>
            <Accordion label="2. Préparez votre candidature spontanée">
              <Typography sx={{ mb: fr.spacing("6v") }}>
                Après une recherche approfondie sur l'entreprise, personnalisez votre lettre de motivation en précisant tout d'abord pourquoi elle vous intéresse particulièrement :
                son domaine d'activité, ses valeurs, etc.
                <br />
                Mettez ensuite en avant vos qualités en lien avec le métier recherché. Puis terminez en exposant ce que vous pensez apporter à l'entreprise lors de votre
                alternance. Adaptez également votre CV.
              </Typography>
              <Typography sx={{ mb: fr.spacing("6v") }}>
                Pour cela, le service <DsfrLink href="https://diagoriente.beta.gouv.fr/">Diagoriente</DsfrLink> vous aide à valoriser vos compétences sur votre CV sur la base de
                vos expériences et vos centres d'intérêt.
              </Typography>
              <Typography>Pour rendre votre CV plus beau et professionnel, vous pouvez utiliser ces outils gratuits :</Typography>
              <List sx={{ pl: fr.spacing("6v"), listStyleType: "disc", "& .MuiListItem-root": { display: "list-item" } }}>
                <ListItem>
                  <DsfrLink href="https://cv.clicnjob.fr/">https://cv.clicnjob.fr/</DsfrLink>
                </ListItem>
                <ListItem>
                  <DsfrLink href="https://cvdesignr.com/fr">https://cvdesignr.com/fr</DsfrLink>
                </ListItem>
                <ListItem>
                  <DsfrLink href="https://www.canva.com/fr_fr/creer/cv/">https://www.canva.com/fr_fr/creer/cv/</DsfrLink>
                </ListItem>
              </List>
            </Accordion>
          </li>
          <li>
            <Accordion label="3. Anticiper la suite">
              <Typography sx={{ mb: fr.spacing("6v") }}>
                Une fois votre candidature envoyée, notez-vous un rappel pour pouvoir relancer l'entreprise dans 10 jours si vous n'avez pas de réponse d'ici là.
              </Typography>
              <Typography component="h4" sx={{ fontWeight: 700, color: "inherit" }}>
                Vous ne recevez pas de réponse ?
              </Typography>
              <Typography>Voici un exemple de relance par téléphone :</Typography>
              <Typography component="blockquote" sx={{ m: 0, mb: fr.spacing("6v"), fontStyle: "italic", color: "#6A6A6A" }}>
                "Bonjour,
                <br />
                Je suis [Prénom Nom]. Je vous appelle car je vous ai envoyé ma candidature par mail le [jour/mois] pour un poste d'apprenti [intitulé du poste visé]. N'ayant pas
                reçu de réponse, je me permets de vous relancer car je suis vraiment très intéressé·e par votre entreprise. Je serai heureux·se de vous expliquer plus en détail ma
                motivation lors d'un rendez-vous. Pourriez-vous me dire à qui je dois m'adresser pour savoir où en est ma candidature et quand puis-je espérer recevoir une réponse
                ?"
              </Typography>
              <Typography component="h4" sx={{ fontWeight: 700, color: "inherit" }}>
                Vous avez une proposition d'entretien ?
              </Typography>
              <Typography>Préparez-vous avec ce quizz interactif :</Typography>
              <List sx={{ pl: fr.spacing("6v"), listStyleType: "disc", "& .MuiListItem-root": { display: "list-item" } }}>
                <ListItem>
                  <DsfrLink href="https://dinum-beta.didask.com/courses/demonstration/60d1adbb877dae00003f0eac">Préparer un entretien avec un employeur</DsfrLink>
                </ListItem>
              </List>
            </Accordion>
          </li>
        </Box>
      </Box>
    </Box>
  )
}
export default RecruteurLbaDetail
