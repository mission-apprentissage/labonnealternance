import type { ObjectId } from "mongodb"
import { JOB_STATUS_ENGLISH } from "shared/models/index"
import type { IJobsPartnersOfferPrivate } from "shared/models/jobs-partners.model"

import { asyncForEach } from "@/common/utils/async-utils"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { buildJobStatusChangeUpdate, JOB_AUTO_CLOSURE_ORIGIN } from "@/services/job-partner-status.service"
import { syncJobPartnersToSearchItemsInBackground } from "@/services/search/search-items.service"

/** Nombre de candidatures à partir duquel on considère que le recruteur n'a plus besoin d'en recevoir. */
export const APPLICATION_COUNT_THRESHOLD = 80

export const buildApplicationThresholdReason = (threshold: number) => `seuil de ${threshold} candidatures atteint`

/**
 * Seul point de clôture au seuil de candidatures, appelé au dépôt de la candidature qui atteint le
 * seuil et par le cron closeJobsPartnersOnApplicationThreshold, qui rattrape les offres manquées.
 *
 * Le filtre sur ACTIVE rend l'appel idempotent : une offre déjà close par l'autre déclencheur n'est
 * pas tracée deux fois. Le recruteur d'une offre LBA est prévenu le lendemain (cf. sendAutoClosedOffersEmails).
 */
export const closeJobsOnApplicationThreshold = async (jobIds: ObjectId[], threshold: number = APPLICATION_COUNT_THRESHOLD): Promise<IJobsPartnersOfferPrivate[]> => {
  const now = new Date()
  const closedJobs: IJobsPartnersOfferPrivate[] = []

  await asyncForEach(jobIds, async (_id) => {
    const found = await getDbCollection("jobs_partners").findOneAndUpdate(
      { _id, offer_status: JOB_STATUS_ENGLISH.ACTIVE },
      buildJobStatusChangeUpdate({
        status: JOB_STATUS_ENGLISH.ANNULEE,
        reason: buildApplicationThresholdReason(threshold),
        grantedBy: JOB_AUTO_CLOSURE_ORIGIN.APPLICATION_THRESHOLD,
        date: now,
      }),
      { returnDocument: "after" }
    )
    if (found) {
      closedJobs.push(found)
    }
  })

  if (closedJobs.length) {
    syncJobPartnersToSearchItemsInBackground(closedJobs.map(({ _id }) => _id))
  }
  return closedJobs
}
