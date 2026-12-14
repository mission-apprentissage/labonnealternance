"use client"

import { fr } from "@codegouvfr/react-dsfr"
import Alert from "@codegouvfr/react-dsfr/Alert"
import { Box, Typography } from "@mui/material"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import dayjs from "dayjs"
import Image from "next/image"
import Link from "next/link"
import { useEffect, useState } from "react"
import type { IJobJson, IRecruiterJson, JOB_START_TYPE } from "shared"
import { JOB_STATUS } from "shared"
import { AUTHTYPE, RECRUITER_STATUS } from "shared/constants/index"
import { getApplicationsConsultation, type IOfferClosure } from "shared/utils/applications-consultation"
import { isOfferExpired } from "shared/utils/offer-expiration"
import Badge from "@/app/(espace-pro)/_components/Badge"
import { getLinkPreselectedMotif } from "@/app/(espace-pro)/_components/ClotureRecrutementForm"
import Table from "@/app/(espace-pro)/_components/Table"
import { OffreProlongationModal } from "@/app/(espace-pro)/espace-pro/(connected)/_components/OffreProlongationModal"
import { useDisclosure } from "@/app/hooks/use-disclosure"
import { useToast } from "@/app/hooks/useToast"
import { useAuth } from "@/context/UserContext"
import { extendOffre, getModerationSummaries } from "@/utils/api"
import { ApiError } from "@/utils/api.utils"
import { getApplicationPages } from "@/utils/application-breadcrumb.utils"
import { sortReactTableDate } from "@/utils/date-utils"
import { MATOMO_EVENTS, pushMatomoEvent } from "@/utils/matomo-utils"
import ConfirmationSuppressionOffre from "./ConfirmationSuppressionOffre"
import { ConformityWithAgentNote } from "./moderation/AgentNote"
import { awaitsModerationDecision } from "./moderation/moderation.types"
import { OffresTabsMenu } from "./OffresTabsMenu"
import { refreshOffersTable } from "./refresh-offers-table"

export const displayJobStatus = (job: Pick<LocalJob, "job_status" | "job_expiration_date" | "job_closure">, recruiter: Pick<IRecruiterJson, "status">) => {
  const status = job.job_status
  if (status === JOB_STATUS.POURVUE) {
    return (
      <Badge variant="active" textTransform="uppercase">
        {JOB_STATUS.POURVUE}
      </Badge>
    )
  }
  if (status === JOB_STATUS.ANNULEE) {
    // Le statut annulée couvre aussi l'expiration automatique, cf. getDiffusionEnd.
    return (
      <Badge variant="inactive" textTransform="uppercase">
        {getDiffusionEnd(job).kind === "manual" ? "Clôturée" : "Expirée"}
      </Badge>
    )
  }
  if (recruiter.status === RECRUITER_STATUS.EN_ATTENTE_VALIDATION) {
    return (
      <Badge variant="awaiting" whiteSpace="normal" textTransform="uppercase">
        {RECRUITER_STATUS.EN_ATTENTE_VALIDATION}
      </Badge>
    )
  }
  if (recruiter.status === RECRUITER_STATUS.ARCHIVE) {
    return (
      <Badge variant="inactive" textTransform="uppercase">
        Expirée
      </Badge>
    )
  }
  switch (status) {
    case JOB_STATUS.ACTIVE:
      return (
        <Badge variant="neutral" textTransform="uppercase">
          {JOB_STATUS.ACTIVE}
        </Badge>
      )
    // En modération, l'offre attend une décision sur son contenu : même libellé que l'attente de validation du compte.
    case JOB_STATUS.EN_ATTENTE:
    case JOB_STATUS.EN_MODERATION:
      return (
        <Badge variant="awaiting" whiteSpace="normal" textTransform="uppercase">
          {RECRUITER_STATUS.EN_ATTENTE_VALIDATION}
        </Badge>
      )
    default:
      return null
  }
}

type LocalJob = Omit<IJobJson, "_id"> & {
  candidatures: number
  candidatures_en_attente: number
  job_closure?: IOfferClosure | null
  geo_coordinates: string
  _id: string
}

const getJobTitle = ({ offer_title_custom, rome_appellation_label, rome_label }: Pick<LocalJob, "offer_title_custom" | "rome_appellation_label" | "rome_label">) =>
  offer_title_custom ?? rome_appellation_label ?? rome_label

type DiffusionEnd = { kind: "planned" | "manual" | "expired"; date: Date | null }

const DIFFUSION_END_MENTIONS: Record<DiffusionEnd["kind"], string> = {
  planned: "Expiration prévue",
  manual: "Clôture manuelle",
  expired: "Expiration automatique",
}

/**
 * Fin de diffusion affichée et triée (#6081). Une clôture n'est manuelle que si elle précède la date d'expiration :
 * le cron d'expiration annule lui aussi l'offre, sans attendre le délai de grâce d'isOfferExpired.
 */
