import { captureException } from "@sentry/node"
import { ObjectId } from "mongodb"
import { ApplicationIntention } from "shared/constants/application"
import { BusinessErrorCodes } from "shared/constants/error-codes"
import { assertUnreachable, zRoutes } from "shared/index"
import config from "@/config"
import type { Server } from "@/http/server"
import {
  buildApplicationFromHelloworkAndSaveToDb,
  cancelScheduledRecruiterIntention,
  getApplicationDataForIntentionAndScheduleMessage,
  getCompanyEmailFromToken,
  sendRecruiterIntention,
} from "@/services/application.service"
import { sendApplyLaterEmail } from "@/services/application-apply-later.service"
import {
  cancelJobApplicationScheduledReply,
  cancelJobApplicationTreatedElsewhere,
  exportEstablishmentApplicationsForRecruiter,
  exportJobApplicationsForRecruiter,
  getJobApplicationAttachmentForRecruiter,
  getJobApplicationDetailForRecruiter,
  getJobApplicationReplyTokenForRecruiter,
  getJobApplicationsForRecruiter,
  markJobApplicationTreatedElsewhere,
} from "@/services/job-applications.service"

const rateLimitConfig = {
  rateLimit: {
    max: 1,
    timeWindow: "5s",
  },
} as const

// RFC 6266 : filename en ASCII pour les clients anciens, filename* pour garder les accents du nom saisi par le candidat.
const buildAttachmentDisposition = (fileName: string) => {
  const asciiName = fileName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]|["\\]/g, "_")
  const encodedName = encodeURIComponent(fileName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`
}

export default function (server: Server) {
  server.post(
    "/application/intentionComment/:id",
    {
      schema: zRoutes.post["/application/intentionComment/:id"],
      onRequest: server.auth(zRoutes.post["/application/intentionComment/:id"]),
      config: rateLimitConfig,
    },
    async (req, res) => {
      const { id } = req.params
      const { company_recruitment_intention } = req.body
      const application_id = new ObjectId(id)

      switch (company_recruitment_intention) {
        case ApplicationIntention.ENTRETIEN: {
          const { company_recruitment_intention, company_feedback, email, phone } = req.body
          await sendRecruiterIntention({
            application_id,
            company_recruitment_intention,
            company_feedback,
            email,
            phone,
            refusal_reasons: [],
          })
          break
        }
        case ApplicationIntention.REFUS: {
          const { company_recruitment_intention, company_feedback, refusal_reasons } = req.body
          await sendRecruiterIntention({
            application_id,
            company_recruitment_intention,
            company_feedback,
            refusal_reasons,
            email: "",
            phone: "",
          })
          break
        }
        default: {
          assertUnreachable(company_recruitment_intention)
        }
      }

      return res.status(200).send({})
    }
  )

  server.post(
    "/application/apply-later",
    {
      schema: zRoutes.post["/application/apply-later"],
      onRequest: server.auth(zRoutes.post["/application/apply-later"]),
      config: { rateLimit: { max: 5, timeWindow: "1m" } },
    },
    async (req, res) => {
      const { applicant_email, recipient_id } = req.body
      await sendApplyLaterEmail({ applicant_email, jobId: recipient_id.jobId })
      return res.status(200).send({})
    }
  )

  server.get(
    "/application/intention/schedule/:id",
    {
      schema: zRoutes.get["/application/intention/schedule/:id"],
      onRequest: server.auth(zRoutes.get["/application/intention/schedule/:id"]),
    },
    async (req, res) => {
      const { id } = req.params
      const { intention } = req.query
      const data = await getApplicationDataForIntentionAndScheduleMessage(id, intention)
      return res.status(200).send(data)
    }
  )

  server.post(
    "/application/intention/cancel/:id",
    {
      schema: zRoutes.post["/application/intention/cancel/:id"],
      onRequest: server.auth(zRoutes.post["/application/intention/cancel/:id"]),
      config: rateLimitConfig,
    },
    async (req, res) => {
      const { id } = req.params

      await cancelScheduledRecruiterIntention(new ObjectId(id))

      return res.status(200).send({})
    }
  )

  server.get(
    "/application/job/:jobId",
    {
      schema: zRoutes.get["/application/job/:jobId"],
      onRequest: server.auth(zRoutes.get["/application/job/:jobId"]),
    },
    async (req, res) => {
      return res.status(200).send(await getJobApplicationsForRecruiter(req.params.jobId, req.userAccess))
    }
  )

  server.get(
    "/application/job/:jobId/application/:applicationId",
    {
      schema: zRoutes.get["/application/job/:jobId/application/:applicationId"],
      onRequest: server.auth(zRoutes.get["/application/job/:jobId/application/:applicationId"]),
    },
    async (req, res) => {
      const { jobId, applicationId } = req.params
      return res.status(200).send(await getJobApplicationDetailForRecruiter(jobId, applicationId, req.userAccess))
    }
  )

  server.get(
    "/application/job/:jobId/application/:applicationId/reply-token",
    {
      schema: zRoutes.get["/application/job/:jobId/application/:applicationId/reply-token"],
      onRequest: server.auth(zRoutes.get["/application/job/:jobId/application/:applicationId/reply-token"]),
    },
    async (req, res) => {
      const { jobId, applicationId } = req.params
      const result = await getJobApplicationReplyTokenForRecruiter(jobId, applicationId, req.query.intention, req.userAccess)
      return res.status(200).header("cache-control", "no-store").send(result)
    }
  )

  server.post(
    "/application/job/:jobId/application/:applicationId/treated-elsewhere",
    {
      schema: zRoutes.post["/application/job/:jobId/application/:applicationId/treated-elsewhere"],
      onRequest: server.auth(zRoutes.post["/application/job/:jobId/application/:applicationId/treated-elsewhere"]),
    },
    async (req, res) => {
      const { jobId, applicationId } = req.params
      await markJobApplicationTreatedElsewhere(jobId, applicationId, req.userAccess)
      return res.status(200).send({})
    }
  )

  server.post(
    "/application/job/:jobId/application/:applicationId/treated-elsewhere/cancel",
    {
      schema: zRoutes.post["/application/job/:jobId/application/:applicationId/treated-elsewhere/cancel"],
      onRequest: server.auth(zRoutes.post["/application/job/:jobId/application/:applicationId/treated-elsewhere/cancel"]),
    },
    async (req, res) => {
      const { jobId, applicationId } = req.params
      await cancelJobApplicationTreatedElsewhere(jobId, applicationId, req.userAccess)
      return res.status(200).send({})
    }
  )

  server.post(
    "/application/job/:jobId/application/:applicationId/reply/cancel",
    {
      schema: zRoutes.post["/application/job/:jobId/application/:applicationId/reply/cancel"],
      onRequest: server.auth(zRoutes.post["/application/job/:jobId/application/:applicationId/reply/cancel"]),
    },
    async (req, res) => {
      const { jobId, applicationId } = req.params
      await cancelJobApplicationScheduledReply(jobId, applicationId, req.userAccess)
      return res.status(200).send({})
    }
  )

  server.get(
    "/application/job/:jobId/application/:applicationId/attachment",
    {
      schema: zRoutes.get["/application/job/:jobId/application/:applicationId/attachment"],
      onRequest: server.auth(zRoutes.get["/application/job/:jobId/application/:applicationId/attachment"]),
    },
    async (req, res) => {
      const { jobId, applicationId } = req.params
      const { fileName, contentType, content } = await getJobApplicationAttachmentForRecruiter(jobId, applicationId, req.userAccess)
      return res
        .status(200)
        .headers({
          "content-type": contentType,
          "content-disposition": buildAttachmentDisposition(fileName),
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        })
        .send(content)
    }
  )

  server.get(
    "/application/establishment/:establishment_id/export",
    {
      schema: zRoutes.get["/application/establishment/:establishment_id/export"],
      onRequest: server.auth(zRoutes.get["/application/establishment/:establishment_id/export"]),
    },
    async (req, res) => {
      const { fileName, content } = await exportEstablishmentApplicationsForRecruiter(req.params.establishment_id, req.userAccess)
      return res
        .status(200)
        .headers({
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": buildAttachmentDisposition(fileName),
          "cache-control": "no-store",
        })
        .send(content)
    }
  )

  server.get(
    "/application/job/:jobId/export",
    {
      schema: zRoutes.get["/application/job/:jobId/export"],
      onRequest: server.auth(zRoutes.get["/application/job/:jobId/export"]),
    },
    async (req, res) => {
      const { fileName, content } = await exportJobApplicationsForRecruiter(req.params.jobId, req.userAccess)
      return res
        .status(200)
        .headers({
          "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": buildAttachmentDisposition(fileName),
          "cache-control": "no-store",
        })
        .send(content)
    }
  )

  server.get(
    "/application/company/email",
    {
      schema: zRoutes.get["/application/company/email"],
    },
    async (req, res) => {
      const { token } = req.query
      const company_email = await getCompanyEmailFromToken(token)
      return res.status(200).send({ company_email })
    }
  )

  server.post(
    "/application/hellowork",
    {
      schema: zRoutes.post["/application/hellowork"],
      config: rateLimitConfig,
    },
    async (_req, res) => {
      if (_req.headers["x-api-key"] !== config.helloworkApiKey) {
        return res.status(401).send({
          message: "Problème d'authentification",
          code: "Authentication",
        })
      }
      try {
        const result = await buildApplicationFromHelloworkAndSaveToDb(_req.body)
        return res.status(200).send(result)
      } catch (err: any) {
        switch (err.message) {
          case BusinessErrorCodes.BURNER:
          case BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_OFFER:
          case BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_DAY:
          case BusinessErrorCodes.TOO_MANY_APPLICATIONS_PER_SIRET:
            return res.status(400).send({
              message: err.message,
              code: "RejectedCandidate",
            })
          case BusinessErrorCodes.NOTFOUND:
          case BusinessErrorCodes.EXPIRED:
            return res.status(400).send({
              message: err.message,
              code: "Offer",
            })
          case BusinessErrorCodes.FILE_TYPE_NOT_SUPPORTED:
            return res.status(400).send({
              message: err.message,
              code: "Attachment",
            })
          default:
            captureException(err, { extra: { payload: { applicationId: _req.body?.applicationId, jobId: _req.body?.job?.jobId } } })
            return res.status(500).send({
              message: "Erreur interne du serveur",
              code: "InternalServerError",
            })
        }
      }
    }
  )
}
