import { JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"

import { logger } from "@/common/logger"
import { asyncForEach } from "@/common/utils/async-utils"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { sentryCaptureException } from "@/common/utils/sentry-utils"
import { getApplicationByJobCount } from "@/services/application.service"
import { APPLICATION_COUNT_REMINDER_THRESHOLD, sendApplicationCountReminder } from "@/services/application-count-reminder.service"
import { APPLICATION_COUNT_THRESHOLD, closeJobsOnApplicationThreshold } from "@/services/application-threshold.service"

const sendMissedApplicationCountReminders = async (jobs: IJobsPartnersOfferPrivate[], getCount: (job: IJobsPartnersOfferPrivate) => number) => {
  let sent = 0
  await asyncForEach(jobs, async (job) => {
    try {
      if (await sendApplicationCountReminder(job._id, getCount(job))) sent++
    } catch (err) {
      logger.error(err, `closeJobsPartnersOnApplicationThreshold: envoi de l'email d'invitation à clôturer, offre id=${job._id}, erreur`)
      sentryCaptureException(err)
    }
  })
  if (jobs.length) {
    logger.info(`closeJobsPartnersOnApplicationThreshold: ${sent}/${jobs.length} emails d'invitation à clôturer rattrapés`)
  }
}

/**
 * @description Filet de sécurité des règles appliquées au dépôt : clôture des offres LBA actives restées au-dessus du
 * seuil (cf. closeJobsOnApplicationThreshold), et email d'invitation à clôturer manqué (cf. sendApplicationCountReminder).
 */
export const closeJobsPartnersOnApplicationThreshold = async (payload?: { threshold?: string | number; reminderThreshold?: string | number }) => {
  // Surchargeables (CLI --threshold, --reminder-threshold) pour tester en preview sans créer autant de candidatures réelles.
  const threshold = payload?.threshold !== undefined ? Number(payload.threshold) : APPLICATION_COUNT_THRESHOLD
  const reminderThreshold = payload?.reminderThreshold !== undefined ? Number(payload.reminderThreshold) : APPLICATION_COUNT_REMINDER_THRESHOLD

  const activeJobs = await getDbCollection("jobs_partners").find({ partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA, offer_status: JOB_STATUS_ENGLISH.ACTIVE }).toArray()

  if (!activeJobs.length) {
    logger.info("closeJobsPartnersOnApplicationThreshold: aucune offre active à vérifier.")
    return
  }

  const applicationCounts = await getApplicationByJobCount(activeJobs.map((job) => job._id))
  const countByJobId = new Map(applicationCounts.map((appCount) => [appCount._id, appCount.count]))

  const getCount = (job: IJobsPartnersOfferPrivate) => countByJobId.get(job._id.toString()) ?? 0

  await sendMissedApplicationCountReminders(
    activeJobs.filter((job) => !job.relance_mail_seuil_candidatures && getCount(job) >= reminderThreshold && getCount(job) < threshold),
    getCount
  )

  const jobsToClose = activeJobs.filter((job) => getCount(job) >= threshold)

  if (!jobsToClose.length) {
    logger.info(`closeJobsPartnersOnApplicationThreshold: aucune offre n'a atteint le seuil de ${threshold} candidatures.`)
    return
  }

  const closedJobs = await closeJobsOnApplicationThreshold(
    jobsToClose.map(({ _id }) => _id),
    threshold
  )

  logger.info(`closeJobsPartnersOnApplicationThreshold: ${closedJobs.length} offres clôturées (seuil de ${threshold} candidatures atteint)`)
}
