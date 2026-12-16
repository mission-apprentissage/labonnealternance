"use client"

import { useQuery } from "@tanstack/react-query"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import type { IJob } from "shared"
import { FormulaireEditionOffreStep1 } from "@/app/(espace-pro)/espace-pro/(connected)/_components/FormulaireEditionOffreStep1"
import { FormulaireEditionOffreStep2 } from "@/app/(espace-pro)/espace-pro/(connected)/_components/FormulaireEditionOffreStep2"
import { FormulaireEditionOffreStep3 } from "@/app/(espace-pro)/espace-pro/(connected)/_components/FormulaireEditionOffreStep3CFA"
import { FormulaireEditionOffreStep4FtSupport } from "@/app/(espace-pro)/espace-pro/(connected)/_components/FormulaireEditionOffreStep4FtSupport"
import { AUTHTYPE } from "@/common/contants"
import { useAuth } from "@/context/UserContext"
import { getFormulaire, getFormulaireByToken } from "@/utils/api"
import { MATOMO_EVENTS, pushMatomoEvent } from "@/utils/matomo-utils"
import { useSearchParamsRecord } from "@/utils/use-search-params-record"

// XP France Travail en pause (#6158) : liste vide, l'étape 4 n'est jamais proposée. Pour la relancer, remettre les préfixes des territoires d'XP :
// ["08", "10", "51", "52", "54", "55", "57", "67", "68", "88", "44", "49", "53", "72", "85"]
const FT_ELIGIBLE_ZIP_PREFIXES: string[] = []

const FRENCH_ZIP_CODE_REGEX = /\b(\d{5})\b/g

const extractZipCode = (formulaire?: { address_detail?: unknown; address?: string | null } | null): string | undefined => {
  const fromDetail = (formulaire?.address_detail as any)?.code_postal
  if (typeof fromDetail === "string" && fromDetail.length > 0) return fromDetail

  if (formulaire?.address) {
    const matches = [...formulaire.address.matchAll(FRENCH_ZIP_CODE_REGEX)]
    if (matches.length > 0) return matches[0][1]
  }

  return undefined
}

// dans la liste des cps autorisés, on exclut les offres du secteur interim (naf 78.20Z) et les offres publiées par les cfa (url contenant "/cfa/") qui ne sont pas éligibles au support ft
const isEligibleForFtSupport = (pathname: string, formulaire: { address_detail?: unknown; address?: string | null; naf_code?: string | null } | null): boolean => {
  const zipCode = extractZipCode(formulaire)
  if (!zipCode) return false

  return FT_ELIGIBLE_ZIP_PREFIXES.some((prefix) => zipCode.startsWith(prefix)) && formulaire?.naf_code !== "78.20Z" && !pathname.includes("/cfa/")
}

