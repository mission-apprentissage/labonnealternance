import CFA_ENTREPRISE_WHITELIST from "../constants/cfa-entreprise.js"

const CFA_ENTREPRISE_WHITELIST_SET = new Set(CFA_ENTREPRISE_WHITELIST)

export const isCfaEntreprise = (siret: string | undefined | null, siretGestionnaire?: string | undefined | null): boolean => {
  return (siret != null && CFA_ENTREPRISE_WHITELIST_SET.has(siret)) || (siretGestionnaire != null && CFA_ENTREPRISE_WHITELIST_SET.has(siretGestionnaire))
}
