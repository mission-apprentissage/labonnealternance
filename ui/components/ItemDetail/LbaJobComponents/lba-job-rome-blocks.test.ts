import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { ILbaItemPartnerJobJson } from "shared"
import { ROME_SAVOIRS_CERTIFICATIONS_LIBELLE } from "shared/utils/rome-competences.utils"
import { describe, expect, it } from "vitest"
import LbaJobAcces from "./LbaJobAcces"
import LbaJobQualites from "./LbaJobQualites"
import LbaJobTechniques from "./LbaJobTechniques"

const jobWith = (job: Record<string, unknown>) => ({ job }) as unknown as ILbaItemPartnerJobJson

describe("blocs de la fiche métier sur une offre sans champs ROME", () => {
  it("n'affiche rien pour des qualités vides", () => {
    expect(renderToStaticMarkup(createElement(LbaJobQualites, { job: jobWith({ offer_desired_skills: [] }) }))).toBe("")
  })

  it("n'affiche rien pour des conditions d'accès vides", () => {
    expect(renderToStaticMarkup(createElement(LbaJobAcces, { job: jobWith({ offer_access_conditions: [] }) }))).toBe("")
  })

  it("affiche les qualités et les conditions d'accès renseignées", () => {
    expect(renderToStaticMarkup(createElement(LbaJobQualites, { job: jobWith({ offer_desired_skills: ["Faire preuve de rigueur"] }) }))).toContain("Faire preuve de rigueur")
    expect(renderToStaticMarkup(createElement(LbaJobAcces, { job: jobWith({ offer_access_conditions: ["Accessible avec un CAP"] }) }))).toContain("Accessible avec un CAP")
  })

  it("affiche chaque condition d'accès séparément", () => {
    const html = renderToStaticMarkup(createElement(LbaJobAcces, { job: jobWith({ offer_access_conditions: ["Accessible avec un CAP.", "Permis B requis."] }) }))
    expect(html).toMatch(/<ul[^>]*>.*<li[^>]*>Accessible avec un CAP\.<\/li>.*<li[^>]*>Permis B requis\.<\/li>.*<\/ul>/)
  })
})

describe("domaines et techniques de travail d'une offre qui porte les certifications de la fiche ROME (#6195)", () => {
  const renderTechniques = (knowledge: string[]) => renderToStaticMarkup(createElement(LbaJobTechniques, { job: jobWith({ offer_to_be_acquired_knowledge: knowledge }) }))

  it("masque les certifications et garde les autres catégories", () => {
    const html = renderTechniques([`${ROME_SAVOIRS_CERTIFICATIONS_LIBELLE}\tCAP Boulanger`, "Normes et procédés\tHACCP"])
    expect(html).not.toContain(ROME_SAVOIRS_CERTIFICATIONS_LIBELLE)
    expect(html).not.toContain("CAP Boulanger")
    expect(html).toContain("Normes et procédés")
    expect(html).toContain("HACCP")
  })

  it("n'affiche rien quand l'offre ne porte que des certifications", () => {
    expect(renderTechniques([`${ROME_SAVOIRS_CERTIFICATIONS_LIBELLE}\tCAP Boulanger`])).toBe("")
  })
})
