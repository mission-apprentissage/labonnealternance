/**
 * Catégorie de savoirs ROME masquée au dépôt et à l'affichage des offres : elle liste des diplômes et
 * habilitations sans lien avec le niveau de diplôme visé par l'offre (#6195).
 */
export const ROME_SAVOIRS_CERTIFICATIONS_LIBELLE = "Certifications et habilitations"

export const withoutRomeCertificationsSavoirs = <T extends { libelle: string }>(savoirs: T[]): T[] =>
  savoirs.filter(({ libelle }) => libelle !== ROME_SAVOIRS_CERTIFICATIONS_LIBELLE)

export const withoutRomeCertifications = <T extends { savoirs?: { libelle: string }[] | null }>(competences: T): T =>
  competences.savoirs ? { ...competences, savoirs: withoutRomeCertificationsSavoirs(competences.savoirs) } : competences

/** Pour offer_to_be_acquired_knowledge, dont chaque valeur vaut `catégorie\titem` (cf. getSkillsFromRome). */
export const isRomeCertificationKnowledge = (knowledge: string): boolean => knowledge.startsWith(`${ROME_SAVOIRS_CERTIFICATIONS_LIBELLE}\t`)
