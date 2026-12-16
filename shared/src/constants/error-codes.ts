export enum BusinessErrorCodes {
  IS_CFA = "IS_CFA",
  ALREADY_EXISTS = "ALREADY_EXISTS",
  EMAIL_ALREADY_EXISTS = "EMAIL_ALREADY_EXISTS",
  SIRET_ALREADY_EXISTS = "SIRET_ALREADY_EXISTS",
  CLOSED = "CLOSED",
  NON_DIFFUSIBLE = "NON_DIFFUSIBLE",
  UNKNOWN = "UNKNOWN",
  UNSUPPORTED = "UNSUPPORTED",
  NOT_QUALIOPI = "NOT_QUALIOPI",
  TOO_MANY_APPLICATIONS_PER_DAY = "Maximum application per day reached",
  TOO_MANY_APPLICATIONS_PER_OFFER = "Maximum application per offer reached",
  TOO_MANY_APPLICATIONS_PER_SIRET = "Maximum application per recruiter reached",
  FILE_TYPE_NOT_SUPPORTED = "File type is not supported",
  BURNER = "Disposable email are not allowed",
  NOTFOUND = "Job or recruiter not found",
  EXPIRED = "Job offer has expired",
  INTERNAL_EMAIL = "Internal error: no contact email found for the corresponding ressource",
  UNKNOWN_RECRUITER_QUESTION = "Answers must match the questions of the job offer",
  DUPLICATE_RECRUITER_ANSWER = "Each question of the job offer can only be answered once",
  ROMEO_NOT_FOUND = "Une erreur est survenue lors de la récupération du code ROME à partir du titre de l'offre",
  GEOLOCATION_NOT_FOUND = "Une erreur est survenue lors de la récupération de la géolocalisation à partir de l'adresse de l'entreprise",
  TRAINING_NOT_FOUND = "Formation introuvable",
  ROLE_DENIED = "ROLE_DENIED",
}

export enum EntrepriseErrorCodes {
  CONTACT_SAME_AS_CFA = "CONTACT_SAME_AS_CFA",
  NAME_SAME_AS_CFA = "NAME_SAME_AS_CFA",
  PHONE_SAME_AS_CFA = "PHONE_SAME_AS_CFA",
  EMAIL_SAME_AS_CFA = "EMAIL_SAME_AS_CFA",
}

export type CfaManagedContactField = "last_name" | "first_name" | "phone" | "email"

/** Code de refus d'un champ : CONTACT_SAME_AS_CFA ne qualifie que la réponse entière. */
export type CfaManagedContactFieldErrorCode = Exclude<EntrepriseErrorCodes, EntrepriseErrorCodes.CONTACT_SAME_AS_CFA>

/** `data` d'une 400 `CONTACT_SAME_AS_CFA` : le code de refus de chaque champ du contact d'une entreprise partenaire (#6171). */
export type IContactSameAsCfaErrorData = {
  error: EntrepriseErrorCodes.CONTACT_SAME_AS_CFA
  fields: Partial<Record<CfaManagedContactField, CfaManagedContactFieldErrorCode>>
}
