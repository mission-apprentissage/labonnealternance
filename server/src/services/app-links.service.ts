import { CFA, type ENTREPRISE } from "shared"
import type { ApplicationIntention } from "shared/constants/application"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import type { CLOSURE_MOTIF_PRESELECTION } from "shared/models/job.model"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import type { IUserWithAccount } from "shared/models/user-with-account.model"
import { zRoutes } from "shared/routes/index"
import config from "@/config"
import type { IApplicationTForUserToken, IUserWithAccountForAccessToken, UserForAccessToken } from "@/security/access-token.service"
import { applicationToUserForToken, generateAccessToken, generateScope, userWithAccountToUserForToken } from "@/security/access-token.service"

export function createAuthMagicLinkToken(user: UserForAccessToken) {
  return generateAccessToken(
    user,
    [
      generateScope({
        schema: zRoutes.post["/login/verification"],
        options: {
          params: undefined,
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "15m",
    }
  )
}

export function createAuthMagicLink(user: UserForAccessToken) {
  const token = createAuthMagicLinkToken(user)
  return `${config.publicUrl}/espace-pro/authentification?token=${encodeURIComponent(token)}`
}

type DashboardOfferAction = {
  establishment_id: string
  jobId: string
  userType: typeof CFA | typeof ENTREPRISE
  /** Posés sur la page d'arrivée : la page d'authentification redirige côté serveur, avant que Matomo ne les lise. */
  utm?: Record<string, string>
}

/** Lien magique connectant le recruteur puis le redirigeant vers son tableau de bord, une action ouverte sur l'offre. */
const createDashboardOfferActionLink = (
  user: UserForAccessToken,
  { establishment_id, jobId, userType, utm = {} }: DashboardOfferAction,
  action: "prolonger" | "cloturer",
  extraParams: Record<string, string> = {}
) => {
  const token = generateAccessToken(
    user,
    [
      generateScope({
        schema: zRoutes.post["/login/verification"],
        options: {
          params: undefined,
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )
  const dashboardPath = userType === CFA ? `/espace-pro/cfa/entreprise/${establishment_id}` : "/espace-pro/entreprise"
  const redirectParams = new URLSearchParams({ action, jobId, ...extraParams, ...utm })
  const redirectPath = `${dashboardPath}?${redirectParams.toString()}`
  return `${config.publicUrl}/espace-pro/authentification?token=${encodeURIComponent(token)}&redirect=${encodeURIComponent(redirectPath)}`
}

export const createProlongerOffreLink = (user: UserForAccessToken, options: DashboardOfferAction) => createDashboardOfferActionLink(user, options, "prolonger")

/**
 * Lien magique ouvrant la modale "Clôturer votre recrutement" sur l'offre concernée (au lieu d'exécuter l'action côté
 * serveur sans passer par la saisie d'un motif). `motif` la présélectionne (cf. CLOSURE_MOTIF_PRESELECTION).
 */
export const createCloturerOffreMagicLink = (user: UserForAccessToken, { motif, ...options }: DashboardOfferAction & { motif?: CLOSURE_MOTIF_PRESELECTION }) =>
  createDashboardOfferActionLink(user, options, "cloturer", motif ? { motif } : {})

/**
 * Lien magique valable 30 jours qui connecte le recruteur puis l'envoie sur `redirectPath`, chemin interne
 * de l'espace pro. Les UTM se posent dans ce chemin : l'authentification ne reporte que `redirect`.
 */
export const createRedirectMagicLink = (user: UserForAccessToken, redirectPath: string) => {
  const token = generateAccessToken(
    user,
    [
      generateScope({
        schema: zRoutes.post["/login/verification"],
        options: {
          params: undefined,
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )
  return `${config.publicUrl}/espace-pro/authentification?token=${encodeURIComponent(token)}&redirect=${encodeURIComponent(redirectPath)}`
}

export function createValidationMagicLink(user: IUserWithAccountForAccessToken) {
  const token = generateAccessToken(
    user,
    [
      generateScope({
        schema: zRoutes.post["/etablissement/validation"],
        options: {
          params: undefined,
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )
  return `${config.publicUrl}/espace-pro/authentification/validation/${user._id}?token=${encodeURIComponent(token)}`
}

export function createOptoutValidateMagicLink(email: string, siret: string) {
  const token = generateAccessToken(
    { type: "cfa", email, siret },
    [
      generateScope({
        schema: zRoutes.get["/optout/validate"],
        options: {
          params: undefined,
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "45d",
    }
  )
  return `${config.publicUrl}/espace-pro/authentification/optout/verification?token=${encodeURIComponent(token)}`
}

export function createCfaUnsubscribeToken(email: string, siret: string) {
  return generateAccessToken(
    { type: "cfa", email, siret },
    [
      generateScope({
        schema: zRoutes.post["/etablissement/:establishment_siret/proposition/unsubscribe"],
        options: {
          params: {
            establishment_siret: siret,
          },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )
}

/** Lien sans connexion vers la page de clôture, valable aussi sur une offre déjà close (cf. closeOffreWithMotif). */
export function createCancelJobLink(user: UserForAccessToken, jobId: string, utm: Record<string, string> = {}, motif?: CLOSURE_MOTIF_PRESELECTION) {
  const token = generateAccessToken(
    user,
    [
      generateScope({
        schema: zRoutes.put["/formulaire/offre/:jobId/cancel"],
        options: {
          params: {
            jobId: jobId,
          },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )

  const url = new URL(`${config.publicUrl}/espace-pro/offre/${LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA}/${jobId}/cancel`)
  for (const [key, value] of Object.entries(utm)) url.searchParams.set(key, value)
  if (motif) url.searchParams.set("motif", motif)
  url.searchParams.set("token", token)
  return url.toString()
}

export function createViewDelegationLink(email: string, establishment_id: string, job_id: string, siret_formateur: string) {
  const token = generateAccessToken(
    { type: "cfa", email, siret: siret_formateur },
    [
      generateScope({
        schema: zRoutes.get["/formulaire/delegation/:establishment_id"],
        options: {
          params: {
            establishment_id: establishment_id,
          },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.patch["/formulaire/offre/:jobId/delegation/view"],
        options: {
          params: {
            jobId: job_id,
          },
          querystring: {
            siret_formateur,
          },
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )

  return `${config.publicUrl}/espace-pro/proposition/formulaire/${establishment_id}/offre/${job_id}/siret/${siret_formateur}?token=${token}`
}
export function createRdvaPremiumAffelnetPageLink(email: string, siret: string, etablissementId: string): string {
  const token = generateAccessToken(
    { type: "cfa", email, siret },
    [
      generateScope({
        schema: zRoutes.get["/etablissements/:id"],
        options: {
          params: { id: etablissementId },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/etablissements/:id/premium/affelnet/accept"],
        options: {
          params: { id: etablissementId },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/etablissements/:id/premium/affelnet/refuse"],
        options: {
          params: { id: etablissementId },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )

  return `${config.publicUrl}/premium/affelnet/${etablissementId}?token=${encodeURIComponent(token)}`
}

export function createRdvaPremiumParcoursupPageLink(email: string, siret: string, etablissementId: string): string {
  const token = generateAccessToken(
    { type: "cfa", email, siret },
    [
      generateScope({
        schema: zRoutes.get["/etablissements/:id"],
        options: {
          params: { id: etablissementId },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/etablissements/:id/premium/accept"],
        options: {
          params: { id: etablissementId },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/etablissements/:id/premium/refuse"],
        options: {
          params: { id: etablissementId },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )

  return `${config.publicUrl}/premium/${etablissementId}?token=${encodeURIComponent(token)}`
}

export function createRdvaOptOutUnsubscribePageLink(email: string, siret: string, etablissementId: string): string {
  const token = generateAccessToken(
    { type: "cfa", email, siret },
    [
      generateScope({
        schema: zRoutes.get["/etablissements/:id"],
        options: {
          params: { id: etablissementId },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/etablissements/:id/opt-out/unsubscribe"],
        options: {
          params: { id: etablissementId },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )
  return `${config.publicUrl}/optout/unsubscribe/${etablissementId}?token=${encodeURIComponent(token)}`
}

export function createRdvaAppointmentIdPageLink(email: string, siret: string, appointmentId: string): string {
  const token = generateAccessToken(
    { type: "cfa", email, siret },
    [
      generateScope({
        schema: zRoutes.get["/appointment-request/context/recap"],
        options: {
          params: undefined,
          querystring: {
            appointmentId,
          },
        },
      }),
      generateScope({
        schema: zRoutes.post["/appointment-request/reply"],
        options: {
          params: undefined,
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "60d",
    }
  )

  return `${config.publicUrl}/detail-rendez-vous/${appointmentId}?token=${encodeURIComponent(token)}`
}

export function createRdvaShortRecapToken(email: string, appointmentId: string) {
  const token = generateAccessToken({ email, type: "candidat" }, [
    generateScope({
      schema: zRoutes.get["/appointment-request/context/short-recap"],
      options: {
        params: undefined,
        querystring: {
          appointmentId,
        },
      },
    }),
  ])

  return token
}

export function generateApplicationReplyToken(tokenUser: UserForAccessToken, applicationId: string, intention: ApplicationIntention, expiresIn = "30d") {
  return generateAccessToken(
    tokenUser,
    [
      generateScope({
        schema: zRoutes.post["/application/intentionComment/:id"],
        options: {
          params: { id: applicationId },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/application/intention/cancel/:id"],
        options: {
          params: { id: applicationId },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.get["/application/intention/schedule/:id"],
        options: {
          params: { id: applicationId },
          querystring: { intention },
        },
      }),
    ],
    {
      expiresIn,
    }
  )
}

export function generateDepotSimplifieToken(user: IUserWithAccountForAccessToken, establishment_id: string) {
  return generateAccessToken(
    user,
    [
      generateScope({
        schema: zRoutes.get["/formulaire/:establishment_id/by-token"],
        options: {
          params: { establishment_id },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/formulaire/:establishment_id/offre/by-token"],
        options: {
          params: { establishment_id },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/formulaire/:establishment_id/offre/ameliorer-texte/by-token"],
        options: {
          params: { establishment_id },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.get["/user/status/:userId/by-token"],
        options: {
          params: { userId: user._id.toString() },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "2h",
    }
  )
}

export function generateCfaCreationToken(user: IUserWithAccountForAccessToken) {
  return generateAccessToken(
    user,
    [
      generateScope({
        schema: zRoutes.get["/user/status/:userId/by-token"],
        options: {
          params: { userId: user._id.toString() },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "2h",
    }
  )
}

export function generateOffreToken(user: IUserWithAccount, offre: IJobsPartnersOfferPrivate) {
  return generateAccessToken(
    userWithAccountToUserForToken(user),
    [
      generateScope({
        schema: zRoutes.post["/formulaire/offre/:jobId/delegation/by-token"],
        options: {
          params: { jobId: offre._id.toString() },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.get["/user/status/:userId/by-token"],
        options: {
          params: { userId: user._id.toString() },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.post["/login/:userId/resend-confirmation-email"],
        options: {
          params: { userId: user._id.toString() },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "2h",
    }
  )
}

export function generateApplicationToken({ company_siret, jobId }: IApplicationTForUserToken) {
  return generateAccessToken(applicationToUserForToken({ company_siret, jobId }), [
    generateScope({
      schema: zRoutes.post["/v2/_private/application"],
      options: {
        params: undefined,
        querystring: undefined,
      },
    }),
  ])
}

export function createMERInvitationLink(user: IUserWithAccount, jobId: string, establishmentId: string): string {
  const token = generateAccessToken(
    userWithAccountToUserForToken(user),
    [
      generateScope({
        schema: zRoutes.post["/formulaire/offre/:jobId/delegation/by-token"],
        options: {
          params: {
            jobId,
          },
          querystring: undefined,
        },
      }),
      generateScope({
        schema: zRoutes.get["/formulaire/:establishment_id/by-token"],
        options: {
          params: {
            establishment_id: establishmentId,
          },
          querystring: undefined,
        },
      }),
    ],
    {
      expiresIn: "30d",
    }
  )

  return `${config.publicUrl}/espace-pro/mise-en-relation/${establishmentId}/${jobId}?token=${encodeURIComponent(token)}`
}

export function createCharteRedactionLink(isCfa: boolean, utmCampaign: string): string {
  return `${config.publicUrl}/guide/rediger-son-offre-d-alternance?guide_source=${isCfa ? "guide-cfa" : "guide-recruteur"}&utm_source=lba&utm_medium=email&utm_campaign=${utmCampaign}`
}
