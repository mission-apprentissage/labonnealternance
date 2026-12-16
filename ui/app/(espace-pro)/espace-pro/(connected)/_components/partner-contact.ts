import type { CfaManagedContactField, CfaManagedContactFieldErrorCode, IContactSameAsCfaErrorData } from "shared/constants/error-codes"
import { EntrepriseErrorCodes } from "shared/constants/error-codes"
import * as Yup from "yup"
import { emailValidation, frenchPhoneValidation, personNameValidation } from "@/common/validation/field-validations"
import { ApiError } from "@/utils/api.utils"

// Messages du contact d'une entreprise partenaire saisi par un CFA, création comme modification (#5438, #6171)
const PHONE_ERROR = "Indiquez un numéro à 10 chiffres, par exemple 0212345678."
const EMAIL_ERROR = "Indiquez une adresse e-mail valide, par exemple marie.dupond@entreprise.fr."

export const partnerContactValidationSchema = {
  last_name: personNameValidation("Indiquez un nom valide pour votre contact dans l’entreprise.").required("Indiquez le nom de votre contact dans l’entreprise."),
  first_name: personNameValidation("Indiquez un prénom valide pour votre contact dans l’entreprise.").required("Indiquez le prénom de votre contact dans l’entreprise."),
  phone: frenchPhoneValidation(PHONE_ERROR).required(PHONE_ERROR),
  email: emailValidation(EMAIL_ERROR).required(EMAIL_ERROR),
}

const SAME_AS_CFA_MESSAGES: Record<CfaManagedContactFieldErrorCode, string> = {
  [EntrepriseErrorCodes.NAME_SAME_AS_CFA]: "Ce nom et ce prénom sont ceux de votre compte CFA. Indiquez une personne de l’entreprise.",
  [EntrepriseErrorCodes.PHONE_SAME_AS_CFA]: "Ce numéro est celui de votre compte CFA. Indiquez celui de l’entreprise.",
  [EntrepriseErrorCodes.EMAIL_SAME_AS_CFA]: "Cet e-mail est celui de votre compte CFA. Indiquez celui de l’entreprise.",
}

/**
 * Refus `CONTACT_SAME_AS_CFA` de l'API, champ par champ, pour useServerFieldErrors().setServerFieldErrors ; null pour toute autre erreur.
 * Nom et prénom étant refusés ensemble, leur erreur dépend des deux valeurs.
 */
export const getContactSameAsCfaFieldErrors = (err: unknown, values: Record<CfaManagedContactField, unknown>) => {
  if (!(err instanceof ApiError) || err.context.errorData?.error !== EntrepriseErrorCodes.CONTACT_SAME_AS_CFA) return null
  const { fields }: IContactSameAsCfaErrorData = err.context.errorData
  return Object.entries(fields).flatMap(([field, code]) => {
    const message = code && SAME_AS_CFA_MESSAGES[code]
    if (!message) return []
    const dependsOn: CfaManagedContactField[] = code === EntrepriseErrorCodes.NAME_SAME_AS_CFA ? ["last_name", "first_name"] : [field as CfaManagedContactField]
    return [{ name: field, message, rejectedValues: Object.fromEntries(dependsOn.map((name) => [name, values[name]])) }]
  })
}
