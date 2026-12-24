/** Intitulé du référentiel : les passages entre accents graves (`<img>`, `role="img"`) sont du code. */
export function TexteRgaa({ texte }: { texte: string }) {
  return texte.split("`").map((morceau, index) => (index % 2 === 1 ? <code key={index}>{morceau}</code> : morceau))
}
