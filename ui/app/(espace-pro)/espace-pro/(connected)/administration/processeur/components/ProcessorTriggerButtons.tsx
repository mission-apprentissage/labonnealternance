"use client"

import Button from "@codegouvfr/react-dsfr/Button"
import { Box, Typography } from "@mui/material"
import { useMutation } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import { LiveStatus } from "@/app/_components/LiveStatus"
import { publicConfig } from "@/config.public"
import { apiPost } from "@/utils/api.utils"

type TriggerableJob =
  | "processApplications"
  | "processRecruiterIntentions"
  | "processJobPartnersForApi"
  | "importCatalogueFormationJob"
  | "updateHandiEngagementForce"
  | "processSuggestionsNafLast24h"
  | "recruiterPendingApplicationsReminderWithoutDelaysJob"
  | "recruiterOfferExpirationReminderWithoutDelaysJob"

const JOBS: { name: TriggerableJob; label: string; confirmMessage?: string; hiddenInProduction?: boolean }[] = [
  { name: "processApplications", label: "Traitement des candidatures" },
  { name: "processRecruiterIntentions", label: "Émission des intentions recruteurs" },
  { name: "processJobPartnersForApi", label: "Traitement des offres partenaires (API)" },
  { name: "importCatalogueFormationJob", label: "Import catalogue des formations" },
  {
    name: "updateHandiEngagementForce",
    label: "Mise à jour de l'engagement handicap (force)",
    confirmMessage: "Ce job ignore le garde-fou de marge ±20% et peut supprimer des entrées du référentiel d'engagement handicap. Confirmer le déclenchement ?",
  },
  {
    name: "processSuggestionsNafLast24h",
    label: "Suggestions d'offres sur d'autres secteurs (dernières 24 h)",
    confirmMessage: "Ce job envoie l'email de suggestions aux nouveaux candidats des dernières 24 h qui ne l'ont pas encore reçu. Confirmer l'envoi ?",
    // Refusé en production côté serveur, cf. processSuggestionsNafLast24h
    hiddenInProduction: true,
  },
  {
    name: "recruiterPendingApplicationsReminderWithoutDelaysJob",
    label: "Relance des candidatures en attente (sans délais)",
    confirmMessage:
      "Ce job envoie la relance suivante (envoi 1, puis envoi 2) à chaque recruteur ayant au moins 10 candidatures en attente, sans attendre les délais. Confirmer l'envoi ?",
    // Refusé en production côté serveur, cf. recruiterPendingApplicationsReminderWithoutDelaysJob
    hiddenInProduction: true,
  },
  {
    name: "recruiterOfferExpirationReminderWithoutDelaysJob",
    label: "Relance avant expiration des offres (sans délais)",
    confirmMessage: "Ce job envoie les emails J-7 et J-1 avant expiration pour les 3 offres LBA actives les plus récentes, sans attendre l'échéance. Confirmer l'envoi ?",
    // Refusé en production côté serveur, cf. recruiterOfferExpirationReminderWithoutDelaysJob
    hiddenInProduction: true,
  },
]

const COOLDOWN_MS = 10_000

function TriggerButton({ name, label, confirmMessage }: { name: TriggerableJob; label: string; confirmMessage?: string }) {
  const [cooldown, setCooldown] = useState(false)
  const cooldownTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (cooldownTimeoutRef.current) clearTimeout(cooldownTimeoutRef.current)
    }
  }, [])

  const mutation = useMutation({
    mutationFn: () => apiPost("/_private/admin/processor/trigger", { body: { job: name } }),
    onSuccess: () => {
      setCooldown(true)
      if (cooldownTimeoutRef.current) clearTimeout(cooldownTimeoutRef.current)
      cooldownTimeoutRef.current = setTimeout(() => setCooldown(false), COOLDOWN_MS)
    },
  })

  const handleClick = () => {
    if (confirmMessage && !window.confirm(confirmMessage)) return
    mutation.mutate()
  }

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "12px" }}>
      <Button priority="primary" size="small" disabled={cooldown || mutation.isPending} onClick={handleClick}>
        {label}
      </Button>
      {mutation.isError && (
        <Typography role="alert" sx={{ fontSize: "12px", color: "#CE0500" }}>
          Erreur lors du déclenchement du job
        </Typography>
      )}
      {cooldown && <Typography sx={{ fontSize: "12px", color: "#18753C" }}>Ajouté en file d'attente</Typography>}
      <LiveStatus message={cooldown ? `${label} : ajouté en file d'attente` : ""} />
    </Box>
  )
}

export function ProcessorTriggerButtons() {
  return (
    <Box sx={{ my: "24px" }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Déclencher un job manuellement
      </Typography>
      <Box component="ul" className="fr-raw-list" sx={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {JOBS.filter(({ hiddenInProduction }) => !(hiddenInProduction && publicConfig.env === "production")).map((job) => (
          <li key={job.name}>
            <TriggerButton name={job.name} label={job.label} confirmMessage={job.confirmMessage} />
          </li>
        ))}
      </Box>
    </Box>
  )
}
