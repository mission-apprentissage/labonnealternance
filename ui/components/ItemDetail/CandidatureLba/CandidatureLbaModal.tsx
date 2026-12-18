import { Box } from "@mui/material"
import { useId, useRef, useState } from "react"
import type { ILbaItemLbaCompanyJson, ILbaItemLbaJobJson, ILbaItemPartnerJobJson } from "shared"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import type { useDisclosure } from "@/app/hooks/use-disclosure"
import { ModalReadOnly } from "@/components/ModalReadOnly"
import { getMatomoJobOfferType, MATOMO_EVENTS, pushMatomoEvent } from "@/utils/matomo-utils"
import { ApplyLaterSent, ApplyLaterStep } from "./ApplyLaterStep"
import CandidatureLbaFailed from "./CandidatureLbaFailed"
import { CandidatureLbaModalBody } from "./CandidatureLbaModalBody"
import CandidatureLbaWorked from "./CandidatureLbaWorked"
import type { ApplyLaterSource } from "./services/apply-later"
import { markApplyLaterPrompted, pushApplyLaterEvent, wasApplyLaterPrompted } from "./services/apply-later"
import type { IApplicationSchemaInitValues } from "./services/get-schema"
import type { useSubmitCandidature } from "./services/submit-candidature"

export const CandidatureLbaModal = ({
  item,
  modalControls,
  submitControls,
  fromWidget = false,
}: {
  item: ILbaItemLbaJobJson | ILbaItemLbaCompanyJson | ILbaItemPartnerJobJson
  modalControls: ReturnType<typeof useDisclosure>
  submitControls: ReturnType<typeof useSubmitCandidature>
  fromWidget?: boolean
}) => {
  const [applicantEmail, setApplicantEmail] = useState<string>("")
  const titleId = useId()
  const applyLaterTitleId = useId()
  const errorDetailId = useId()
  const { isOpen, onClose: onModalClose } = modalControls
  const { handleSubmitCandidature, isDone, isSuccess, isError, error, isLoading } = submitControls
  const kind = item.ideaType
  const [step, setStep] = useState<"form" | "apply-later" | "apply-later-sent">("form")
  const formEmailRef = useRef("")
  const [applyLaterEmail, setApplyLaterEmail] = useState("")
  const applyLaterButtonRef = useRef<HTMLButtonElement>(null)
  const isSpontaneous = kind === LBA_ITEM_TYPE.RECRUTEURS_LBA

  const openApplyLater = (source: ApplyLaterSource) => {
    markApplyLaterPrompted(item)
    setApplyLaterEmail(formEmailRef.current)
    setStep("apply-later")
    pushApplyLaterEvent(item, MATOMO_EVENTS.APPLY_LATER_SHOWN, { source })
  }

  // Toute fermeture du formulaire non envoyé (Fermer, Échap, clic hors du panneau) remplace le formulaire par l'étape
  // « postuler plus tard », une fois par offre et par session. Le widget n'a pas de modale : seul le bouton y mène.
  const onClose = () => {
    if (step === "form" && !fromWidget && !isDone && !isLoading && !wasApplyLaterPrompted(item)) {
      openApplyLater("close")
      return
    }
    if (step === "apply-later") {
      pushApplyLaterEvent(item, MATOMO_EVENTS.APPLY_LATER_DISMISSED)
    }
    onModalClose()
  }

  // Dans le widget, quitter l'étape ramène au formulaire, resté monté avec sa saisie.
  const leaveApplyLater = () => {
    if (!fromWidget) {
      onClose()
      return
    }
    if (step === "apply-later") {
      pushApplyLaterEvent(item, MATOMO_EVENTS.APPLY_LATER_DISMISSED)
    }
    setStep("form")
    requestAnimationFrame(() => applyLaterButtonRef.current?.focus())
  }

  const onSubmit = (formValues: IApplicationSchemaInitValues) => {
    setApplicantEmail(formValues.applicant_email)
    pushMatomoEvent({
      event: MATOMO_EVENTS.SMART_APPLY_SUBMITTED,
      job_offer_id: item.id,
      job_offer_type: getMatomoJobOfferType(item.ideaType),
      job_offer_company: item.company?.name || "non_renseigné",
      job_offer_name: item.title || "non_renseigné",
      has_cv: Boolean(formValues.applicant_attachment_name),
      has_motivation: Boolean(formValues.applicant_message?.trim()),
    })
    handleSubmitCandidature({ formValues })
  }

  const content = (
    <>
      {step === "apply-later" && (
        <ApplyLaterStep
          titleId={applyLaterTitleId}
          item={item}
          isSpontaneous={isSpontaneous}
          fromWidget={fromWidget}
          initialEmail={applyLaterEmail}
          onQuit={leaveApplyLater}
          onSent={(email) => {
            setApplyLaterEmail(email)
            setStep("apply-later-sent")
          }}
        />
      )}
      {step === "apply-later-sent" && (
        <ApplyLaterSent titleId={applyLaterTitleId} email={applyLaterEmail} isSpontaneous={isSpontaneous} fromWidget={fromWidget} onClose={leaveApplyLater} />
      )}
      {!isDone && (
        <Box hidden={step !== "form"}>
          <CandidatureLbaModalBody
            titleId={titleId}
            fromWidget={fromWidget}
            isLoading={isLoading}
            company={item.company?.name}
            item={item}
            kind={kind}
            onSubmit={onSubmit}
            onClose={onClose}
            onApplyLater={() => openApplyLater("button")}
            applyLaterButtonRef={applyLaterButtonRef}
            onApplicantEmailChange={(email) => {
              formEmailRef.current = email
            }}
          />
        </Box>
      )}
      {isSuccess && <CandidatureLbaWorked titleId={titleId} email={applicantEmail} item={item} />}
      {isError && <CandidatureLbaFailed titleId={titleId} detailId={errorDetailId} error={error + ""} />}
    </>
  )

  return fromWidget ? (
    content
  ) : (
    <ModalReadOnly
      size={step === "form" ? "xl" : "sm"}
      isOpen={isOpen}
      ariaLabelledBy={step !== "form" ? applyLaterTitleId : isError ? `${titleId} ${errorDetailId}` : titleId}
      onClose={onClose}
      hideCloseButton={step === "form" && (isSuccess || isError) ? false : true}
    >
      {content}
    </ModalReadOnly>
  )
}
