import { EntrepriseErrorCodes } from "shared/constants/error-codes"
import { describe, expect, it } from "vitest"
import { ApiError } from "@/utils/api.utils"
import { getContactSameAsCfaFieldErrors } from "./partner-contact"

const values = { last_name: "Dupont", first_name: "Jean", phone: "0145678912", email: "jean.dupont@cfa.fr" }

const apiError = (statusCode: number, errorData: unknown, message = "Bad Request") =>
  new ApiError({ path: "", params: {}, querystring: {}, requestHeaders: {}, responseHeaders: {}, name: "Bad Request", statusCode, message, errorData })

describe("getContactSameAsCfaFieldErrors", () => {
  it("donne un message par champ refusé, nom et prénom dépendant l'un de l'autre", () => {
    const err = apiError(400, {
      error: EntrepriseErrorCodes.CONTACT_SAME_AS_CFA,
      fields: { last_name: EntrepriseErrorCodes.NAME_SAME_AS_CFA, first_name: EntrepriseErrorCodes.NAME_SAME_AS_CFA, phone: EntrepriseErrorCodes.PHONE_SAME_AS_CFA },
    })

    expect(getContactSameAsCfaFieldErrors(err, values)).toEqual([
      {
        name: "last_name",
        message: "Ce nom et ce prénom sont ceux de votre compte CFA. Indiquez une personne de l’entreprise.",
        rejectedValues: { last_name: "Dupont", first_name: "Jean" },
      },
      {
        name: "first_name",
        message: "Ce nom et ce prénom sont ceux de votre compte CFA. Indiquez une personne de l’entreprise.",
        rejectedValues: { last_name: "Dupont", first_name: "Jean" },
      },
      { name: "phone", message: "Ce numéro est celui de votre compte CFA. Indiquez celui de l’entreprise.", rejectedValues: { phone: "0145678912" } },
    ])
  })

  it("donne le message de l'e-mail", () => {
    const err = apiError(400, { error: EntrepriseErrorCodes.CONTACT_SAME_AS_CFA, fields: { email: EntrepriseErrorCodes.EMAIL_SAME_AS_CFA } })

    expect(getContactSameAsCfaFieldErrors(err, values)).toEqual([
      { name: "email", message: "Cet e-mail est celui de votre compte CFA. Indiquez celui de l’entreprise.", rejectedValues: { email: "jean.dupont@cfa.fr" } },
    ])
  })

  it.each([
    ["une autre erreur métier", apiError(400, { error: "EMAIL_ALREADY_EXISTS" })],
    ["une erreur sans données", apiError(500, null)],
    ["une erreur non API", new Error("réseau")],
  ])("renvoie null pour %s", (_, err) => {
    expect(getContactSameAsCfaFieldErrors(err, values)).toBeNull()
  })
})