export const getDiffusionEnd = (job: Pick<LocalJob, "job_expiration_date" | "job_closure">, now: Date = new Date()): DiffusionEnd => {
  const expiration = job.job_expiration_date ? new Date(job.job_expiration_date) : null
  const closure = job.job_closure ? new Date(job.job_closure.date) : null
  if (closure && (!expiration || closure < expiration)) return { kind: "manual", date: closure }
  if (closure || isOfferExpired(expiration, now)) return { kind: "expired", date: expiration }
  return { kind: "planned", date: expiration }
}

/** État d'une offre qui ne se prolonge plus, tel que l'affiche son badge (cf. displayJobStatus) ; null si elle se prolonge. */
export const getClosedOfferState = (job: Pick<LocalJob, "job_status" | "job_expiration_date" | "job_closure">): "pourvue" | "clôturée" | "expirée" | null => {
  if (job.job_status === JOB_STATUS.POURVUE) return "pourvue"
  if (job.job_status === JOB_STATUS.ANNULEE) return getDiffusionEnd(job).kind === "manual" ? "clôturée" : "expirée"
  return null
}

export const ProlongationUnavailableAlert = ({ title, state }: { title: string; state: NonNullable<ReturnType<typeof getClosedOfferState>> }) => (
  <Alert
    severity="warning"
    small
    description={
      <>
        Votre offre <strong>{title}</strong> est déjà {state}. La prolongation de sa publication n’est plus possible.
      </>
    }
    className={fr.cx("fr-mt-4v", "fr-mb-4v")}
  />
)

export const DiffusionEndCell = ({ job }: { job: Pick<LocalJob, "job_expiration_date" | "job_closure"> }) => {
  const { date, kind } = getDiffusionEnd(job)
  return (
    <>
      {date ? dayjs(date).format("DD/MM/YYYY") : "-"}
      <Box component="span" className={fr.cx("fr-text--xs")} sx={{ display: "block", mb: 0, color: fr.colors.decisions.text.mention.grey.default }}>
        {DIFFUSION_END_MENTIONS[kind]}
      </Box>
    </>
  )
}

export const CandidaturesCell = ({ job, applicationsPath, userType }: { job: LocalJob; applicationsPath?: string; userType: string }) => {
  const total = Math.max(job.candidatures ?? 0, 0)
  if (total === 0) {
    return total
  }
  const consultation = getApplicationsConsultation({ expiration: job.job_expiration_date, closure: job.job_closure ?? null })
  const totalLabel =
    // Lien aussi passé le délai de consultation : la page explique pourquoi les candidatures ne sont plus disponibles.
    applicationsPath ? (
      <Link
        className="fr-link fr-link--sm"
        href={applicationsPath}
        onClick={() => pushMatomoEvent({ event: MATOMO_EVENTS.APPLICATIONS_ENTRY_CLICKED, applications_entry_point: "offers_table", user_type: userType })}
        aria-label={`${total} candidature${total > 1 ? "s" : ""}, voir les candidatures de l'offre ${getJobTitle(job)}`}
      >
        {total}
      </Link>
    ) : (
      total
    )
  // « En attente » tant que le recruteur peut encore répondre, offre close comprise.
  const pending = consultation.status === "unavailable" ? 0 : Math.max(job.candidatures_en_attente ?? 0, 0)
  const counts = (
    <Box sx={{ display: "flex", alignItems: "center", gap: fr.spacing("1v") }}>
      {totalLabel}
      {pending > 0 && (
        <Badge variant="awaiting" fontSize="12px">
          {pending}
          <span className="fr-sr-only"> en attente</span>
        </Badge>
      )}
    </Box>
  )
  if (consultation.status === "offer_open") {
    return counts
  }
  const [detail, color] =
    consultation.status === "unavailable"
      ? ["plus disponible", fr.colors.decisions.text.default.error.default]
      : [`consultables jusqu’au ${dayjs(consultation.until).format("DD/MM/YYYY")}`, fr.colors.decisions.text.mention.grey.default]

  return (
    <>
      {counts}
      <Box component="span" sx={{ display: "block", color }}>
        {detail}
      </Box>
    </>
  )
}

