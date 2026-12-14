export const AUTH_CHANNEL_NAME = "auth"

/**
 * Publie l'utilisateur affiché aux autres onglets et appelle `onOtherUser` quand l'un d'eux en affiche un autre.
 * Renvoie la fermeture du canal : un canal ouvert est tenu par Node et retient le contexte de sa création (#6201).
 */
export function watchAuthAcrossTabs(currentId: string | null, onOtherUser: () => void): (() => void) | undefined {
  if (typeof BroadcastChannel === "undefined") return undefined

  const channel = new BroadcastChannel(AUTH_CHANNEL_NAME)
  channel.onmessage = (event: MessageEvent) => {
    if (event.data !== currentId) onOtherUser()
  }
  channel.postMessage(currentId)

  return () => channel.close()
}
