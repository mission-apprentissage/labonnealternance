"use client"

import { fr } from "@codegouvfr/react-dsfr"
import Button from "@codegouvfr/react-dsfr/Button"
import { Box, Divider, Grid, List, ListItem, Skeleton, Stack, Typography } from "@mui/material"
import Image from "next/image"
import { useEffect, useRef, useState } from "react"
import { LiveStatus } from "@/app/_components/LiveStatus"
import { useSimulateur } from "@/app/(landing-pages)/salaire-alternant/context/SimulateurContext"
import type { AnneeSimulation, InputSimulation, OutputSimulation } from "@/services/simulateur-alternant"
import { pluralize } from "@/utils/strutils"

const AnneeSimulationCard = ({ simulation, index }: { simulation: AnneeSimulation; index: number }) => {
  const annee: string = index === 0 ? "1ère année" : `${index + 1}e année`
  return (
    <Grid container border={`1px solid ${fr.colors.decisions.border.actionLow.blueFrance.default}`} borderRadius={2} spacing={0} mb={3}>
      <Grid
        size={{ xs: 12, md: 12 }}
        sx={{
          backgroundColor: fr.colors.decisions.background.open.blueFrance.default,
          borderBottom: `1px solid ${fr.colors.decisions.border.actionLow.blueFrance.default}`,
        }}
        p={fr.spacing("3v")}
        py={fr.spacing("1v")}
      >
        <Typography component="h3" color={fr.colors.decisions.text.title.grey.default} fontWeight={700}>
          {annee}
        </Typography>
      </Grid>
      <Grid
        container
        size={{ xs: 12, md: 12 }}
        p={fr.spacing("3v")}
        py={fr.spacing("1v")}
        spacing={0}
        sx={{ backgroundColor: "white", borderBottom: `1px solid ${fr.colors.decisions.border.actionLow.blueFrance.default}` }}
      >
        <Grid size={{ xs: 12, md: 6 }} my={"auto"}>
          <Typography color={fr.colors.decisions.text.default.grey.default}>Salaire net après exonération</Typography>
        </Grid>
        <Grid container size={{ xs: 12, md: 6 }}>
          <Grid size={{ xs: 12, md: 12 }}>
            <Typography color={fr.colors.decisions.text.default.grey.default} fontWeight={"bold"} fontSize={"1.125rem"}>
              Entre {simulation.salaireMensuelNet.min.toLocaleString("fr-FR")} et {simulation.salaireMensuelNet.max.toLocaleString("fr-FR")} €/mois
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, md: 12 }}>
            <Typography variant="body2" color={fr.colors.decisions.text.default.grey.default}>
              Soit entre {simulation.salaireAnnuelNet.min.toLocaleString("fr-FR")} et {simulation.salaireAnnuelNet.max.toLocaleString("fr-FR")} €/an
            </Typography>
          </Grid>
        </Grid>
      </Grid>
      <Grid
        container
        size={{ xs: 12, md: 12 }}
        p={fr.spacing("3v")}
        py={fr.spacing("1v")}
        spacing={0}
        sx={{
          backgroundColor: "white",
        }}
      >
        <Grid size={{ xs: 12, md: 6 }} my={"auto"}>
          <Typography color={fr.colors.decisions.text.default.grey.default}>Salaire brut</Typography>
        </Grid>
        <Grid container size={{ xs: 12, md: 6 }}>
          <Grid size={{ xs: 12, md: 12 }}>
            <Typography color={fr.colors.decisions.text.default.grey.default} fontWeight={"bold"} fontSize={"1.125rem"}>
              {simulation.salaireMensuelBrut.max.toLocaleString("fr-FR")} €/mois
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, md: 12 }}>
            <Typography variant="body2" color={fr.colors.decisions.text.default.grey.default}>
              Soit {simulation.salaireAnnuelBrut.max.toLocaleString("fr-FR")} €/an
            </Typography>
          </Grid>
        </Grid>
      </Grid>
    </Grid>
  )
}

