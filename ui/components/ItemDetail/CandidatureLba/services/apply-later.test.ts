import { describe, expect, it } from "vitest"
import { validateApplyLaterEmail } from "./apply-later"

describe("validateApplyLaterEmail", () => {
  it.each(["", "   "])("demande une adresse quand le champ est vide (%j)", (email) => {
    expect(validateApplyLaterEmail(email)).toBe("Saisissez votre adresse e-mail.")
  })

  it.each(["jean.dupont@exemple", "jean.dupont", "@exemple.fr"])("refuse un format invalide (%s)", (email) => {
    expect(validateApplyLaterEmail(email)).toBe("Saisissez une adresse e-mail valide, par exemple : nom@domaine.fr")
  })

  it("accepte une adresse valide entourée d'espaces", () => {
    expect(validateApplyLaterEmail("  jean.dupont@exemple.fr ")).toBeNull()
  })
})
