import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderToStaticMarkup } from "react-dom/server"
import { LBA_ITEM_TYPE } from "shared/constants/lbaitem"
import { describe, expect, it, vi } from "vitest"
import { ApplyLaterSent, ApplyLaterStep } from "./ApplyLaterStep"

const item = { id: "A", ideaType: LBA_ITEM_TYPE.OFFRES_EMPLOI_LBA } as Parameters<typeof ApplyLaterStep>[0]["item"]

const renderStep = ({ isSpontaneous = false, fromWidget = false } = {}) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ApplyLaterStep titleId="titre" item={item} isSpontaneous={isSpontaneous} fromWidget={fromWidget} initialEmail="nom@domaine.fr" onSent={vi.fn()} onQuit={vi.fn()} />
    </QueryClientProvider>
  )

const renderSent = ({ isSpontaneous = false, fromWidget = false } = {}) =>
  renderToStaticMarkup(<ApplyLaterSent titleId="titre" email="nom@domaine.fr" isSpontaneous={isSpontaneous} fromWidget={fromWidget} onClose={vi.fn()} />)

describe("ApplyLaterStep", () => {
  it("pré-remplit un champ e-mail obligatoire", () => {
    const html = renderStep()

    expect.soft(html).toContain("E-mail (obligatoire)")
    const input = html.match(/<input[^>]*>/)?.[0] ?? ""
    for (const attribute of ['type="email"', 'required=""', 'autoComplete="email"', 'value="nom@domaine.fr"']) {
      expect.soft(input).toContain(attribute)
    }
    expect.soft(input).not.toContain("aria-invalid")
  })

  it("propose de quitter la modale sur le site", () => {
    const html = renderStep()

    expect.soft(html).toContain("Non merci, quitter")
    expect.soft(html).toContain(">Fermer<")
    expect.soft(html).toContain("Recevez le lien de cette offre")
  })

  it("ramène au formulaire dans le widget, sans bouton Fermer", () => {
    const html = renderStep({ fromWidget: true })

    expect.soft(html).toContain("Non merci, revenir au formulaire")
    expect.soft(html).not.toContain(">Fermer<")
  })

  it("parle de l'entreprise pour une candidature spontanée", () => {
    expect(renderStep({ isSpontaneous: true })).toContain("Recevez le lien de cette entreprise")
  })
})

describe("ApplyLaterSent", () => {
  it.each([
    [{}, "Le lien de l’offre a été envoyé à nom@domaine.fr.", "Retour à l&#x27;offre"],
    [{ isSpontaneous: true }, "Le lien de l’entreprise a été envoyé à nom@domaine.fr.", "Retour à l&#x27;entreprise"],
    [{ fromWidget: true }, "Le lien de l’offre a été envoyé à nom@domaine.fr.", "Retour au formulaire"],
  ])("confirme l'envoi (%o)", (props, confirmation, backLabel) => {
    const html = renderSent(props)

    expect.soft(html).toContain(confirmation)
    expect.soft(html).toContain(backLabel)
  })
})
