import { useMongo } from "@tests/utils/mongo.test.utils"
import { SEO_METIER_PAGES } from "shared/constants/seo-metier-pages"
import { describe, expect, it } from "vitest"
import { getDbCollection } from "@/common/utils/mongodb-utils"
import { secteursData as secteursLot1 } from "@/migrations/20261116120000-seo-secteurs-lot1"
import { secteursData, up } from "@/migrations/20261207120000-seo-secteurs-lot2"

const metiersLies = secteursData.flatMap((s) => s.metiers).filter((m) => m.metier_slug)

describe("migration seo-secteurs-lot2", () => {
  useMongo()

  it("crée les 9 pages secteur avec des codes ROME dédupliqués", async () => {
    await up()
    const secteurs = await getDbCollection("seo_secteurs")
      .find({ slug: { $in: secteursData.map((s) => s.slug) } })
      .toArray()
    expect(secteurs).toHaveLength(9)
    for (const secteur of secteurs) {
      expect(new Set(secteur.romes).size, secteur.slug).toBe(secteur.romes.length)
    }
  })

  it("est rejouable sans doublon et recalcule les champs calculés", async () => {
    await up()
    await getDbCollection("seo_secteurs").updateOne({ slug: "commerce" }, { $set: { job_count: 42 } })
    await up()
    expect(await getDbCollection("seo_secteurs").countDocuments({ slug: "commerce" })).toBe(1)
    expect((await getDbCollection("seo_secteurs").findOne({ slug: "commerce" }))?.job_count).toBe(0)
  })

  it("n'a pas de slug en commun avec le lot 1 et pas de doublon interne", () => {
    const slugs = secteursData.map((s) => s.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const secteur of secteursLot1) expect(slugs).not.toContain(secteur.slug)
  })

  it("affiche un nombre de métiers égal au nombre de codes ROME distincts", () => {
    for (const secteur of secteursData) {
      const romes = new Set(secteur.metiers.flatMap((m) => m.romes))
      const chiffre = secteur.chiffres_cles.find((c) => c.libelle === "métiers différents dans ce secteur")
      expect(chiffre?.valeur, secteur.slug).toBe(String(romes.size))
    }
  })

  it("ne renvoie que vers des pages métier publiées", () => {
    const publiees = SEO_METIER_PAGES.map((p) => p.slug)
    for (const metier of metiersLies) {
      expect(publiees, `${metier.libelle} → ${metier.metier_slug}`).toContain(metier.metier_slug)
    }
  })

  // Le compteur de la carte doit porter sur le même périmètre que la page métier vers laquelle elle renvoie.
  it("ne renvoie vers une page métier que si la carte couvre ses codes ROME", () => {
    for (const metier of metiersLies) {
      const page = SEO_METIER_PAGES.find((p) => p.slug === metier.metier_slug)
      for (const rome of page?.romes ?? []) {
        expect(metier.romes, `${metier.libelle} → ${metier.metier_slug}`).toContain(rome)
      }
    }
  })

  it("cite une source pour chaque chiffre", () => {
    for (const secteur of secteursData) {
      for (const chiffre of secteur.chiffres_cles) {
        expect(chiffre.source_libelle, secteur.slug).not.toBe("")
        expect(chiffre.source_url, secteur.slug).toMatch(/^https:\/\//)
      }
    }
  })
})
