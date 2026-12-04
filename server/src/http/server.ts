import type { ZodTypeProvider } from "fastify-type-provider-zod"
import { initBrevoWebhooks } from "@/services/brevo.service"
import { processorAdminRoutes } from "./controllers/_private/admin/processor.admin.routes"
import { geoRouteController } from "./controllers/_private/geo.private.controller"
import { metiersRouteController } from "./controllers/_private/metiers.private.controller"
import { partnerSearchRouteController } from "./controllers/_private/partner-search.private.controller"
import { seoRouteController } from "./controllers/_private/seo.private.controller"
import { webVitalsRouteController } from "./controllers/_private/web-vitals.private.controller"
import eligibleTrainingsForAppointmentRoute from "./controllers/admin/eligible-trainings-for-appointment.controller"
import adminEtablissementRoute from "./controllers/admin/etablissement.controller"
import adminFeedbackFormsRoute from "./controllers/admin/feedback-forms.controller"
import formationsRoute from "./controllers/admin/formations.controller"
import jobsPartnersAdminRoute from "./controllers/admin/jobs-partners.controller"
import adminNewslettersRoute from "./controllers/admin/newsletters.controller"
import application from "./controllers/application.controller"
import appointmentRequestRoute from "./controllers/appointment-request.controller"
import { coreRoutes } from "./controllers/core.controller"
import emailsRoute from "./controllers/emails.controller"
import etablissementRoute from "./controllers/etablissement.controller"
import etablissementsRecruteurRoute from "./controllers/etablissement-recruteur.controller"
import feedbackFormsRoute from "./controllers/feedback-forms.controller"
import formationsPrivateRoute from "./controllers/formations.controller"
import formulaireRoute from "./controllers/formulaire.controller"
import inserjeunesRoute from "./controllers/inserjeunes.controller"
import jobsV1Route from "./controllers/jobs.controller"
import jobsPartnersModerationRoute from "./controllers/jobs-partners-moderation.controller"
import login from "./controllers/login.controller"
import newslettersRoute from "./controllers/newsletters.controller"
import partnersRoute from "./controllers/partners.controller"
import reportedCompanyController from "./controllers/reported-company.controller"
import rgpdErasureRoute from "./controllers/rgpd-erasure.controller"
import rome from "./controllers/rome.controller"
import searchRoute from "./controllers/search.controller"
import sitemapController from "./controllers/sitemap.controller"
import trainingLinks from "./controllers/training-links.controller"
import unsubscribeLbaCompany from "./controllers/unsubscribe-recruteur-lba.controller"
import updateLbaCompany from "./controllers/update-recruteur-lba.controller"
import userRoute from "./controllers/user.controller"
import applicationRouteV2 from "./controllers/v2/application.controller.v2"
import appointmentRequestRouteV2 from "./controllers/v2/appointment.controller.v2"
import { jobsApiV3Routes } from "./controllers/v3/jobs/jobs.controller.v3"
import { searchApiV3Routes } from "./controllers/v3/search/search.controller.v3"
import version from "./controllers/version.controller"
import type { Server } from "./fastify-app"
import { createFastifyApp, registerCommonPlugins, registerNotFoundAndErrorHandlers } from "./fastify-app"

export type { Server }

export async function bind(app: Server) {
  await registerCommonPlugins(app)

  app.register(
    (subApp, _, done) => {
      const typedSubApp = subApp.withTypeProvider<ZodTypeProvider>()
      coreRoutes(typedSubApp)
      sitemapController(typedSubApp)

      /**
       * LBACandidat
       */
      version(typedSubApp)
      partnersRoute(typedSubApp)
      rome(typedSubApp)
      updateLbaCompany(typedSubApp)
      application(typedSubApp)
      unsubscribeLbaCompany(typedSubApp)
      jobsV1Route(typedSubApp)
      formationsPrivateRoute(typedSubApp)
      reportedCompanyController(typedSubApp)
      geoRouteController(typedSubApp)
      metiersRouteController(typedSubApp)
      partnerSearchRouteController(typedSubApp)
      seoRouteController(typedSubApp)
      webVitalsRouteController(typedSubApp)
      inserjeunesRoute(typedSubApp)

      /**
       * Admin / Auth
       */
      login(typedSubApp)
      processorAdminRoutes(typedSubApp)

      /**
       * LBA-Organisme de formation
       */
      adminEtablissementRoute(typedSubApp)
      formationsRoute(typedSubApp)
      eligibleTrainingsForAppointmentRoute(typedSubApp)
      etablissementRoute(typedSubApp)
      appointmentRequestRoute(typedSubApp)
      emailsRoute(typedSubApp)

      /**
       * LBA-Recruteur
       */
      userRoute(typedSubApp)
      formulaireRoute(typedSubApp)
      etablissementsRecruteurRoute(typedSubApp)
      jobsPartnersAdminRoute(typedSubApp)
      jobsPartnersModerationRoute(typedSubApp)
      rgpdErasureRoute(typedSubApp)
      adminFeedbackFormsRoute(typedSubApp)
      feedbackFormsRoute(typedSubApp)
      adminNewslettersRoute(typedSubApp)
      newslettersRoute(typedSubApp)

      trainingLinks(typedSubApp)
      jobsApiV3Routes(typedSubApp)
      searchApiV3Routes(typedSubApp)
      applicationRouteV2(typedSubApp)
      appointmentRequestRouteV2(typedSubApp)

      /**
       * Search
       */
      searchRoute(typedSubApp)

      done()
    },
    { prefix: "/api" }
  )

  initBrevoWebhooks()

  registerNotFoundAndErrorHandlers(app)
  return app
}

export const bindFastifyServer = async (): Promise<Server> => bind(createFastifyApp())