export const FormulaireEditionOffre = ({
  offre,
  establishment_id,
  handleSave,
  onChangeScreen,
}: {
  offre?: IJob
  establishment_id?: string
  handleSave: (values: any) => void
  onChangeScreen?: () => void
}) => {
  const { token } = useSearchParamsRecord() as { token?: string }
  // ce composant est aussi monté hors contexte connecté (dépôt simplifié par token, sans compte) : useAuth() ne lève pas d'exception dans ce cas
  const { user } = useAuth()
  // un compte CFA ne doit pas se voir proposer l'étape de mise en relation avec d'autres CFA
  const isCfaAccount = user?.type === AUTHTYPE.CFA
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1)
  const [formValues, setFormValues] = useState<any>({})

  // au changement d'étape, le bouton qui portait le focus est démonté : sans repositionnement, le focus retombe sur <body>
  // et un utilisateur au clavier ou au lecteur d'écran ne perçoit pas la nouvelle étape (RGAA 12.8). On le place sur le titre de l'étape.
  const stepContainerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" })
    const heading = stepContainerRef.current?.querySelector<HTMLElement>("h1")
    if (heading) {
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
    }
  }, [currentStep])

  // certaines routes réutilisent le même composant entre deux offres (ou entre édition et création) sans le remonter :
  // on réinitialise explicitement l'étape courante et les valeurs saisies dès que l'offre éditée change (y compris vers "aucune offre" pour une création)
  useEffect(() => {
    setCurrentStep(1)
    setFormValues({})
  }, [offre?._id])

  const pathname = usePathname()

  const { data: formulaire } = useQuery({
    queryKey: ["formulaire", establishment_id, token],
    queryFn: () => (token ? getFormulaireByToken(establishment_id, token) : getFormulaire(establishment_id!)),
    enabled: Boolean(establishment_id),
  })

  if (!establishment_id) return <></>

  const isFtEligible = isEligibleForFtSupport(pathname, formulaire)

  return (
    <div ref={stepContainerRef}>
      {currentStep === 1 ? (
        <FormulaireEditionOffreStep1
          formValues={formValues}
          onSubmit={(values) => {
            setFormValues({ ...formValues, ...values })
            setCurrentStep(2)
            pushMatomoEvent({
              event: MATOMO_EVENTS.JOB_CREATION_STARTED,
              step_name: "company_description",
              ft_eligible: isFtEligible,
            })
            onChangeScreen?.()
          }}
          offre={offre}
          establishment_id={establishment_id}
          token={token}
        />
      ) : currentStep === 2 ? (
        <FormulaireEditionOffreStep2
          formValues={formValues}
          onSubmit={({ etablissements, ...values }) => {
            const hasCfa = Boolean(etablissements?.length) && !isCfaAccount
            if (hasCfa) {
              // des CFA à proximité sont disponibles : l'étape 3 permet de choisir lesquels contacter
              setFormValues({ ...formValues, ...values, etablissements })
              setCurrentStep(3)
              onChangeScreen?.()
            } else if (isFtEligible) {
              // pas de CFA à proximité mais éligible à l'accompagnement France Travail : l'étape 3 est sautée
              setFormValues({ ...formValues, ...values, etablissements, cfaCountProposed: 0, cfaCountSelected: 0 })
              setCurrentStep(4)
              onChangeScreen?.()
            } else {
              // ni CFA à proximité, ni éligibilité France Travail : l'offre est créée directement
              const finalValues = { ...formValues, ...values, ft_support: false }
              pushMatomoEvent({
                event: MATOMO_EVENTS.JOB_CREATION_COMPLETED,
                step_name: "cfa_share",
                has_screening_questions: finalValues.to_applicant_questions?.length > 0,
                ft_eligible: isFtEligible,
                description_mode: finalValues.job_description ? "custom" : "structured",
              })
              pushMatomoEvent({
                event: MATOMO_EVENTS.CFA_SHARE_CONFIRMED,
                cfa_count_proposed: 0,
                cfa_count_selected: 0,
              })
              handleSave(finalValues)
            }
          }}
          offre={offre}
          romeCode={formValues?.rome_code?.[0] ?? offre?.rome_code?.[0]}
          geoCoordinates={formulaire?.geo_coordinates}
          isFtEligible={isFtEligible}
          skipCfaStep={isCfaAccount}
          onCancel={(values) => {
            setFormValues({ ...formValues, ...values })
            setCurrentStep(1)
            onChangeScreen?.()
          }}
        />
      ) : currentStep === 3 && !isCfaAccount ? (
        <FormulaireEditionOffreStep3
          formValues={formValues}
          onSubmit={(values) => {
            if (!isFtEligible) {
              const { cfaCountProposed, cfaCountSelected, etablissements, ...finalValues } = { ...formValues, ...values, ft_support: false }
              pushMatomoEvent({
                event: MATOMO_EVENTS.JOB_CREATION_COMPLETED,
                step_name: "cfa_share",
                has_screening_questions: finalValues.to_applicant_questions?.length > 0,
                ft_eligible: isFtEligible,
                description_mode: finalValues.job_description ? "custom" : "structured",
              })
              pushMatomoEvent({
                event: MATOMO_EVENTS.CFA_SHARE_CONFIRMED,
                cfa_count_proposed: cfaCountProposed,
                cfa_count_selected: cfaCountSelected,
              })
              handleSave(finalValues)
            } else {
              setFormValues({ ...formValues, ...values })
              setCurrentStep(4)
              onChangeScreen?.()
            }
          }}
          offre={offre}
          etablissements={formValues?.etablissements ?? []}
          onCancel={(values) => {
            setFormValues({ ...formValues, ...values })
            setCurrentStep(2)
            onChangeScreen?.()
          }}
          isFtEligible={isFtEligible}
        />
      ) : currentStep === 4 && isFtEligible ? (
        <FormulaireEditionOffreStep4FtSupport
          formValues={formValues}
          onSubmit={(values) => {
            const { cfaCountProposed, cfaCountSelected, etablissements, ...finalValues } = { ...formValues, ...values }
            pushMatomoEvent({
              event: MATOMO_EVENTS.JOB_CREATION_COMPLETED,
              step_name: "ft_support",
              has_screening_questions: finalValues.to_applicant_questions?.length > 0,
              ft_eligible: isFtEligible,
              description_mode: finalValues.job_description ? "custom" : "structured",
            })
            pushMatomoEvent({
              event: MATOMO_EVENTS.JOB_CREATION_FT_PARTNERSHIP_STEP,
              ft_partnership: finalValues.ft_support,
            })
            pushMatomoEvent({
              event: MATOMO_EVENTS.CFA_SHARE_CONFIRMED,
              cfa_count_proposed: cfaCountProposed,
              cfa_count_selected: cfaCountSelected,
            })
            handleSave(finalValues)
          }}
          offre={offre}
          onCancel={(values) => {
            setFormValues({ ...formValues, ...values })
            setCurrentStep(3)
            onChangeScreen?.()
          }}
        />
      ) : null}
    </div>
  )
}
