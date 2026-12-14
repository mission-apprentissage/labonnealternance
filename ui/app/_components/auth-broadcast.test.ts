import { afterEach, describe, expect, it, vi } from "vitest"

import { AUTH_CHANNEL_NAME, watchAuthAcrossTabs } from "./auth-broadcast"

// Le BroadcastChannel de Node relie les canaux de même nom du processus : `peer` joue l'autre onglet.
const opened: BroadcastChannel[] = []
const openPeer = () => {
  const peer = new BroadcastChannel(AUTH_CHANNEL_NAME)
  opened.push(peer)
  return peer
}
const nextMessage = (channel: BroadcastChannel) =>
  new Promise<unknown>((resolve) => channel.addEventListener("message", (event) => resolve((event as MessageEvent).data), { once: true }))
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

afterEach(() => {
  for (const channel of opened.splice(0)) channel.close()
})

describe("watchAuthAcrossTabs", () => {
  it("publie l'utilisateur affiché aux autres onglets", async () => {
    const peer = openPeer()
    const received = nextMessage(peer)
    const stop = watchAuthAcrossTabs("u1", vi.fn())

    expect(await received).toBe("u1")
    stop?.()
  })

  it("publie null quand aucun utilisateur n'est connecté", async () => {
    const peer = openPeer()
    const received = nextMessage(peer)
    const stop = watchAuthAcrossTabs(null, vi.fn())

    expect(await received).toBeNull()
    stop?.()
  })

  it("signale un autre onglet qui affiche un autre utilisateur", async () => {
    const peer = openPeer()
    const onOtherUser = vi.fn()
    const stop = watchAuthAcrossTabs("u1", onOtherUser)

    peer.postMessage(null)
    await settle()

    expect(onOtherUser).toHaveBeenCalledOnce()
    stop?.()
  })

  it("ignore un autre onglet qui affiche le même utilisateur", async () => {
    const peer = openPeer()
    const onOtherUser = vi.fn()
    const stop = watchAuthAcrossTabs("u1", onOtherUser)

    peer.postMessage("u1")
    await settle()

    expect(onOtherUser).not.toHaveBeenCalled()
    stop?.()
  })

  it("n'écoute plus rien une fois arrêté", async () => {
    const peer = openPeer()
    const onOtherUser = vi.fn()
    const stop = watchAuthAcrossTabs("u1", onOtherUser)
    stop?.()

    peer.postMessage("u2")
    await settle()

    expect(onOtherUser).not.toHaveBeenCalled()
  })

  it("ferme son canal à l'arrêt", () => {
    const close = vi.spyOn(BroadcastChannel.prototype, "close")
    const stop = watchAuthAcrossTabs("u1", vi.fn())

    stop?.()

    expect(close).toHaveBeenCalledOnce()
    close.mockRestore()
  })
})
