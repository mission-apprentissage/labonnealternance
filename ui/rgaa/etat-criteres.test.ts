import { describe, expect, it } from "vitest"
import { inventorierPages } from "@/scripts/rgaa-inventaire.mjs"
import { calculerSynthese, ETAT_CRITERES, zEtatCriteres } from "./etat-criteres"

const criteres = ETAT_CRITERES.thematiques.flatMap((thematique) => thematique.criteres)

describe("etat-criteres.json", () => {
  it("couvre le référentiel RGAA 4.1.2 : 13 thématiques, 106 critères, 258 tests", () => {
    expect(ETAT_CRITERES.thematiques.map((thematique) => thematique.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
    expect(criteres).toHaveLength(106)
    expect(criteres.flatMap((critere) => critere.tests)).toHaveLength(258)
  })

  it("numérote chaque critère dans sa thématique et chaque test dans son critère", () => {
    for (const thematique of ETAT_CRITERES.thematiques) {
      thematique.criteres.forEach((critere, index) => {
        expect(critere.numero).toBe(`${thematique.numero}.${index + 1}`)
        critere.tests.forEach((test, indexTest) => expect(test.numero).toBe(`${critere.numero}.${indexTest + 1}`))
      })
    }
  })

  it("porte une synthèse égale à celle recalculée depuis les critères", () => {
    expect(ETAT_CRITERES.synthese).toEqual(calculerSynthese(ETAT_CRITERES.thematiques))
  })

  it("ne cite que des pages de l'inventaire, chacune dans son périmètre", () => {
    const inventaire = inventorierPages()
    const entrees = [...inventaire.pages, ...inventaire.etats]
    const perimetreDe = (fichier: string) => entrees.find((entree) => entree.fichier === fichier)?.perimetre

    for (const critere of criteres) {
      for (const page of critere.pagesNonConformes) expect(perimetreDe(page.fichier), `${critere.numero} : ${page.fichier}`).toBe("score")
      for (const page of critere.pagesAdministrationNonConformes) expect(perimetreDe(page.fichier), `${critere.numero} : ${page.fichier}`).toBe("hors-score")
    }
  })

  it("ne déclare pas plus de pages comptées que de pages contrôlées", () => {
    const { pagesComptees, pagesControlees } = ETAT_CRITERES.perimetre
    expect(pagesComptees).toBeLessThanOrEqual(pagesControlees)
    for (const critere of criteres) {
      if (critere.pagesApplicables !== null) expect(critere.pagesApplicables).toBeLessThanOrEqual(pagesComptees)
    }
  })

  it("refuse une page comptée non conforme sur un critère qui n'est pas NC", () => {
    const etat = structuredClone(ETAT_CRITERES)
    const critere = etat.thematiques[0].criteres[0]
    critere.statut = "C"
    critere.pagesNonConformes = [{ route: "/", fichier: "ui/app/(home)/page.tsx" }]

    const resultat = zEtatCriteres.safeParse(etat)
    expect(resultat.success).toBe(false)
    expect(resultat.error?.issues.map((issue) => issue.message)).toContain("1.1 : une page comptée non conforme impose le statut NC")
  })
})
