import { useMongo } from "@tests/utils/mongo.test.utils"
import { ObjectId } from "mongodb"
import { describe, expect, it } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { up } from "@/migrations/20261130120000-unset-salaire-seo-diplomes-5953"

describe("migration unset-salaire-seo-diplomes-5953", () => {
  useMongo()

  const diplome = (slug: string, salaire: string) => ({
    _id: new ObjectId(),
    slug,
    titre: slug,
    sousTitre: slug,
    intituleLongFormation: slug,
    romes: ["M1607"],
    kpis: { duration: "2 ans", entreprises: 0, offres: 0, salaire },
    description: { text: "", objectifs: [] },
    programme: { text: "", sections: { enseignements_generaux: [], enseignements_professionnels: [], competences_developpees: [] } },
    ecoles: [],
    metiers: { text: "", liste: [] },
    cards: [],
    created_at: new Date("2026-09-25T00:00:00.000Z"),
    updated_at: new Date("2026-09-25T00:00:00.000Z"),
  })

  it("retire le salaire de toutes les pages diplôme", async () => {
    await getDbCollection("seo_diplomes").insertMany([diplome("cap-cuisine", "504€ - 1 867€"), diplome("bts-cg", "1120€-1300€")] as never[], { bypassDocumentValidation: true })

    await up()

    const diplomes = await getDbCollection("seo_diplomes").find({}).toArray()
    expect(diplomes).toHaveLength(2)
    for (const { slug, kpis } of diplomes) {
      expect(kpis, slug).toEqual({ duration: "2 ans", entreprises: 0, offres: 0 })
    }
  })
})
