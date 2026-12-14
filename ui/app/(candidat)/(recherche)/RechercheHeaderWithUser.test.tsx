import { renderToStaticMarkup } from "react-dom/server"
import type { IUserRecruteurPublic } from "shared"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { RechercheHeaderWithUser } from "./RechercheHeaderWithUser"

const session = vi.hoisted(() => ({ current: {} as { user?: Partial<IUserRecruteurPublic> | null } }))

vi.mock("@/utils/get-session", () => ({ getSession: async () => session.current }))
vi.mock("@/app/_components/AuthWatcher", () => ({ AuthWatcher: () => null }))
vi.mock("next/navigation", () => ({ usePathname: () => "/recherche", useRouter: () => ({ refresh: vi.fn() }) }))

const render = async () => renderToStaticMarkup(await RechercheHeaderWithUser())

beforeEach(() => {
  session.current = {}
})

describe("RechercheHeaderWithUser", () => {
  it("affiche l'utilisateur connecté à la place du bouton Connexion", async () => {
    session.current = { user: { _id: "u1", first_name: "Camille", last_name: "Martin", type: "ENTREPRISE" } }

    const html = await render()

    expect(html).toContain("Camille MARTIN")
    expect(html).not.toContain("Connexion")
  })

  it("propose Connexion à un visiteur non connecté", async () => {
    const html = await render()

    expect(html).toContain("Connexion")
  })
})
