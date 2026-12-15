import { expect, test } from "@playwright/test"

// En iframe (widget), le header de /recherche ne doit jamais s'afficher : useIsWidget ne le retire qu'après
// l'hydratation, la classe lba-hidden-in-widget le cache avant (cf. WIDGET_FRAME_SCRIPT).
test.describe("recherche — mode widget", () => {
  test("le header est caché dès le parsing puis retiré après l'hydratation", async ({ page, baseURL }) => {
    await page.addInitScript(() => {
      if (window.self === window.top) return
      document.addEventListener("DOMContentLoaded", () => {
        const header = document.querySelector("header")
        ;(window as unknown as { __atParse: unknown }).__atParse = {
          widgetAttr: document.documentElement.hasAttribute("data-lba-widget"),
          headerWrapped: Boolean(header?.closest(".lba-hidden-in-widget")),
        }
      })
    })
    await page.setContent(`<iframe src="${baseURL}/recherche?mode=emplois" style="width:1280px;height:800px;border:0"></iframe>`)
    const frame = await (await page.waitForSelector("iframe")).contentFrame()
    if (!frame) throw new Error("iframe sans document")
    await frame.waitForLoadState("load")

    expect(await frame.evaluate(() => (window as unknown as { __atParse: unknown }).__atParse)).toEqual({ widgetAttr: true, headerWrapped: true })
    const hiddenByCss = await frame.evaluate(() => {
      const probe = document.body.appendChild(document.createElement("div"))
      probe.className = "lba-hidden-in-widget"
      const display = getComputedStyle(probe).display
      probe.remove()
      return display
    })
    expect(hiddenByCss).toBe("none")
    await expect(frame.locator("header")).toHaveCount(0)
  })

  test("hors iframe, le header est affiché", async ({ page }) => {
    await page.goto("/recherche?mode=emplois")
    expect(await page.evaluate(() => document.documentElement.hasAttribute("data-lba-widget"))).toBe(false)
    await expect(page.locator("header").first()).toBeVisible()
  })
})
