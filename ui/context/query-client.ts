import { isServer, QueryClient } from "@tanstack/react-query"

const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
      },
    },
  })

let browserQueryClient: QueryClient | undefined

/**
 * Un client par requête côté serveur : partagé, il garderait chaque query (gcTime infini hors navigateur) avec la
 * requête qui l'a créée, et mêlerait les données de plusieurs utilisateurs (#6201). Un seul client dans le navigateur.
 */
export function getQueryClient(): QueryClient {
  if (isServer) return makeQueryClient()
  browserQueryClient ??= makeQueryClient()
  return browserQueryClient
}
