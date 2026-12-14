import { PublicHeader } from "@/app/_components/PublicHeader"
import { getSession } from "@/utils/get-session"

// Sans l'utilisateur, l'en-tête afficherait « Connexion » à un recruteur connecté, et AuthWatcher publierait
// une déconnexion aux autres onglets.
export async function RechercheHeaderWithUser() {
  const { user } = await getSession()
  return <PublicHeader zone="recherche" user={user} />
}
