export type FestiveSeason = "noel" | "nouvel-an"

/** `?fetes=noel|nouvel-an` force une animation hors période (recette), `?fetes=off` la coupe. */
export const FESTIVE_PREVIEW_PARAM = "fetes"

/** Noël du 1er au 26 décembre, Nouvel An du 27 décembre au 6 janvier inclus, en heure locale du navigateur. */
export function getFestiveSeason(now: Date): FestiveSeason | null {
  const month = now.getMonth()
  const day = now.getDate()
  if (month === 11) return day <= 26 ? "noel" : "nouvel-an"
  if (month === 0 && day <= 6) return "nouvel-an"
  return null
}

export function resolveFestiveSeason(now: Date, preview: string | null): FestiveSeason | null {
  if (preview === "noel" || preview === "nouvel-an") return preview
  if (preview === "off") return null
  return getFestiveSeason(now)
}
