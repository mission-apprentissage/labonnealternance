import { readFileSync } from "node:fs"
import path from "node:path"
import type { Metadata } from "next"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const { DEFAULT_OG_IMAGES, METADATA } = await import("./routes.metadata.utils")

describe("METADATA.dynamic.metierJobById", () => {
  it("construit un title calé sur les requêtes « alternance {secteur} »", () => {
    expect(METADATA.dynamic.metierJobById("Ressources humaines").title).toBe("Alternance ressources humaines : offres et formations | La bonne alternance")
  })

  it("construit une description propre au secteur", () => {
    expect(METADATA.dynamic.metierJobById("Coiffure").description).toBe(
      "Coiffure en alternance : offres d'emploi en apprentissage ou en contrat pro, entreprises qui recrutent et formations du CAP au master partout en France. Service public gratuit."
    )
  })
})

describe("DEFAULT_OG_IMAGES", () => {
  const appDir = path.join(import.meta.dirname, "../app")

  it("reprend les dimensions et l'alt de app/opengraph-image.png", () => {
    const png = readFileSync(path.join(appDir, "opengraph-image.png"))
    // En-tête IHDR : signature (8 octets), longueur et type de chunk (8), puis largeur et hauteur sur 4 octets chacune.
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG")
    const [image] = DEFAULT_OG_IMAGES
    expect({ width: image.width, height: image.height }).toEqual({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })
    expect(image.alt).toBe(readFileSync(path.join(appDir, "opengraph-image.alt.txt"), "utf8").trim())
  })
})

describe("METADATA.static — openGraph de page", () => {
  const withOpenGraph = Object.entries(METADATA.static).flatMap(([key, build]) => {
    const { openGraph } = build() as Metadata
    return openGraph ? [{ key, openGraph }] : []
  })

  it("trouve au moins une page qui définit son openGraph", () => {
    expect(withOpenGraph.length).toBeGreaterThan(0)
  })

  // Un openGraph de page remplace celui du layout en bloc : sans images, l'aperçu de partage n'a plus de visuel.
  it.each(withOpenGraph)("$key fournit ses images", ({ openGraph }) => {
    expect(openGraph.images).toBeTruthy()
  })
})
