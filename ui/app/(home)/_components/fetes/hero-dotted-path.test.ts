import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { HERO_DECORATION_TOP_PX, HERO_DOTTED_PATH } from "./hero-dotted-path"

const svg = readFileSync(fileURLToPath(new URL("../home_form_decoration.svg", import.meta.url)), "utf8")
const homePage = readFileSync(fileURLToPath(new URL("../../page.tsx", import.meta.url)), "utf8")

describe("HERO_DOTTED_PATH", () => {
  it("reprend le seul tracé pointillé de la décoration du hero", () => {
    const dashed = [...svg.matchAll(/<path\b[^>]*>/g)].map(([tag]) => tag).filter((tag) => tag.includes("stroke-dasharray"))
    expect(dashed).toHaveLength(1)
    expect(dashed[0].match(/\sd="([^"]+)"/)?.[1]).toBe(HERO_DOTTED_PATH.d)
  })

  it("reprend la largeur du SVG, base de la mise à l'échelle", () => {
    const viewBox = svg.match(/viewBox="0 0 ([\d.]+) [\d.]+"/)?.[1]
    const width = viewBox ?? svg.match(/<svg\b[^>]*\swidth="([\d.]+)"/)?.[1]
    expect(Number(width)).toBe(HERO_DOTTED_PATH.viewBoxWidth)
  })

  it("reprend le décalage de la décoration dans HomePage", () => {
    const decorationEnd = homePage.indexOf("<HomeCircleImageDecoration")
    expect(decorationEnd).toBeGreaterThan(-1)
    const decoration = homePage.slice(0, decorationEnd)
    const tops = [...decoration.matchAll(/top: "(\d+)px"/g)].map(([, value]) => Number(value))
    expect(tops.at(-1)).toBe(HERO_DECORATION_TOP_PX)
  })
})