export const OffresTabs = ({
  caption,
  recruiter,
  showStats = false,
  buildOfferEditionUrl,
  hideCfaShareAction = false,
}: {
  caption: string
  recruiter: IRecruiterJson
  showStats?: boolean
  buildOfferEditionUrl: (offerId: string) => string
  hideCfaShareAction?: boolean
}) => {
  /* @ts-ignore TODO */
  const jobs: LocalJob[] = recruiter?.jobs ?? []
  const searchParams = new URLSearchParams(window.location.search)
  const jobId = searchParams.get("jobId")
  const [currentOfferId, setCurrentOfferId] = useState<string | null>(jobId ?? null)
  const [refusedProlongationOfferId, setRefusedProlongationOfferId] = useState<string | null>(null)

  // <Activity> garde ce tableau de bord monté au retour arrière (ex : créer une offre →
  // redirection ici avec ?jobId=A → retour → créer une autre offre → redirection ici avec
  // ?jobId=B, même URL de dashboard) — sans resync, l'onglet reste sur A alors que l'URL
  // pointe déjà vers B.
  useEffect(() => {
    setCurrentOfferId(jobId ?? null)
    setRefusedProlongationOfferId(null)
  }, [jobId])

  const currentOffre = jobs.find((job) => job._id === currentOfferId)

  const isClotureFromLink = searchParams.get("action") === "cloturer"
  const confirmationSuppression = useDisclosure(Boolean(isClotureFromLink && currentOffre))
  const preselectedMotif = getLinkPreselectedMotif(searchParams, currentOfferId)
  // Un lien de prolongation d'email peut viser une offre close entre-temps : le menu du tableau ne la propose plus
  // (cf. OffresTabsMenu), le lien affiche une alerte au lieu de la modale.
  const linkProlongationOffre = searchParams.get("action") === "prolonger" ? jobs.find((job) => job._id === jobId) : undefined
  const offreProlongationModalControls = useDisclosure(Boolean(linkProlongationOffre && !getClosedOfferState(linkProlongationOffre)))
  // Une prolongation refusée par le serveur (offre close entre-temps) s'explique par le même bandeau, une fois le tableau rechargé.
  const prolongationAlertOffre = jobs.find((job) => job._id === refusedProlongationOfferId) ?? linkProlongationOffre
  const prolongationAlertState = prolongationAlertOffre ? getClosedOfferState(prolongationAlertOffre) : null
  const toast = useToast()
  const client = useQueryClient()
  const { user } = useAuth()
  const isModerator = user?.type === AUTHTYPE.ADMIN || user?.type === AUTHTYPE.OPCO
  // La route n'accepte que 200 identifiants : au-delà, les offres les plus anciennes restent sans conformité affichée.
  const moderationJobIds = jobs.map(({ _id }) => _id).slice(0, 200)
  const { data: moderationSummaries } = useQuery({
    queryKey: ["moderation-summaries", moderationJobIds],
    queryFn: () => getModerationSummaries(moderationJobIds),
    enabled: isModerator && moderationJobIds.length > 0,
  })

  if (jobs.length === 0) {
    return (
      <Box sx={{ py: fr.spacing("6v"), backgroundColor: "#F5F5FE" }}>
        <Box sx={{ display: "flex", width: "fit-content", m: "auto", alignItems: "center" }}>
          <Image src="/images/espace_pro/no-job.svg" alt="" aria-hidden={true} width="118" height="70" />
          <Typography
            component="span"
            sx={{
              ml: fr.spacing("2v"),
              fontWeight: 700,
              color: "#161616",
            }}
          >
            Aucune offre déposée
          </Typography>
        </Box>
      </Box>
    )
  }

  const jobsWithGeoCoords = jobs.map((job) => ({ ...job, geo_coordinates: recruiter.geo_coordinates }))

  const openSuppression = (row: LocalJob) => {
    setCurrentOfferId(row._id)
    confirmationSuppression.onOpen()
  }

  const onOffreProlongationSubmit = ({
    job_start_date,
    job_start_date_flexible,
    job_start_type,
  }: {
    job_start_type: JOB_START_TYPE
    job_start_date_flexible: boolean
    job_start_date: string
  }) => {
    if (!currentOffre) {
      return
    }
    const id = currentOffre._id
    extendOffre(id, { job_start_date, job_start_date_flexible, job_start_type })
      .then((job) => {
        setCurrentOfferId(null)
        setRefusedProlongationOfferId(null)
        offreProlongationModalControls.onClose()
        toast({
          title: `Offre mise à jour avec succès. Nouvelle date d’expiration : ${dayjs(job.job_expiration_date).format("DD/MM/YYYY")}`,
        })
      })
      .catch((error: unknown) => {
        offreProlongationModalControls.onClose()
        // 400 : l'offre n'est plus prolongeable (cf. extendOffre). Le bandeau, lu par les lecteurs d'écran (role="alert"), suffit.
        if (error instanceof ApiError && error.context.statusCode === 400) {
          setRefusedProlongationOfferId(id)
        } else {
          toast({ title: "La prolongation de l'offre n'a pas pu être enregistrée.", variant: "error" })
        }
      })
      .finally(() => refreshOffersTable(client))
  }

  const commonColumns = [
    {
      Header: "Métier",
      id: "job_title",
      accessor: "rome_label",
      Cell: ({
        data,
        cell: {
          row: { id },
        },
      }) => {
        return getJobTitle(data[id])
      },
      width: "340",
    },
    {
      Header: "Statut",
      id: "job_status",
      sortType: (a, b) => sortReactTableDate(a.original.job_status, b.original.job_status),
      accessor: (job: LocalJob) => displayJobStatus(job, recruiter),
      width: "110",
    },
    {
      Header: "Postée le",
      id: "job_creation_date",
      width: "128",
      sortType: (a, b) => sortReactTableDate(a.original.job_creation_date, b.original.job_creation_date),
      accessor: ({ job_creation_date }) => dayjs(job_creation_date).format("DD/MM/YYYY"),
    },
    {
      Header: "Fin de diffusion",
      id: "job_expiration_date",
      width: "150",
      sortType: (a, b) => sortReactTableDate(getDiffusionEnd(a.original).date, getDiffusionEnd(b.original).date),
      accessor: (job: LocalJob) => getDiffusionEnd(job).date,
      Cell: ({ row: { original } }: { row: { original: LocalJob } }) => <DiffusionEndCell job={original} />,
    },
  ]
  const summariesById = new Map((moderationSummaries?.jobs ?? []).map((summary) => [summary._id, summary]))
  const conformityColumns = isModerator
    ? [
        {
          Header: "Conformité",
          id: "conformity",
          width: "190",
          disableSortBy: true,
          accessor: ({ _id }) => <ConformityWithAgentNote summary={summariesById.get(_id)} />,
        },
      ]
    : []
  // Les candidatures ne s'ouvrent qu'au recruteur et au CFA qui gère l'entreprise (cf. getJobApplicationsForRecruiter).
  const buildApplicationsPath = (job_id: string): string | undefined => {
    switch (user?.type) {
      case AUTHTYPE.ENTREPRISE:
        return getApplicationPages({ job_id }).applications.getPath()
      case AUTHTYPE.CFA:
        return getApplicationPages({ job_id, cfaEstablishmentId: recruiter.establishment_id }).applications.getPath()
      default:
        return undefined
    }
  }
  const statsColumns = showStats
    ? [
        {
          Header: "Recherches",
          id: "searches",
          width: "130",
          disableSortBy: true,
          accessor: ({ stats_search_view = 0 }) => stats_search_view,
        },
        {
          Header: "Vues",
          id: "views",
          width: "100",
          disableSortBy: true,
          accessor: ({ stats_detail_view = 0 }) => stats_detail_view,
        },
        {
          Header: (
            <>
              Candidatures
              <Box component="span" sx={{ display: "block", fontWeight: 400, color: fr.colors.decisions.text.mention.grey.default }}>
                dont en attente
              </Box>
            </>
          ),
          id: "candidat",
          width: "150",
          disableSortBy: true,
          accessor: ({ candidatures = 0 }) => Math.max(candidatures, 0),
          Cell: ({ row: { original } }: { row: { original: LocalJob } }) => (
            <CandidaturesCell job={original} applicationsPath={buildApplicationsPath(original._id)} userType={user?.type === AUTHTYPE.CFA ? "cfa" : "entreprise"} />
          ),
        },
      ]
    : []

  const columns = [
    {
      Header: "",
      id: "action",
      maxWidth: "48",
      margin: "auto",
      srOnly: "Actions sur les offres",
      disableFilters: true,
      disableSortBy: true,
      accessor: (row) => {
        return (
          <OffresTabsMenu
            applicationsPath={row.candidatures > 0 ? buildApplicationsPath(row._id) : undefined}
            openSuppression={openSuppression}
            buildOfferEditionUrl={buildOfferEditionUrl}
            row={row}
            hideCfaShareAction={hideCfaShareAction}
            isModerable={summariesById.has(row._id)}
            awaitsModerationDecision={awaitsModerationDecision(row.job_status, summariesById.get(row._id))}
            onOffreProlongationClick={() => {
              setCurrentOfferId(row._id)
              offreProlongationModalControls.onOpen()
            }}
          />
        )
      },
    },
    ...commonColumns.slice(0, 2),
    ...conformityColumns,
    ...commonColumns.slice(2),
    ...statsColumns,
  ]

  return (
    <>
      <OffreProlongationModal modalControls={offreProlongationModalControls} onOffreProlongationSubmit={onOffreProlongationSubmit} />
      {currentOffre && <ConfirmationSuppressionOffre {...confirmationSuppression} offre={currentOffre} initialMotif={preselectedMotif} />}
      {prolongationAlertOffre && prolongationAlertState && <ProlongationUnavailableAlert title={getJobTitle(prolongationAlertOffre)} state={prolongationAlertState} />}
      <Table caption={caption} columns={columns} data={jobsWithGeoCoords} />
    </>
  )
}
