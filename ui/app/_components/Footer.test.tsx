import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { PAGES } from "@/utils/routes.utils"
import { Footer } from "./Footer"

const BLOG_HOST = new URL(PAGES.static.blog.getPath()).host

const aboutLinksOf = (html: string) => {
  const column = html.match(/<h3 class="fr-footer__top-cat">À propos<\/h3><ul class="fr-footer__top-list">(.*?)<\/ul>/)?.[1] ?? ""
  return [...column.matchAll(/<a\b[^>]*>(.*?)<\/a>/g)].map(([, text]) => text)
}

describe("Footer", () => {
  it("ne renvoie pas vers le blog (#6108)", () => {
    const html = renderToStaticMarkup(<Footer zone="editorial" />)

    expect(html).toContain('class="fr-footer__top"')
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map(([, href]) => href)
    expect(hrefs.filter((href) => href.includes(BLOG_HOST))).toEqual([])
  })

  it("garde les autres liens de la colonne « À propos »", () => {
    const html = renderToStaticMarkup(<Footer zone="editorial" />)

    expect(aboutLinksOf(html)).toEqual(["À propos", "La lettre de l&#x27;alternance", "Métiers", "Contact"])
  })
})