const ExplicationsSalaire = ({ inputSimulation }: { inputSimulation: InputSimulation }) => {
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color={fr.colors.decisions.text.title.grey.default} gutterBottom>
        Les données du simulateur sont présentées à des fins d'illustration. Elles ne prennent pas en compte :
      </Typography>
      <List sx={{ listStyleType: "disc", pl: 2, mb: 2 }} disablePadding dense>
        <ListItem sx={{ display: "list-item" }} disableGutters>
          <Typography variant="body2" color={fr.colors.decisions.text.title.grey.default}>
            La succession avec un précédent contrat en alternance
          </Typography>
        </ListItem>
        <ListItem sx={{ display: "list-item" }} disableGutters>
          <Typography variant="body2" color={fr.colors.decisions.text.title.grey.default}>
            Un éventuel changement de tranche d'âge en cours d'année
          </Typography>
        </ListItem>
        <ListItem sx={{ display: "list-item" }} disableGutters>
          <Typography variant="body2" color={fr.colors.decisions.text.title.grey.default}>
            Des primes versées par l'employeur par-delà le salaire réglementaire, tickets restaurants, remboursement domicile-travail, ... qui augmenteraient le salaire présenté
          </Typography>
        </ListItem>
      </List>
      {inputSimulation.typeContrat === "apprentissage" && (
        <Typography variant="body2" color={fr.colors.decisions.text.title.grey.default} gutterBottom>
          L'apprenti est exonéré de la totalité des cotisations salariales d'origine légale et conventionnelle pour la part de sa rémunération à 50% dans le privé et 100% dans le
          public.
        </Typography>
      )}
      <Typography variant="body2" color={fr.colors.decisions.text.title.grey.default} gutterBottom>
        Dans cette simulation, le salaire de référence utilisé est le minimum réglementaire en vigueur au jour de la simulation.
      </Typography>
      <Typography variant="body2" color={fr.colors.decisions.text.title.grey.default} gutterBottom>
        Certaines conventions collectives peuvent prévoir un revenu minimum plus élevé pour l’alternant. L'employeur reste libre de proposer un salaire supérieur à celui-ci.
      </Typography>
      <Typography variant="body2" color={fr.colors.decisions.text.title.grey.default} gutterBottom>
        Les apprentis du secteur public travaillant pour la fonction publique de l'État (ministère, CNIL...) seront exonérés à 100% de leur cotisations salariales. Leurs salaire
        net sera donc égal au salaire brut.
      </Typography>
    </Stack>
  )
}

const Loader = ({ simulation }: { simulation: OutputSimulation }) => {
  return (
    <>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 12 }}>
          {simulation.anneesSimulation.map((_anneeSimulation, index) => (
            <Skeleton key={index} variant="rectangular" height={146} sx={{ my: fr.spacing("2w") }} />
          ))}
        </Grid>
        <Grid size={{ xs: 12, md: 12 }}>
          <Skeleton variant="rectangular" height={300} />
        </Grid>
      </Grid>
    </>
  )
}

export const ResultatSimulation = () => {
  const { simulation } = useSimulateur()
  const [isLoading, setIsLoading] = useState(false)
  const resultatRef = useRef<HTMLDivElement>(null)

  // Affichage d'un loader lors d'une nouvelle simulation
  useEffect(() => {
    if (simulation) {
      resultatRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
      setIsLoading(true)
      // Simulation d'un temps de chargement
      const timer = setTimeout(() => {
        setIsLoading(false)
      }, 500)
      return () => clearTimeout(timer)
    }
  }, [simulation])

  // Le formulaire reste en place et scrollIntoView ne déplace pas le focus : le résultat est annoncé.
  const simulationStatus = !simulation
    ? ""
    : isLoading
      ? "Calcul de la simulation en cours"
      : `Simulation terminée : ${pluralize(simulation.anneesSimulation.length, "année détaillée", "années détaillées")} sous « Votre simulation »`

  return (
    <Box py={2}>
      <LiveStatus message={simulationStatus} />
      <Box ref={resultatRef} sx={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 1 }}>
        <Box display={{ md: "flex", xs: "none" }}>
          <Image width={10} height={25} src="/images/triangle.svg" alt="" aria-hidden="true" />
        </Box>
        <Typography variant="h2" color={fr.colors.decisions.text.title.blueFrance.default} gutterBottom p={{ xs: 2, md: 0 }}>
          Votre simulation :
        </Typography>
      </Box>
      <Box p={2}>
        {simulation ? (
          isLoading ? (
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 12 }}>
                <Loader simulation={simulation} />
              </Grid>
            </Grid>
          ) : (
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 12 }}>
                {simulation.anneesSimulation.map((anneeSimulation, index) => (
                  <AnneeSimulationCard key={index} simulation={anneeSimulation} index={index} />
                ))}
              </Grid>
              <Grid size={{ xs: 12, md: 12 }}>
                <ExplicationsSalaire inputSimulation={simulation.inputSimulation} />
              </Grid>
              <Grid size={{ xs: 12, md: 12 }} display={"flex"} justifyContent={"center"}>
                <Button
                  linkProps={{ href: "/recherche?mode=emplois&utm_source=lba&utm_medium=website&utm_campaign=lba_simulateur" }}
                  priority="secondary"
                  iconId="fr-icon-arrow-right-line"
                  iconPosition="right"
                >
                  Découvrir les entreprises qui recrutent
                </Button>
              </Grid>
            </Grid>
          )
        ) : (
          // Flex qui passe à la ligne plutôt que grille : l'illustration (200 px) déborde d'une colonne md:4 sur tablette (#6135).
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2 }}>
            <Box sx={{ flex: "0 1 200px", maxWidth: "100%" }}>
              <Image width={200} height={130} src="/images/calculatrice_simulateur.svg" alt="" aria-hidden="true" style={{ display: "block", maxWidth: "100%", height: "auto" }} />
            </Box>
            <Typography color={fr.colors.decisions.text.default.grey.default} sx={{ flex: "1 1 240px", minWidth: 0 }}>
              Complétez les informations demandées pour avoir l’estimation de votre rémunération. Ces critères entrent dans l’équation pour déterminer votre salaire en alternance.
            </Typography>
          </Box>
        )}
      </Box>
    </Box>
  )
}
