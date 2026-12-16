import { badRequest } from "@hapi/boom"
import { removeAccents } from "shared"
import type { IContactSameAsCfaErrorData } from "shared/constants/error-codes"
import { EntrepriseErrorCodes } from "shared/constants/error-codes"
import { toFrenchNationalPhone } from "shared/validators/phone-validator"
import { isEmailFromPrivateCompany, isEmailSameDomain } from "@/common/utils/mail-utils"

type IContact = { last_name?: string | null; first_name?: string | null; phone?: string | null; email?: string | null }

// « Jean-Pierre » et « jean pierre » désignent la même personne : casse, accents, espaces, tirets et apostrophes ignorés.
const normalizeName = (name: string) =>
  removeAccents(name)
    .toLowerCase()
    .replace(/[\s'’-]/g, "")
const normalizePhone = (phone: string) => toFrenchNationalPhone(phone) ?? phone.replace(/\D/g, "")
const normalizeEmail = (email: string) => email.trim().toLowerCase()

const isSame = (a: string | null | undefined, b: string | null | undefined, normalize: (value: string) => string) => {
  if (!a || !b) return false
  const normalized = normalize(a)
  return normalized !== "" && normalized === normalize(b)
}

const isSameName = (cfa: IContact, contact: IContact) =>
  (isSame(cfa.last_name, contact.last_name, normalizeName) && isSame(cfa.first_name, contact.first_name, normalizeName)) ||
  (isSame(cfa.last_name, contact.first_name, normalizeName) && isSame(cfa.first_name, contact.last_name, normalizeName))

/**
 * Champs du contact d'une entreprise partenaire repris du compte CFA qui la gère (#6171). Nom et prénom ne
 * sont refusés qu'ensemble, y compris intervertis : un seul des deux en commun reste un homonyme possible. L'e-mail est aussi refusé
 * sur le même domaine que celui du CFA, sauf webmail grand public.
 */
export const findContactFieldsSameAsCfa = (cfa: IContact, contact: IContact): IContactSameAsCfaErrorData["fields"] => {
  const fields: IContactSameAsCfaErrorData["fields"] = {}
  if (isSameName(cfa, contact)) {
    fields.last_name = EntrepriseErrorCodes.NAME_SAME_AS_CFA
    fields.first_name = EntrepriseErrorCodes.NAME_SAME_AS_CFA
  }
  if (isSame(cfa.phone, contact.phone, normalizePhone)) {
    fields.phone = EntrepriseErrorCodes.PHONE_SAME_AS_CFA
  }
  if (
    cfa.email &&
    contact.email &&
    (isSame(cfa.email, contact.email, normalizeEmail) || (isEmailFromPrivateCompany(contact.email) && isEmailSameDomain(normalizeEmail(cfa.email), normalizeEmail(contact.email))))
  ) {
    fields.email = EntrepriseErrorCodes.EMAIL_SAME_AS_CFA
  }
  return fields
}

export const validateCfaManagedContact = (cfa: IContact, contact: IContact) => {
  const fields = findContactFieldsSameAsCfa(cfa, contact)
  if (Object.keys(fields).length > 0) {
    const data: IContactSameAsCfaErrorData = { error: EntrepriseErrorCodes.CONTACT_SAME_AS_CFA, fields }
    throw badRequest("Les coordonnées saisies sont celles du compte CFA. Indiquez celles d’une personne de l’entreprise partenaire.", data)
  }
}
