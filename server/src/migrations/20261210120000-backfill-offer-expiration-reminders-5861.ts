import { JOBPARTNERS_LABEL, OFFER_EXPIRATION_REMINDER_TYPE } from "shared/models/jobs-partners.model"

import { logger } from "@/common/logger"
import { getDbCollection } from "@/common/utils/mongodb-utils"

/**
 * Amorce offer_expiration_reminders (#5861) depuis relance_mail_expiration_J7 / J1. Une prolongation remet ces deux champs
 * à null : une date encore présente se rapporte donc au cycle en cours, dont offer_expiration est la date d'expiration.
 * Les envois antérieurs à une prolongation sont perdus.
 */
export const up = async () => {
  for (const [type, field] of [
    [OFFER_EXPIRATION_REMINDER_TYPE.J7, "relance_mail_expiration_J7"],
    [OFFER_EXPIRATION_REMINDER_TYPE.J1, "relance_mail_expiration_J1"],
  ] as const) {
    const { modifiedCount } = await getDbCollection("jobs_partners").updateMany(
      {
        partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
        [field]: { $type: "date" },
        offer_expiration: { $type: "date" },
        "offer_expiration_reminders.type": { $ne: type },
      },
      [
        {
          $set: {
            offer_expiration_reminders: {
              $concatArrays: [{ $ifNull: ["$offer_expiration_reminders", []] }, [{ type, sent_at: `$${field}`, offer_expiration: "$offer_expiration" }]],
            },
          },
        },
      ],
      { bypassDocumentValidation: true }
    )
    logger.info(`backfill offer_expiration_reminders 5861 : ${modifiedCount} offres avec un envoi ${type}`)
  }
}

// set to false ONLY IF migration does not imply a breaking change (ex: update field value or add index)
export const requireShutdown: boolean = false
