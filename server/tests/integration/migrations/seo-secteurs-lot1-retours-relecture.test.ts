import { useMongo } from "@tests/utils/mongo.test.utils"
import { describe, expect, it } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { up as upLot1 } from "@/migrations/20261116120000-seo-secteurs-lot1"
import { up } from "@/migrations/20261125120000-seo-secteurs-lot1-retours-relecture"

describe("migration seo-secteurs-lot1-retours-relecture", () => {
  useMongo()

  it("réécrit le contenu éditorial et conserve les champs calculés", async () => {
    await upLot1()
    await getDbCollection("seo_secteurs").updateOne({ slug: "informatique" }, { $set: { job_count: 42, "chiffres_cles.0.libelle": "ancien libellé" } })

    await up()

    const secteur = await getDbCollection("seo_secteurs").findOne({ slug: "informatique" })
    expect(secteur?.job_count).toBe(42)
    expect(secteur?.chiffres_cles[0]?.libelle).toBe("métiers différents dans ce secteur")
  })
})
