import { useMongo } from "@tests/utils/mongo.test.utils"
import { ObjectId } from "mongodb"
import type { ITrafficSource } from "shared/models/index"
import { TrafficType } from "shared/models/index"
import { describe, expect, it } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { up } from "@/migrations/20261207120000-redact-trafficsources-referer-token-6169"
import { redactReferer } from "@/services/traffic-source.service"

const FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.signature"
const LBA = "https://labonnealternance.apprentissage.beta.gouv.fr"

// cf. backfill-offer-status-history-lba-5429.test.ts pour l'emplacement de ce test hors du dossier migrations
describe("migration redact-trafficsources-referer-token-6169", () => {
  useMongo()

  const generateTrafficSource = (referer: string | null): ITrafficSource => ({
    _id: new ObjectId(),
    traffic_type: TrafficType.ENTREPRISE,
    referer,
    utm_campaign: null,
    utm_medium: null,
    utm_source: null,
    created_at: new Date("2026-01-01"),
  })

  const referers = [
    `${LBA}/formulaire-intention?company_recruitment_intention=entretien&id=x&utm_source=lba&token=${FAKE_JWT}`,
    `${LBA}/formulaire-intention?token=${FAKE_JWT}&id=x`,
    `${LBA}/espace-pro?id=x&token=${FAKE_JWT}#ancre`,
    `${LBA}/espace-pro?token=&id=x`,
    `${LBA}/espace-pro?TOKEN=${FAKE_JWT}&authToken=${FAKE_JWT}&token=${FAKE_JWT}`,
    `${LBA}/espace-pro?id=x&token=[Filtered]&other_token=${FAKE_JWT}`,
    `https://labonnealternance-recette.apprentissage.beta.gouv.fr/x?token=${FAKE_JWT}`,
    `${LBA}/recherche?q=d%C3%A9veloppeur#resultats`,
    `${LBA}/page#fragment?token=${FAKE_JWT}`,
    "https://www.google.com/?token=abc",
    "https://exemple.fr/labonnealternance?token=abc",
    null,
  ]

  it("masque les jetons des referers LBA selon la règle de redactReferer, sans toucher aux autres", async () => {
    const docs = referers.map(generateTrafficSource)
    await getDbCollection("trafficsources").insertMany(docs)

    await up()

    const migrated = await getDbCollection("trafficsources")
      .find({}, { projection: { referer: 1 } })
      .toArray()
    const refererById = new Map(migrated.map(({ _id, referer }) => [_id.toString(), referer]))
    expect(docs.map(({ _id }) => refererById.get(_id.toString()))).toEqual(referers.map(redactReferer))
    expect(migrated.some(({ referer }) => referer?.startsWith(LBA) && referer.includes(FAKE_JWT))).toBe(false)
  })

  it("est idempotente", async () => {
    await getDbCollection("trafficsources").insertMany(referers.map(generateTrafficSource))

    await up()
    const first = await getDbCollection("trafficsources").find({}).sort({ _id: 1 }).toArray()
    await up()
    const second = await getDbCollection("trafficsources").find({}).sort({ _id: 1 }).toArray()

    expect(second).toEqual(first)
  })
})
