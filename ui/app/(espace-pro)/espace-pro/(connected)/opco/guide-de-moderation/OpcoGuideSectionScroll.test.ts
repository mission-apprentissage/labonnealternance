import { describe, expect, it, vi } from "vitest"
import { createOpcoGuideSectionScroller, scrollToOpcoGuideSection } from "./OpcoGuideSectionScroll"

const documentWith = (...ids: string[]) => {
  const sections = new Map(ids.map((id) => [id, { scrollIntoView: vi.fn() }]))
  return { doc: { getElementById: (id: string) => (sections.get(id) ?? null) as unknown as HTMLElement | null }, sections }
}

describe("scrollToOpcoGuideSection", () => {
  it("fait défiler vers la section du guide visée par l'ancre", () => {
    const { doc, sections } = documentWith("guide-comptes", "guide-analyse")

    expect(scrollToOpcoGuideSection("#guide-analyse", doc)).toBe(true)
    expect(sections.get("guide-analyse")?.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(sections.get("guide-comptes")?.scrollIntoView).not.toHaveBeenCalled()
  })

  it.each(["", "#", "#GUIDE-COMPTES", "guide-comptes", "#autre-ancre"])("ignore une ancre qui n'est pas une section du guide : %j", (hash) => {
    const { doc, sections } = documentWith("guide-comptes", "autre-ancre")

    expect(scrollToOpcoGuideSection(hash, doc)).toBe(false)
    for (const section of sections.values()) expect(section.scrollIntoView).not.toHaveBeenCalled()
  })

  it("ne fait rien quand la section n'est pas dans la page", () => {
    const { doc } = documentWith()

    expect(scrollToOpcoGuideSection("#guide-comptes", doc)).toBe(false)
  })
})

describe("createOpcoGuideSectionScroller", () => {
  it("défile une fois par entrée d'historique : un réaffichage de la même entrée garde la position", () => {
    const { doc, sections } = documentWith("guide-comptes")
    const scroll = createOpcoGuideSectionScroller()

    expect(scroll("entree-1", "#guide-comptes", doc)).toBe(true)
    expect(scroll("entree-1", "#guide-comptes", doc)).toBe(false)
    expect(sections.get("guide-comptes")?.scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it("défile à nouveau pour une nouvelle entrée, même vers la même ancre", () => {
    const { doc, sections } = documentWith("guide-comptes")
    const scroll = createOpcoGuideSectionScroller()

    scroll("entree-1", "#guide-comptes", doc)
    expect(scroll("entree-2", "#guide-comptes", doc)).toBe(true)
    expect(sections.get("guide-comptes")?.scrollIntoView).toHaveBeenCalledTimes(2)
  })

  it("ne redéfile pas au retour sur une entrée antérieure déjà traitée", () => {
    const { doc, sections } = documentWith("guide-comptes")
    const scroll = createOpcoGuideSectionScroller()

    scroll("entree-1", "#guide-comptes", doc)
    scroll("entree-2", "#guide-comptes", doc)
    expect(scroll("entree-1", "#guide-comptes", doc)).toBe(false)
    expect(sections.get("guide-comptes")?.scrollIntoView).toHaveBeenCalledTimes(2)
  })
})
