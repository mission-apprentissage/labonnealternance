import { describe, expect, it } from "vitest"

import { getQueryClient } from "./query-client"

describe("getQueryClient", () => {
  // Partagé entre requêtes, le client du serveur retiendrait chacune d'elles (#6201).
  it("crée un client par appel côté serveur", () => {
    expect(getQueryClient()).not.toBe(getQueryClient())
  })

  it("garde refetchOnWindowFocus désactivé", () => {
    expect(getQueryClient().getDefaultOptions().queries?.refetchOnWindowFocus).toBe(false)
  })
})
