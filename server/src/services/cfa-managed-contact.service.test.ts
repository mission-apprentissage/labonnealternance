import { EntrepriseErrorCodes } from "shared/constants/error-codes"
import { describe, expect, it } from "vitest"
import { findContactFieldsSameAsCfa, validateCfaManagedContact } from "./cfa-managed-contact.service"

const cfa = { last_name: "Dupont", first_name: "Jean-Éric", phone: "0145678912", email: "jean.dupont@cfa-lambda.fr" }
const contactEntreprise = { last_name: "Martin", first_name: "Marie", phone: "0611223344", email: "marie.martin@entreprise.fr" }

describe("findContactFieldsSameAsCfa", () => {
  it("accepte un contact distinct du compte CFA", () => {
    expect(findContactFieldsSameAsCfa(cfa, contactEntreprise)).toEqual({})
  })

  it("refuse nom et prénom ensemble, sans tenir compte de la casse, des accents, des espaces ni des tirets", () => {
    expect(findContactFieldsSameAsCfa(cfa, { ...contactEntreprise, last_name: " DUPONT ", first_name: "jean eric" })).toEqual({
      last_name: EntrepriseErrorCodes.NAME_SAME_AS_CFA,
      first_name: EntrepriseErrorCodes.NAME_SAME_AS_CFA,
    })
  })

  it.each([
    ["à l'identique", { last_name: "Jean-Éric", first_name: "Dupont" }],
    ["avec casse et accents différents", { last_name: "JEAN ERIC", first_name: "dupont" }],
  ])("refuse nom et prénom du compte CFA intervertis %s", (_, override) => {
    expect(findContactFieldsSameAsCfa(cfa, { ...contactEntreprise, ...override })).toEqual({
      last_name: EntrepriseErrorCodes.NAME_SAME_AS_CFA,
      first_name: EntrepriseErrorCodes.NAME_SAME_AS_CFA,
    })
  })

  it.each([
    ["le nom", { last_name: "Dupont" }],
    ["le prénom", { first_name: "Jean-Éric" }],
    ["le nom, saisi comme prénom", { first_name: "Dupont" }],
  ])("accepte un contact qui n'a que %s en commun avec le compte CFA", (_, override) => {
    expect(findContactFieldsSameAsCfa(cfa, { ...contactEntreprise, ...override })).toEqual({})
  })

  it.each(["0145678912", "01 45 67 89 12", "01.45.67.89.12", "+33 1 45 67 89 12", "+33145678912"])("refuse le téléphone du compte CFA écrit %s", (phone) => {
    expect(findContactFieldsSameAsCfa(cfa, { ...contactEntreprise, phone })).toEqual({ phone: EntrepriseErrorCodes.PHONE_SAME_AS_CFA })
  })

  it("compare le téléphone quel que soit le format enregistré sur le compte CFA", () => {
    expect(findContactFieldsSameAsCfa({ ...cfa, phone: "+33 1 45 67 89 12" }, { ...contactEntreprise, phone: "0145678912" })).toEqual({
      phone: EntrepriseErrorCodes.PHONE_SAME_AS_CFA,
    })
  })

  it("refuse l'e-mail du compte CFA, sans tenir compte de la casse ni des espaces", () => {
    expect(findContactFieldsSameAsCfa(cfa, { ...contactEntreprise, email: " Jean.Dupont@CFA-lambda.fr" })).toEqual({ email: EntrepriseErrorCodes.EMAIL_SAME_AS_CFA })
  })

  it("refuse un e-mail du même domaine privé que le compte CFA", () => {
    expect(findContactFieldsSameAsCfa(cfa, { ...contactEntreprise, email: "secretariat@cfa-lambda.fr" })).toEqual({ email: EntrepriseErrorCodes.EMAIL_SAME_AS_CFA })
  })

  it("accepte un e-mail d'un webmail grand public partagé avec le compte CFA", () => {
    expect(findContactFieldsSameAsCfa({ ...cfa, email: "jean.dupont@gmail.com" }, { ...contactEntreprise, email: "marie.martin@gmail.com" })).toEqual({})
  })

  it("signale tous les champs repris du compte CFA à la fois", () => {
    expect(findContactFieldsSameAsCfa(cfa, cfa)).toEqual({
      last_name: EntrepriseErrorCodes.NAME_SAME_AS_CFA,
      first_name: EntrepriseErrorCodes.NAME_SAME_AS_CFA,
      phone: EntrepriseErrorCodes.PHONE_SAME_AS_CFA,
      email: EntrepriseErrorCodes.EMAIL_SAME_AS_CFA,
    })
  })

  it("ignore les champs absents du compte CFA", () => {
    expect(findContactFieldsSameAsCfa({ email: cfa.email }, { ...contactEntreprise, last_name: "", first_name: "", phone: "" })).toEqual({})
  })
})

describe("validateCfaManagedContact", () => {
  it("lève une 400 CONTACT_SAME_AS_CFA qui détaille chaque champ refusé", () => {
    expect(() => validateCfaManagedContact(cfa, { ...contactEntreprise, phone: cfa.phone })).toThrow(
      expect.objectContaining({
        output: expect.objectContaining({ statusCode: 400 }),
        data: { error: EntrepriseErrorCodes.CONTACT_SAME_AS_CFA, fields: { phone: EntrepriseErrorCodes.PHONE_SAME_AS_CFA } },
      })
    )
  })

  it("ne lève rien pour un contact distinct du compte CFA", () => {
    expect(() => validateCfaManagedContact(cfa, contactEntreprise)).not.toThrow()
  })
})
