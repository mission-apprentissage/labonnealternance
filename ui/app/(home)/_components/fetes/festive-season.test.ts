import { describe, expect, it } from "vitest"
import { getFestiveSeason, resolveFestiveSeason } from "./festive-season"

const at = (year: number, month: number, day: number, hours = 12) => new Date(year, month - 1, day, hours)

describe("getFestiveSeason", () => {
  it.each([
    [at(2026, 11, 30, 23), null],
    [at(2026, 12, 1, 0), "noel"],
    [at(2026, 12, 26, 23), "noel"],
    [at(2026, 12, 27, 0), "nouvel-an"],
    [at(2026, 12, 31, 23), "nouvel-an"],
    [at(2027, 1, 1, 0), "nouvel-an"],
    [at(2027, 1, 6, 23), "nouvel-an"],
    [at(2027, 1, 7, 0), null],
    [at(2027, 6, 15), null],
  ])("%s → %s", (date, expected) => {
    expect(getFestiveSeason(date)).toBe(expected)
  })

  it("ignore le jour du mois hors décembre et janvier", () => {
    expect(getFestiveSeason(at(2027, 2, 3))).toBeNull()
    expect(getFestiveSeason(at(2026, 11, 26))).toBeNull()
  })
})

describe("resolveFestiveSeason", () => {
  it("l'aperçu force une saison hors période", () => {
    expect(resolveFestiveSeason(at(2027, 6, 15), "noel")).toBe("noel")
    expect(resolveFestiveSeason(at(2027, 6, 15), "nouvel-an")).toBe("nouvel-an")
  })

  it("off coupe l'animation en période", () => {
    expect(resolveFestiveSeason(at(2026, 12, 10), "off")).toBeNull()
  })

  it("une valeur inconnue retombe sur la date", () => {
    expect(resolveFestiveSeason(at(2026, 12, 10), "NOEL")).toBe("noel")
    expect(resolveFestiveSeason(at(2027, 6, 15), "")).toBeNull()
    expect(resolveFestiveSeason(at(2027, 6, 15), null)).toBeNull()
  })
})
