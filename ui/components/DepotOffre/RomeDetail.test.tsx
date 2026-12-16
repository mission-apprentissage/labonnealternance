import { renderToStaticMarkup } from "react-dom/server"
import type { IReferentielRomeForJobJson } from "shared"
import { generateReferentielRome } from "shared/fixtures/rome.fixture"
import { describe, expect, it, vi } from "vitest"
import { RomeDetail } from "./RomeDetail"
import { RomeDetailReadOnly } from "./RomeDetailReadOnly"

const SECTION_TITLE = "Domaines et techniques de travail"

const referentielWithSavoirs = (savoirs: IReferentielRomeForJobJson["competences"]["savoirs"]) => {
  const referentiel = generateReferentielRome() as unknown as IReferentielRomeForJobJson
  return { ...referentiel, competences: { ...referentiel.competences, savoirs } }
}

const renderRomeDetail = (romeReferentiel: IReferentielRomeForJobJson) =>
  renderToStaticMarkup(
    <RomeDetail
      title="Agent administratif"
      romeReferentiel={romeReferentiel}
      onChange={vi.fn()}
      selectedCompetences={{ savoir_etre_professionnel: new Set(), savoir_faire: new Set(), savoirs: new Set() }}
    />
  )

const renderRomeDetailReadOnly = (romeReferentiel: IReferentielRomeForJobJson) =>
  renderToStaticMarkup(<RomeDetailReadOnly appellation="Agent administratif" romeReferentiel={romeReferentiel} competences={romeReferentiel.competences} />)

// une fiche dont les certifications étaient le seul savoir n'a plus de savoirs une fois filtrée (#6195)
describe.each([
  ["RomeDetail", renderRomeDetail],
  ["RomeDetailReadOnly", renderRomeDetailReadOnly],
])("%s, section domaines et techniques de travail", (_, render) => {
  it("n'est pas rendue sans savoirs", () => {
    expect(render(referentielWithSavoirs([]))).not.toContain(SECTION_TITLE)
  })

  it("est rendue avec ses savoirs", () => {
    const html = render(referentielWithSavoirs([{ libelle: "Normes et procédés", items: [{ libelle: "HACCP", code_ogr: "1", coeur_metier: null }] }]))
    expect(html).toContain(SECTION_TITLE)
    expect(html).toContain("HACCP")
  })
})
