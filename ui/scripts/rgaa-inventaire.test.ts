import path from "node:path"
import { describe, expect, it } from "vitest"
import { inventorierPages, pagesRendant, REPO_DIR } from "./rgaa-inventaire.mjs"

describe("rgaa-inventaire", () => {
  const inventaire = inventorierPages()

  it("classe hors score les seules pages d'administration", () => {
    for (const page of inventaire.pages) {
      expect(page.perimetre, page.route).toBe(page.route.startsWith("/espace-pro/administration") ? "hors-score" : "score")
    }
    expect(inventaire.totaux.score + inventaire.totaux.horsScore).toBe(inventaire.totaux.pages)
  })

  it("retire les groupes de route et garde les segments dynamiques", () => {
    expect(inventaire.pages).toContainEqual({ route: "/grille-accessibilite", perimetre: "score", fichier: "ui/app/(editorial)/grille-accessibilite/page.tsx" })
    expect(inventaire.pages.some((page) => page.route.includes("(") || page.route.includes("@"))).toBe(false)
    expect(inventaire.pages.some((page) => page.route.includes("["))).toBe(true)
  })

  it("liste les états racine (not-found, error, global-error, loading)", () => {
    const racine = inventaire.etats.filter((etat) => etat.route === "/").map((etat) => etat.etat)
    expect(racine).toEqual(expect.arrayContaining(["not-found", "error", "global-error", "loading"]))
  })

  it("remonte d'un composant aux pages qui le rendent, via les imports et les layouts", () => {
    const [grille] = pagesRendant([path.join(REPO_DIR, "ui/app/(editorial)/grille-accessibilite/_components/StatutBadge.tsx")], inventaire)
    expect(grille.pages.map((page) => page.route)).toEqual(["/grille-accessibilite"])

    const [footer] = pagesRendant([path.join(REPO_DIR, "ui/app/_components/Footer.tsx")], inventaire)
    expect(footer.enveloppes).toContain("ui/app/(editorial)/layout.tsx")
    expect(footer.pages.map((page) => page.route)).toContain("/plan-du-site")
  })

  it("signale un fichier introuvable", () => {
    expect(pagesRendant([path.join(REPO_DIR, "ui/inexistant.tsx")], inventaire)).toEqual([{ fichier: path.join(REPO_DIR, "ui/inexistant.tsx"), erreur: "fichier introuvable" }])
  })
})
