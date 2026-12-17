import { renderToStaticMarkup } from "react-dom/server"
import { CLOSURE_MOTIF_PRESELECTION } from "shared"
import { describe, expect, it, vi } from "vitest"
import ClotureRecrutementForm, { getLinkPreselectedMotif, getPreselectedMotif } from "./ClotureRecrutementForm"

// renderToStaticMarkup échappe l'apostrophe.
const INFO_MESSAGE = "Réponse reprise de l&#x27;email. Vous pouvez la modifier."

const render = (initialMotif?: string) =>
  renderToStaticMarkup(<ClotureRecrutementForm offreId="6ad734de852d3675eb942548" initialMotif={initialMotif} onSuccess={vi.fn()} onCancel={vi.fn()} submit={vi.fn()} />)

describe("ClotureRecrutementForm", () => {
  it.each([
    [CLOSURE_MOTIF_PRESELECTION.POURVUE_AVEC_LBA, "J'ai pourvu l'offre avec La bonne alternance"],
    [CLOSURE_MOTIF_PRESELECTION.POURVUE_AUTRE_MOYEN, "J'ai pourvu l'offre sans l'aide de La bonne alternance"],
    [CLOSURE_MOTIF_PRESELECTION.ASSEZ_DE_CANDIDATURES, "J'ai reçu assez de candidatures"],
    ["inconnu", undefined],
    [null, undefined],
  ])("traduit le paramètre motif %s d'un lien d'email", (preselection, expected) => {
    expect(getPreselectedMotif(preselection)).toBe(expected)
  })

  it.each([
    ["l'offre du lien de clôture", "action=cloturer&jobId=A&motif=pourvue-avec-lba", "A", "J'ai pourvu l'offre avec La bonne alternance"],
    ["une autre offre que celle du lien", "action=cloturer&jobId=A&motif=pourvue-avec-lba", "B", undefined],
    ["aucune offre courante", "action=cloturer&jobId=A&motif=pourvue-avec-lba", null, undefined],
    ["un lien de prolongation", "action=prolonger&jobId=A&motif=pourvue-avec-lba", "A", undefined],
  ])("ne reprend le motif du lien que pour %s", (_label, query, offerId, expected) => {
    expect(getLinkPreselectedMotif(new URLSearchParams(query), offerId)).toBe(expected)
  })

  it("présélectionne le motif repris de l'email et le signale", () => {
    const html = render(getPreselectedMotif(CLOSURE_MOTIF_PRESELECTION.POURVUE_AVEC_LBA))

    expect.soft(html).toMatch(/<option value="J&#x27;ai pourvu l&#x27;offre avec La bonne alternance" selected="">/)
    expect.soft(html).toContain(INFO_MESSAGE)
  })

  it("n'affiche pas de message sans motif présélectionné", () => {
    const html = render()

    expect.soft(html).toMatch(/<option disabled="" hidden="" value="" selected="">/)
    expect.soft(html).not.toContain(INFO_MESSAGE)
  })
})
