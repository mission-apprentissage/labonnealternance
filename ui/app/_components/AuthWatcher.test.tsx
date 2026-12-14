import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AuthWatcher } from "./AuthWatcher"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("AuthWatcher", () => {
  // Node expose BroadcastChannel : un canal ouvert au rendu serveur retiendrait la requête (#6201).
  it("n'ouvre aucun BroadcastChannel au rendu serveur", () => {
    const BroadcastChannelSpy = vi.fn()
    vi.stubGlobal("BroadcastChannel", BroadcastChannelSpy)

    const html = renderToStaticMarkup(<AuthWatcher user={null} />)

    expect(html).toBe("")
    expect(BroadcastChannelSpy).not.toHaveBeenCalled()
  })
})
