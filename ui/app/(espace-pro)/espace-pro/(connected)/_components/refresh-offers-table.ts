import type { QueryClient } from "@tanstack/react-query"

/**
 * Recharge les offres affichées par le tableau des offres : `offre-liste` sur les tableaux de bord recruteur et CFA,
 * `recruiter` sur les fiches utilisateur admin et OPCO (cf. DetailEntreprise).
 */
export const refreshOffersTable = (client: QueryClient) =>
  Promise.all([client.invalidateQueries({ queryKey: ["offre-liste"] }), client.invalidateQueries({ queryKey: ["recruiter"] })])
