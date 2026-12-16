import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createServerFieldErrors } from "./submit-with-focus-on-error"

// Projet ui sans DOM : seuls les appels de focusFirstInvalidField sont simulés, chaque champ gardant sa position dans la page.
const FOLLOWING = 4
const fakeField = (name: string, position: number) => ({
  name,
  position,
  focus: vi.fn(),
  scrollIntoView: vi.fn(),
  compareDocumentPosition: (other: { position: number }) => (other.position > position ? FOLLOWING : 2),
})

const rejectedName = { last_name: "Dupont", first_name: "Jean" }
const nameError = { message: "Ce nom et ce prénom sont ceux de votre compte CFA.", rejectedValues: rejectedName }

describe("createServerFieldErrors", () => {
  const fields = { last_name: fakeField("last_name", 1), first_name: fakeField("first_name", 2), phone: fakeField("phone", 3) }

  beforeEach(() => {
    vi.stubGlobal("Node", { DOCUMENT_POSITION_FOLLOWING: FOLLOWING })
    vi.stubGlobal("CSS", { escape: (value: string) => value })
    vi.stubGlobal("document", { querySelector: (selector: string) => Object.values(fields).find(({ name }) => selector === `[name="${name}"]`) ?? null })
    for (const field of Object.values(fields)) field.focus.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("maintient une erreur nom + prénom tant que les deux valeurs rejetées sont inchangées", () => {
    const { validate, setServerFieldErrors } = createServerFieldErrors()
    setServerFieldErrors(vi.fn(), [
      { name: "last_name", ...nameError },
      { name: "first_name", ...nameError },
    ])

    expect(validate({ ...rejectedName, phone: "0611223344" })).toEqual({ last_name: nameError.message, first_name: nameError.message })
  })

  it("lève l'erreur des deux champs dès que l'un des deux change", () => {
    const { validate, setServerFieldErrors } = createServerFieldErrors()
    setServerFieldErrors(vi.fn(), [
      { name: "last_name", ...nameError },
      { name: "first_name", ...nameError },
    ])

    expect(validate({ ...rejectedName, first_name: "Marie" })).toEqual({})
    expect(validate({ ...rejectedName, last_name: "Martin" })).toEqual({})
  })

  it("rétablit l'erreur quand les valeurs rejetées reviennent à l'identique", () => {
    const { validate, setServerFieldErrors } = createServerFieldErrors()
    setServerFieldErrors(vi.fn(), [{ name: "last_name", ...nameError }])

    expect(validate({ ...rejectedName, first_name: "Marie" })).toEqual({})
    expect(validate(rejectedName)).toEqual({ last_name: nameError.message })
  })

  it("pose chaque message et donne le focus au premier champ en erreur dans l'ordre de la page", () => {
    const setFieldError = vi.fn()
    const { setServerFieldErrors } = createServerFieldErrors()

    setServerFieldErrors(setFieldError, [
      { name: "phone", message: "Ce numéro est celui de votre compte CFA.", rejectedValues: { phone: "0145678912" } },
      { name: "first_name", ...nameError },
    ])

    expect(setFieldError.mock.calls).toEqual([
      ["phone", "Ce numéro est celui de votre compte CFA."],
      ["first_name", nameError.message],
    ])
    expect(fields.first_name.focus).toHaveBeenCalledOnce()
    expect(fields.phone.focus).not.toHaveBeenCalled()
  })

  it("setServerFieldError ne dépend que de la valeur du champ", () => {
    const { validate, setServerFieldError } = createServerFieldErrors()
    setServerFieldError(vi.fn(), "phone", "0145678912", "Ce numéro est celui de votre compte CFA.")

    expect(validate({ phone: "0145678912", last_name: "Autre" })).toEqual({ phone: "Ce numéro est celui de votre compte CFA." })
    expect(validate({ phone: "0611223344" })).toEqual({})
  })
})
