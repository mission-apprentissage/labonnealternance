import fs from "node:fs"
import { useMongo } from "@tests/utils/mongo.test.utils"
import { JOBPARTNERS_LABEL } from "shared/models/jobs-partners.model"
import rawMeteojobModel from "shared/models/raw-meteojob.model"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { importCleverConnectRaw, importCleverConnectToComputed } from "./import-clever-connect"

const now = new Date("2024-07-21T04:49:06.000+02:00")

describe("import-clever-connect", () => {
  useMongo()

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(now)

    return async () => {
      vi.useRealTimers()
      await getDbCollection("computed_jobs_partners").deleteMany({})
      await getDbCollection("raw_meteojob").deleteMany({})
    }
  })

  it("should test the import of clever connect data into computed_job_partners", async () => {
    const fileStream = fs.createReadStream("server/src/jobs/offre-partenaire/clever-connect/import-clever-connect.test.input.xml")
    await importCleverConnectRaw(rawMeteojobModel.collectionName, JOBPARTNERS_LABEL.METEOJOB, fileStream)
    expect.soft(await getDbCollection("raw_meteojob").countDocuments({})).toBe(4)

    await importCleverConnectToComputed(rawMeteojobModel.collectionName, JOBPARTNERS_LABEL.METEOJOB)
    const jobs = (
      await getDbCollection("computed_jobs_partners")
        .find({ partner_label: JOBPARTNERS_LABEL.METEOJOB }, { projection: { _id: 0, created_at: 0 } })
        .toArray()
    ).sort((a, b) => ((a.partner_job_id ?? "") < (b.partner_job_id ?? "") ? -1 : 1))
    expect.soft(jobs.length).toBe(4)
    expect.soft(jobs).toMatchSnapshot()
  })

  it("should import an offer whose secondary location has no code attribute", async () => {
    const fileStream = fs.createReadStream("server/src/jobs/offre-partenaire/clever-connect/import-clever-connect.test.input.xml")
    await importCleverConnectRaw(rawMeteojobModel.collectionName, JOBPARTNERS_LABEL.METEOJOB, fileStream)
    await importCleverConnectToComputed(rawMeteojobModel.collectionName, JOBPARTNERS_LABEL.METEOJOB)

    // l'offre 00000815 porte une seconde localisation étrangère dont <department> et <state> n'ont pas d'attribut code
    const job = await getDbCollection("computed_jobs_partners").findOne({ partner_label: JOBPARTNERS_LABEL.METEOJOB, partner_job_id: "00000815" })
    expect.soft(job).not.toBe(null)
    expect.soft(job?.workplace_address_city).toBe("Paris")
    expect.soft(job?.workplace_address_zipcode).toBe("75011")
  })
})
