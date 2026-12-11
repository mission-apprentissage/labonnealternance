import { fr } from "@codegouvfr/react-dsfr"
import { Box } from "@mui/material"
import { useQueryClient } from "@tanstack/react-query"
import { useId } from "react"

import ClotureRecrutementForm, { type IClotureRecrutementPayload } from "@/app/(espace-pro)/_components/ClotureRecrutementForm"
import { useToast } from "@/app/hooks/useToast"
import { ModalReadOnly } from "@/components/ModalReadOnly"
import { cancelOffreFromAdmin } from "@/utils/api"
import { MATOMO_EVENTS, pushMatomoEvent } from "@/utils/matomo-utils"
import { refreshOffersTable } from "./refresh-offers-table"

export interface ConfirmationSuppressionOffreProps {
  isOpen: boolean
  onClose: () => void
  offre: { _id: string }
  initialMotif?: string
}

export default function ConfirmationSuppressionOffre(props: ConfirmationSuppressionOffreProps) {
  const toast = useToast()
  const client = useQueryClient()
  const { isOpen, onClose, offre, initialMotif } = props
  const titleId = useId()

  const submit = async (offreId: string, payload: IClotureRecrutementPayload) => {
    await cancelOffreFromAdmin(offreId, payload)
    pushMatomoEvent({ event: MATOMO_EVENTS.OFFER_DELETE_CONFIRMED })
    toast({
      title: `Offre supprimée.`,
      description: "Votre offre a bien été mise à jour.",
    })
    await Promise.all([
      refreshOffersTable(client),
      // La page des candidatures lit le statut de l'offre pour masquer ses boutons une fois l'offre clôturée.
      client.invalidateQueries({ queryKey: ["job-applications", offreId] }),
    ])
  }

  return (
    <ModalReadOnly isOpen={isOpen} onClose={onClose} ariaLabelledBy={titleId}>
      <Box sx={{ pb: fr.spacing("4v"), px: fr.spacing("4v") }}>
        <ClotureRecrutementForm titleId={titleId} offreId={offre._id} initialMotif={initialMotif} onSuccess={onClose} onCancel={onClose} submit={submit} />
      </Box>
    </ModalReadOnly>
  )
}
