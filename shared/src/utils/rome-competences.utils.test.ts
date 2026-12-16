import { describe, expect, it } from "vitest"
import { isRomeCertificationKnowledge, ROME_SAVOIRS_CERTIFICATIONS_LIBELLE, withoutRomeCertifications } from "./rome-competences.utils.js"

describe("withoutRomeCertifications", () => {
  const normes = { libelle: "Normes et procédés", items: [{ libelle: "HACCP" }] }
  const certifications = { libelle: ROME_SAVOIRS_CERTIFICATIONS_LIBELLE, items: [{ libelle: "CAP Boulanger" }] }

  it("retire la catégorie et garde les autres dans leur ordre", () => {
    const savoirFaire = [{ libelle: "Production", items: [] }]
    expect(withoutRomeCertifications({ savoir_faire: savoirFaire, savoirs: [certifications, normes] })).toEqual({ savoir_faire: savoirFaire, savoirs: [normes] })
  })

  it("rend une liste vide quand la catégorie était la seule", () => {
    expect(withoutRomeCertifications({ savoirs: [certifications] })).toEqual({ savoirs: [] })
  })

  it.each([null, undefined])("garde savoirs à %j", (savoirs) => {
    expect(withoutRomeCertifications({ savoirs })).toEqual({ savoirs })
  })
})

describe("isRomeCertificationKnowledge", () => {
  it.each([
    [`${ROME_SAVOIRS_CERTIFICATIONS_LIBELLE}\tCAP Boulanger`, true],
    ["Normes et procédés\tHACCP", false],
    [ROME_SAVOIRS_CERTIFICATIONS_LIBELLE, false],
  ])("%j → %j", (knowledge, expected) => {
    expect(isRomeCertificationKnowledge(knowledge)).toBe(expected)
  })
})
