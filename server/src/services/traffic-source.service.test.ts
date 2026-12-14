import { useMongo } from "@tests/utils/mongo.test.utils"
import { ObjectId } from "mongodb"
import { TrafficType } from "shared/models/index"
import { beforeEach, describe, expect, it } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { hashEmail, redactReferer, saveApplicationTrafficSourceIfAny, saveJobTrafficSourceIfAny, saveUserTrafficSourceIfAny } from "./traffic-source.service"

const FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.signature"
const LBA = "https://labonnealternance.apprentissage.beta.gouv.fr"

useMongo()

describe("Recording traffic source", () => {
  beforeEach(async () => {
    return async () => {
      await getDbCollection("trafficsources").deleteMany({})
    }
  })

  it("Le hash est consistant", async () => {
    const result1 = hashEmail("test@test.com")
    const result2 = hashEmail("test@test.com")
    const result3 = hashEmail("autre_test@test.com")

    expect.soft(result1).toEqual(result2)
    expect.soft(result1).not.toEqual(result3)
  })

  it("Un sourceTracking est enregistré si referer", async () => {
    const application_id = new ObjectId()
    await saveApplicationTrafficSourceIfAny({
      application_id,
      applicant_email: "test@test.com",
      source: {
        referer: "referer1",
        utm_campaign: null,
        utm_medium: null,
        utm_source: null,
      },
    })

    const result = await getDbCollection("trafficsources").findOne({ application_id })

    expect.soft(result).toEqual(
      expect.objectContaining({
        referer: "referer1",
        utm_campaign: null,
        utm_medium: null,
        utm_source: null,
        applicant_email_hash: hashEmail("test@test.com"),
        user_id: null,
        traffic_type: TrafficType.APPLICATION,
      })
    )
  })

  it("Un sourceTracking est enregistré si utm_campaign", async () => {
    const user_id_entreprise = new ObjectId()
    await saveUserTrafficSourceIfAny({
      user_id: user_id_entreprise,
      type: TrafficType.ENTREPRISE,
      source: {
        referer: null,
        utm_campaign: "campaign",
        utm_medium: "medium",
        utm_source: "source",
      },
    })

    const user_id_cfa = new ObjectId()
    await saveUserTrafficSourceIfAny({
      user_id: user_id_cfa,
      type: TrafficType.CFA,
      source: {
        referer: "referer2",
        utm_campaign: "campaign",
        utm_medium: "medium",
        utm_source: "source",
      },
    })

    const job_id = new ObjectId()
    await saveJobTrafficSourceIfAny({
      job_id: job_id,
      source: {
        referer: "referer3",
        utm_campaign: "campaign",
        utm_medium: "medium",
        utm_source: "source",
      },
    })

    const resultEntreprise = await getDbCollection("trafficsources").findOne({ user_id: user_id_entreprise })

    expect.soft(resultEntreprise).toEqual(
      expect.objectContaining({
        referer: null,
        utm_campaign: "campaign",
        utm_medium: "medium",
        utm_source: "source",
        traffic_type: TrafficType.ENTREPRISE,
        applicant_email_hash: null,
        job_id: null,
        user_id: user_id_entreprise,
      })
    )

    const resultCfa = await getDbCollection("trafficsources").findOne({ user_id: user_id_cfa })

    expect.soft(resultCfa).toEqual(
      expect.objectContaining({
        referer: "referer2",
        utm_campaign: "campaign",
        utm_medium: "medium",
        utm_source: "source",
        applicant_email_hash: null,
        traffic_type: TrafficType.CFA,
        job_id: null,
        user_id: user_id_cfa,
      })
    )

    const resultJob = await getDbCollection("trafficsources").findOne({ job_id })
    expect.soft(resultJob).toEqual(
      expect.objectContaining({
        referer: "referer3",
        utm_campaign: "campaign",
        utm_medium: "medium",
        utm_source: "source",
        applicant_email_hash: null,
        traffic_type: TrafficType.JOB,
        user_id: null,
        job_id: job_id,
      })
    )
  })

  it("Le jeton porté par un referer LBA n'est pas enregistré", async () => {
    const application_id = new ObjectId()
    await saveApplicationTrafficSourceIfAny({
      application_id,
      applicant_email: "test@test.com",
      source: { referer: `${LBA}/formulaire-intention?id=x&token=${FAKE_JWT}`, utm_campaign: "je-candidate-recruteur", utm_medium: "email", utm_source: "lba" },
    })

    const result = await getDbCollection("trafficsources").findOne({ application_id })

    expect(result?.referer).toBe(`${LBA}/formulaire-intention?id=x&token=[Filtered]`)
  })

  it("Aucun sourcetracking enregistré si ni referer ni campaign", async () => {
    const application_id = new ObjectId()

    const countBefore = await getDbCollection("trafficsources").countDocuments({})

    await saveApplicationTrafficSourceIfAny({
      application_id,
      applicant_email: "test@test.com",
      source: {
        referer: null,
        utm_campaign: null,
        utm_medium: null,
        utm_source: null,
      },
    })

    const countAfter = await getDbCollection("trafficsources").countDocuments({})

    const result = await getDbCollection("trafficsources").findOne({ application_id })

    expect.soft(countBefore).toEqual(countAfter)
    expect.soft(result).toEqual(null)
  })
})

describe("redactReferer", () => {
  it.each([
    [`${LBA}/formulaire-intention?id=x&utm_source=lba&token=${FAKE_JWT}`, `${LBA}/formulaire-intention?id=x&utm_source=lba&token=[Filtered]`],
    [`${LBA}/formulaire-intention?token=${FAKE_JWT}&id=x`, `${LBA}/formulaire-intention?token=[Filtered]&id=x`],
    [`${LBA}/espace-pro?id=x&token=${FAKE_JWT}&utm_medium=email`, `${LBA}/espace-pro?id=x&token=[Filtered]&utm_medium=email`],
    [`${LBA}/espace-pro?id=x&token=${FAKE_JWT}#ancre`, `${LBA}/espace-pro?id=x&token=[Filtered]#ancre`],
    [`${LBA}/espace-pro?authToken=${FAKE_JWT}`, `${LBA}/espace-pro?authToken=[Filtered]`],
    [`${LBA}/page#fragment?token=${FAKE_JWT}`, `${LBA}/page#fragment?token=[Filtered]`],
    [`https://labonnealternance-recette.apprentissage.beta.gouv.fr/x?token=${FAKE_JWT}`, "https://labonnealternance-recette.apprentissage.beta.gouv.fr/x?token=[Filtered]"],
  ])("masque le jeton d'un lien LBA : %s", (referer, expected) => {
    expect(redactReferer(referer)).toBe(expected)
  })

  it.each([
    "https://www.google.com/?token=abc",
    "https://exemple.fr/labonnealternance?token=abc",
    `${LBA}/recherche?q=d%C3%A9veloppeur&lat=48.85#resultats`,
    "pas une url ?token=abc",
    "",
  ])("laisse intact : %s", (referer) => {
    expect(redactReferer(referer)).toBe(referer)
  })

  it("laisse passer null", () => {
    expect(redactReferer(null)).toBe(null)
  })
})
