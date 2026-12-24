import { useMutation } from "@tanstack/react-query"
import type { ILbaItemLbaCompanyJson, ILbaItemLbaJobJson, ILbaItemPartnerJobJson } from "shared"
import { oldItemTypeToNewItemType } from "shared/constants/lbaitem"
import { z } from "zod"
import { apiPost } from "@/utils/api.utils"
import { sessionStorageGet, sessionStorageSet } from "@/utils/local-storage"
import { getMatomoJobOfferType, MATOMO_EVENTS, pushMatomoEvent } from "@/utils/matomo-utils"

type IApplyLaterItem = ILbaItemLbaJobJson | ILbaItemLbaCompanyJson | ILbaItemPartnerJobJson

export type ApplyLaterSource = "button" | "close"

const EMPTY_EMAIL_MESSAGE = "Saisissez votre adresse e-mail."
const INVALID_EMAIL_MESSAGE = "Saisissez une adresse e-mail valide, par exemple : nom@domaine.fr"

export const validateApplyLaterEmail = (email: string): string | null => {
  const trimmed = email.trim()
  if (!trimmed) return EMPTY_EMAIL_MESSAGE
  return z.email().safeParse(trimmed).success ? null : INVALID_EMAIL_MESSAGE
}

// La fermeture du formulaire ne propose l'étape qu'une fois par offre et par session (le bouton « Postuler plus tard » reste disponible).
const promptedKey = (item: IApplyLaterItem) => `apply-later-prompted-${oldItemTypeToNewItemType(item.ideaType)}-${item.id}`

export const wasApplyLaterPrompted = (item: IApplyLaterItem) => Boolean(sessionStorageGet(promptedKey(item)))

export const markApplyLaterPrompted = (item: IApplyLaterItem) => sessionStorageSet(promptedKey(item), "1")

export type ApplyLaterModalStep = "form" | "apply-later" | "apply-later-sent"

/**
 * Sur le site, fermer le formulaire non envoyé propose l'étape « postuler plus tard » si elle n'a pas encore été proposée,
 * et quitter l'étape ferme la modale. Le widget n'a pas de modale : quitter l'étape ramène au formulaire.
 */
export const getApplyLaterCloseAction = ({
  step,
  fromWidget,
  isDone,
  isLoading,
  alreadyPrompted,
}: {
  step: ApplyLaterModalStep
  fromWidget: boolean
  isDone: boolean
  isLoading: boolean
  alreadyPrompted: boolean
}): "prompt" | "close" | "back-to-form" => {
  if (step === "form") return fromWidget || isDone || isLoading || alreadyPrompted ? "close" : "prompt"
  return fromWidget ? "back-to-form" : "close"
}

// Mêmes champs dans chaque push : le dataLayer MTM garde la valeur d'un push précédent pour un champ absent.
// Ni nom d'entreprise ni e-mail (cf. docs/developpement/tracking-matomo.md §5).
export const pushApplyLaterEvent = (
  item: IApplyLaterItem,
  event: typeof MATOMO_EVENTS.APPLY_LATER_SHOWN | typeof MATOMO_EVENTS.APPLY_LATER_EMAIL_REQUESTED | typeof MATOMO_EVENTS.APPLY_LATER_DISMISSED,
  { source, status }: { source?: ApplyLaterSource; status?: "success" | "error" } = {}
) =>
  pushMatomoEvent({
    event,
    job_offer_id: item.id,
    job_offer_type: getMatomoJobOfferType(item.ideaType),
    apply_later_source: source ?? "non_renseigné",
    apply_later_status: status ?? "non_renseigné",
  })

export const useApplyLater = (item: IApplyLaterItem) =>
  useMutation({
    mutationKey: ["apply-later", item.id],
    mutationFn: (applicant_email: string) =>
      apiPost("/application/apply-later", { body: { applicant_email, recipient_id: item.recipient_id }, headers: { authorization: `Bearer ${item.token}` } }),
    onSuccess: () => pushApplyLaterEvent(item, MATOMO_EVENTS.APPLY_LATER_EMAIL_REQUESTED, { status: "success" }),
    onError: () => pushApplyLaterEvent(item, MATOMO_EVENTS.APPLY_LATER_EMAIL_REQUESTED, { status: "error" }),
  })
