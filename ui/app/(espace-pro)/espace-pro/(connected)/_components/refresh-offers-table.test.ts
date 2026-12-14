import { QueryClient } from "@tanstack/react-query"
import { describe, expect, it } from "vitest"
import { refreshOffersTable } from "./refresh-offers-table"

describe("refreshOffersTable", () => {
  it("recharge les offres des tableaux de bord comme des fiches utilisateur admin et OPCO", async () => {
    const client = new QueryClient()
    const keys = [["offre-liste"], ["offre-liste", "establishment"], ["recruiter", "establishment"], ["user", "userId"]]
    for (const queryKey of keys) client.setQueryData(queryKey, {})

    await refreshOffersTable(client)

    expect(keys.map((queryKey) => client.getQueryState(queryKey)?.isInvalidated)).toEqual([true, true, true, false])
  })
})
