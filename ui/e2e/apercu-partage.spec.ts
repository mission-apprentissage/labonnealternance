import { type APIRequestContext, expect, test } from "@playwright/test"

// Les robots d'aperçu (LinkedIn, Facebook…) n'exécutent pas de JS et ne lisent que le <head> du HTML brut (#6132).
const LINKEDIN_BOT_UA = "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)"

const ogContent = (head: string, property: string) => [...head.matchAll(new RegExp(`<meta property="${property}" content="([^"]*)"`, "g"))].map((match) => match[1])

const fetchHead = async (request: APIRequestContext, url: string) => {
  const response = await request.get(url, { headers: { "user-agent": LINKEDIN_BOT_UA } })
  expect(response.status()).toBe(200)
  const html = await response.text()
  return html.slice(0, html.indexOf("</head>"))
}

test.describe("Aperçu de partage (Open Graph)", () => {
  test("le simulateur de salaire expose son titre, sa description et son image", async ({ request }) => {
    const head = await fetchHead(request, "/salaire-alternant")

    expect(ogContent(head, "og:title")).toEqual(["Simulateur salaire alternance 2026 | Calcul gratuit brut et net"])
    expect(ogContent(head, "og:description")[0]).toMatch(/^Calculez votre salaire net en alternance/)
    expect(ogContent(head, "og:type")).toEqual(["website"])

    const [image] = ogContent(head, "og:image")
    expect(image).toContain("/salaire-alternant/opengraph-image")
    const imageResponse = await request.get(image)
    expect(imageResponse.status()).toBe(200)
    expect(imageResponse.headers()["content-type"]).toBe("image/png")
  })

  test("une page sans image dédiée reprend son titre et l'image par défaut", async ({ request }) => {
    const head = await fetchHead(request, "/mentions-legales")

    expect(ogContent(head, "og:title")).toEqual(["Mentions légales - La bonne alternance"])
    expect(ogContent(head, "og:image")[0]).toMatch(/\/opengraph-image\.png/)
  })
})
