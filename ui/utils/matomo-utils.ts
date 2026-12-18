import { LBA_ITEM_TYPE, LBA_ITEM_TYPE_OLD } from "shared/constants/lbaitem"
import { publicConfig } from "@/config.public"

export const MATOMO_EVENTS = {
  SALARY_SIMULATION_COMPLETED: "salary_simulation_completed",
  PARTNER_APPLY_POPIN_SHOW: "partner_apply_popin_show",
  PARTNER_APPLY_POPIN_CONFIRMED: "partner_apply_popin_confirmed",
  PARTNER_APPLY_POPIN_LATER: "partner_apply_popin_later",
  PARTNER_APPLY_POPIN_DISMISSED: "partner_apply_popin_dismissed",
  SEARCH_LAUNCHED: "search_launched",
  SEARCH_RESULTS_DISPLAYED: "search_results_displayed",
  JOB_OFFER_CLICKED: "job_offer_clicked",
  JOB_OFFER_VIEWED: "job_offer_viewed",
  SMART_APPLY_OPENED: "smart_apply_opened",
  APPLY_REDIRECT_CLICKED: "apply_redirect_clicked",
  SMART_APPLY_SUBMITTED: "smart_apply_submitted",
  SMART_APPLY_CONFIRMED: "smart_apply_confirmed",
  // Postuler plus tard (#5990)
  APPLY_LATER_SHOWN: "apply_later_shown",
  APPLY_LATER_EMAIL_REQUESTED: "apply_later_email_requested",
  APPLY_LATER_DISMISSED: "apply_later_dismissed",
  JOB_CREATION_STARTED: "job_creation_started",
  JOB_CREATION_COMPLETED: "job_creation_completed",
  JOB_CREATION_FT_PARTNERSHIP_STEP: "job_creation_ft_partnership_step",
  JOB_CREATION_DESCRIPTION_MODE_SELECTED: "job_creation_description_mode_selected",
  JOB_CREATION_AI_REWRITE_REQUESTED: "job_creation_ai_rewrite_requested",
  JOB_CREATION_AI_REWRITE_RESOLVED: "job_creation_ai_rewrite_resolved",
  JOB_CREATION_GUIDELINES_OPENED: "job_creation_guidelines_opened",
  OFFER_EDIT_CLICKED: "offer_edit_clicked",
  OFFER_EXTEND_CLICKED: "offer_extend_clicked",
  OFFER_VIEW_ONLINE_CLICKED: "offer_view_online_clicked",
  OFFER_PRINT_CLICKED: "offer_print_clicked",
  OFFER_LINK_COPIED: "offer_link_copied",
  OFFER_CFA_SHARE_CLICKED: "offer_cfa_share_clicked",
  OFFER_DELETE_CLICKED: "offer_delete_clicked",
  OFFER_DELETE_CONFIRMED: "offer_delete_confirmed",
  SEARCH_FILTER_APPLIED: "search_filter_applied",
  SEARCH_FILTER_REMOVED: "search_filter_removed",
  SEARCH_FILTER_OPENED: "search_filter_opened",
  SEARCH_TYPE_CHANGED: "search_type_changed",
  SEARCH_MODE_FALLBACK_DISPLAYED: "search_mode_fallback_displayed",
  SEARCH_SORT_CHANGED: "search_sort_changed",
  CFA_SELECTED: "cfa_selected",
  CFA_DESELECTED: "cfa_deselected",
  CFA_DETAILS_CLICKED: "cfa_details_clicked",
  CFA_SHARE_CONFIRMED: "cfa_share_confirmed",
  CONSEILLERS_ENTREPRISES_CLICKED: "conseillers_entreprises_clicked",
  ACCOUNT_CREATED: "account_created",
  // Suivi des candidatures côté recruteur et CFA (#5769, indicateurs de #5767)
  APPLICATIONS_ENTRY_CLICKED: "applications_entry_clicked",
  APPLICATIONS_LIST_VIEWED: "applications_list_viewed",
  APPLICATION_DETAIL_OPENED: "application_detail_opened",
  APPLICATION_ATTACHMENT_DOWNLOADED: "application_attachment_downloaded",
  APPLICATIONS_EXPORT_DOWNLOADED: "applications_export_downloaded",
  APPLICATION_REPLY_OPENED: "application_reply_opened",
  OPCO_GUIDE_DISPLAYED: "opco_guide_displayed",
  OPCO_GUIDE_CTA_CLICKED: "opco_guide_cta_clicked",
  OPCO_GUIDE_LINK_CLICKED: "opco_guide_link_clicked",
  OPCO_GUIDE_VIDEO_PLAYED: "opco_guide_video_played",
} as const

export type MatomoEventName = (typeof MATOMO_EVENTS)[keyof typeof MATOMO_EVENTS]

// Identifiants de moteur de recherche pour la télémétrie de bascule (dimension
// `search_engine`) : legacy /recherche vs nouveau moteur /beta/recherche (versionné).
export const SEARCH_ENGINES = {
  PRODUCTION: "production",
  BETA: "beta-v1",
}

export function getMatomoJobOfferType(ideaType: LBA_ITEM_TYPE | LBA_ITEM_TYPE_OLD): LBA_ITEM_TYPE | "non_renseigné" {
  switch (ideaType) {
    case LBA_ITEM_TYPE.RECRUTEURS_LBA:
    case LBA_ITEM_TYPE_OLD.LBA:
    case LBA_ITEM_TYPE_OLD.LBB:
      return LBA_ITEM_TYPE.RECRUTEURS_LBA
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA:
    case LBA_ITEM_TYPE_OLD.MATCHA:
      return LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA
    case LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES:
    case LBA_ITEM_TYPE_OLD.PARTNER_JOB:
    case LBA_ITEM_TYPE_OLD.PE:
    case LBA_ITEM_TYPE_OLD.PEJOB:
      return LBA_ITEM_TYPE.OFFRES_EMPLOI_PARTENAIRES
    default:
      return "non_renseigné"
  }
}

type MatomoEvent = {
  event: MatomoEventName
  [key: string]: unknown
}

// Ni conteneur Matomo ni envoi en local et en preview (cf. config.public) : la console montre ce que la recette et la
// production enverraient.
const isMatomoEventLogged = () => publicConfig.env === "local" || publicConfig.env === "preview"

export const pushMatomoEvent = (event: MatomoEvent) => {
  if (typeof window === "undefined") return

  window._mtm = window._mtm || []
  window._mtm.push(event)
  if (isMatomoEventLogged()) {
    console.info(`[matomo] ${event.event}`, event)
  }
}
