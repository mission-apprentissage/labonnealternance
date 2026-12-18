import { LBA_ITEM_TYPE_OLD } from "shared/constants/lbaitem"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ApplyLaterModalStep } from "./apply-later"
import { getApplyLaterCloseAction, markApplyLaterPrompted, validateApplyLaterEmail, wasApplyLaterPrompted } from "./apply-later"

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

describe("getApplyLaterCloseAction", () => {
  const closeFrom = (step: ApplyLaterModalStep, overrides: Partial<Parameters<typeof getApplyLaterCloseAction>[0]> = {}) =>
    getApplyLaterCloseAction({ step, fromWidget: false, isDone: false, isLoading: false, alreadyPrompted: false, ...overrides })

  it("propose l'étape à la première fermeture du formulaire non envoyé", () => {
    expect(closeFrom("form")).toBe("prompt")
  })

  it.each([
    ["l'étape a déjà été proposée pour l'offre", { alreadyPrompted: true }],
    ["la candidature est en cours d'envoi", { isLoading: true }],
    ["la candidature est envoyée ou en échec", { isDone: true }],
  ])("ferme directement le formulaire quand %s", (_label, overrides) => {
    expect(closeFrom("form", overrides)).toBe("close")
  })

  it.each(["apply-later", "apply-later-sent"] as const)("ferme la modale en quittant l'étape %s sur le site", (step) => {
    expect(closeFrom(step)).toBe("close")
  })

  it.each(["apply-later", "apply-later-sent"] as const)("ramène au formulaire en quittant l'étape %s dans le widget", (step) => {
    expect(closeFrom(step, { fromWidget: true })).toBe("back-to-form")
  })

  it("ne propose jamais l'étape à la fermeture dans le widget", () => {
    expect(closeFrom("form", { fromWidget: true })).toBe("close")
  })
})

describe("wasApplyLaterPrompted", () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal("window", {
      sessionStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const job = (id: string) => ({ id, ideaType: LBA_ITEM_TYPE_OLD.MATCHA }) as Parameters<typeof wasApplyLaterPrompted>[0]

  it("retient la proposition pour l'offre concernée seulement", () => {
    expect(wasApplyLaterPrompted(job("A"))).toBe(false)

    markApplyLaterPrompted(job("A"))

    expect(wasApplyLaterPrompted(job("A"))).toBe(true)
    expect(wasApplyLaterPrompted(job("B"))).toBe(false)
  })
})
