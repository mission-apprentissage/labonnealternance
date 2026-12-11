import { createJobPartner } from "@tests/utils/jobsPartners.test.utils"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import { describe, expect, it } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { up } from "@/migrations/20261210120000-backfill-offer-expiration-reminders-5861"

describe("migration backfill-offer-expiration-reminders-5861", () => {
  useMongo()

  const offer_expiration = new Date("2026-12-17T10:00:00.000Z")
  const j7 = new Date("2026-12-10T08:00:00.000Z")
  const j1 = new Date("2026-12-16T08:00:00.000Z")

  it("reprend les envois J-7 et J-1 encore présents, une seule fois", async () => {
    const both = await createJobPartner({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_expiration,
      relance_mail_expiration_J7: j7,
      relance_mail_expiration_J1: j1,
    })
    const none = await createJobPartner({
      partner_label: JOBPARTNERS_LABEL.OFFRES_EMPLOI_LBA,
      offer_expiration,
      relance_mail_expiration_J7: null,
      relance_mail_expiration_J1: null,
    })

    await up()
    await up()

    const [updatedBoth, updatedNone] = await Promise.all([both, none].map(({ _id }) => getDbCollection("jobs_partners").findOne({ _id })))
    expect.soft(updatedBoth?.offer_expiration_reminders).toEqual([
      { type: "J7", sent_at: j7, offer_expiration },
      { type: "J1", sent_at: j1, offer_expiration },
    ])
    expect.soft(updatedNone?.offer_expiration_reminders).toBeUndefined()
  })
})
