import { fr } from "@codegouvfr/react-dsfr"
import Alert from "@codegouvfr/react-dsfr/Alert"
import Button from "@codegouvfr/react-dsfr/Button"
import Input from "@codegouvfr/react-dsfr/Input"
import { Box, Typography } from "@mui/material"
import type { FormEvent } from "react"
import { useRef, useState } from "react"
import type { ILbaItemLbaCompanyJson, ILbaItemLbaJobJson, ILbaItemPartnerJobJson } from "shared"
import { BusinessErrorCodes } from "shared/constants/error-codes"
import ModalCloseButton from "@/app/_components/ModalCloseButton"
import { ModalTitle } from "@/app/_components/Title/ModalTitle"
import { DsfrLink } from "@/components/dsfr/DsfrLink"
import { useApplyLater, validateApplyLaterEmail } from "./services/apply-later"

const getApiErrorMessage = (error: unknown) => {
  const message = error instanceof Error ? error.message : ""
  if (message === BusinessErrorCodes.BURNER) return "Les adresses e-mail temporaires ne sont pas acceptées. Utilisez une adresse e-mail permanente."
  if (message === BusinessErrorCodes.EXPIRED || message === BusinessErrorCodes.NOTFOUND) return "Cette offre n'est plus disponible."
  return "L'envoi a échoué. Veuillez réessayer dans quelques instants."
}

const stepSx = { px: { xs: fr.spacing("4v"), md: fr.spacing("8v") }, pt: { xs: fr.spacing("4v"), md: fr.spacing("5v") }, pb: fr.spacing("8v") } as const

const CloseRow = ({ onClose }: { onClose: () => void }) => (
  <Box sx={{ display: "flex", justifyContent: "flex-end", mr: { xs: 0, md: -2 }, mb: fr.spacing("4v") }}>
    <ModalCloseButton onClose={onClose} />
  </Box>
)

export const ApplyLaterStep = ({
  titleId,
  item,
  isSpontaneous,
  fromWidget,
  initialEmail,
  onSent,
  onQuit,
}: {
  titleId: string
  item: ILbaItemLbaJobJson | ILbaItemLbaCompanyJson | ILbaItemPartnerJobJson
  isSpontaneous: boolean
  fromWidget: boolean
  initialEmail: string
  onSent: (email: string) => void
  onQuit: () => void
}) => {
  const [email, setEmail] = useState(initialEmail)
  const [validationError, setValidationError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { mutate, isPending, error, reset } = useApplyLater(item)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const emailError = validateApplyLaterEmail(email)
    setValidationError(emailError)
    if (emailError) {
      inputRef.current?.focus()
      return
    }
    const trimmedEmail = email.trim()
    mutate(trimmedEmail, { onSuccess: () => onSent(trimmedEmail) })
  }

  return (
    <Box sx={stepSx}>
      {!fromWidget && <CloseRow onClose={onQuit} />}
      <ModalTitle id={titleId} focusOnMount sx={{ mb: fr.spacing("5v") }}>
        Vous souhaitez postuler plus tard ?
      </ModalTitle>
      <Typography sx={{ mb: fr.spacing("5v") }}>
        {isSpontaneous
          ? "Recevez le lien de cette entreprise par e-mail pour lui envoyer votre candidature spontanée quand vous serez prêt(e)."
          : "Recevez le lien de cette offre par e-mail pour revenir postuler quand vous serez prêt(e)."}
      </Typography>
      <form noValidate onSubmit={onSubmit}>
        <Input
          label="E-mail (obligatoire)"
          hintText="Format attendu : nom@domaine.fr"
          state={validationError ? "error" : "default"}
          stateRelatedMessage={validationError ?? undefined}
          nativeInputProps={{
            ref: inputRef,
            type: "email",
            name: "email",
            autoComplete: "email",
            required: true,
            // react-dsfr ne pose pas aria-invalid sur un champ en erreur.
            "aria-invalid": validationError ? true : undefined,
            value: email,
            onChange: (event) => {
              setEmail(event.target.value)
              setValidationError(null)
              reset()
            },
          }}
        />
        {error && <Alert severity="error" small description={getApiErrorMessage(error)} style={{ marginBottom: fr.spacing("5v") }} />}
        <Box
          sx={{
            display: "flex",
            gap: fr.spacing("3v"),
            justifyContent: "flex-end",
            flexWrap: "wrap",
            flexDirection: { xs: "column-reverse", md: "row" },
            "& .fr-btn": { justifyContent: { xs: "center", md: "flex-start" }, width: { xs: "100%", md: "auto" } },
          }}
        >
          <Button type="button" priority="secondary" onClick={onQuit}>
            {fromWidget ? "Non merci, revenir au formulaire" : "Non merci, quitter"}
          </Button>
          <Button type="submit" iconId="fr-icon-mail-send-line" iconPosition="left" disabled={isPending}>
            Recevoir le lien par e-mail
          </Button>
        </Box>
      </form>
      <Typography sx={{ mt: fr.spacing("5v"), fontSize: "12px", lineHeight: "20px", color: fr.colors.decisions.text.mention.grey.default }}>
        Votre adresse sert uniquement à vous envoyer ce lien. Elle est supprimée après l'envoi.{" "}
        <DsfrLink href="/politique-de-confidentialite" external>
          Politique de confidentialité
        </DsfrLink>
      </Typography>
    </Box>
  )
}

export const ApplyLaterSent = ({
  titleId,
  email,
  isSpontaneous,
  fromWidget,
  onClose,
}: {
  titleId: string
  email: string
  isSpontaneous: boolean
  fromWidget: boolean
  onClose: () => void
}) => (
  <Box sx={stepSx}>
    {!fromWidget && <CloseRow onClose={onClose} />}
    <ModalTitle id={titleId} focusOnMount sx={{ mb: fr.spacing("5v") }}>
      C'est envoyé
    </ModalTitle>
    <Alert
      severity="success"
      small
      description={`Le lien ${isSpontaneous ? "de l’entreprise" : "de l’offre"} a été envoyé à ${email}.`}
      style={{ marginBottom: fr.spacing("5v") }}
    />
    <Typography sx={{ mb: fr.spacing("5v") }}>Vous ne trouvez pas l'e-mail ? Pensez à vérifier vos courriers indésirables.</Typography>
    <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
      <Button priority="secondary" onClick={onClose}>
        {fromWidget ? "Retour au formulaire" : isSpontaneous ? "Retour à l'entreprise" : "Retour à l'offre"}
      </Button>
    </Box>
  </Box>
)
