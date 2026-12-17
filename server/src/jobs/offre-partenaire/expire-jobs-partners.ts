import { JOB_STATUS_ENGLISH } from "shared/models/index"
import { JOB_PARTNER_BUSINESS_ERROR } from "shared/models/jobs-partners-computed.model"

import { logger } from "@/common/logger"
import { changeJobsPartnersStatus, JOB_AUTO_CLOSURE_ORIGIN, JOB_PENDING_EXPIRATION_ORIGIN } from "@/services/job-partner-status.service"

export const expireJobsPartners = async () => {
  const now = new Date()
  const expired = { offer_expiration: { $lt: now } }
  const reason = `${JOB_PARTNER_BUSINESS_ERROR.EXPIRED} (date dépassée)`

  // Une offre en modération sans décision expire à sa date, comme une offre publiée (#5499). Le recruteur d'une offre
  // publiée est prévenu le lendemain (cf. sendAutoClosedOffersEmails).
  const published = await changeJobsPartnersStatus(
    { ...expired, offer_status: { $in: [JOB_STATUS_ENGLISH.ACTIVE, JOB_STATUS_ENGLISH.EN_MODERATION] } },
    { status: JOB_STATUS_ENGLISH.ANNULEE, reason, grantedBy: JOB_AUTO_CLOSURE_ORIGIN.EXPIRATION, date: now }
  )
  const pending = await changeJobsPartnersStatus(
    { ...expired, offer_status: JOB_STATUS_ENGLISH.EN_ATTENTE },
    { status: JOB_STATUS_ENGLISH.ANNULEE, reason, grantedBy: JOB_PENDING_EXPIRATION_ORIGIN, date: now }
  )
  logger.info(`expireJobsPartners: ${published.modifiedCount} offres expirées, ${pending.modifiedCount} offres en attente expirées`)
}
