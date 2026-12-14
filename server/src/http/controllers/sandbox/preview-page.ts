import type { FastifyReply } from "fastify"
import he from "he"

const STYLE = `
body { margin: 0; font-family: Marianne, Arial, sans-serif; color: #161616; line-height: 1.5; }
.sandbox { background: #000091; color: #fff; padding: .5rem 1rem; font-weight: bold; }
main { max-width: 48rem; margin: 0 auto; padding: 1rem; }
dt { font-weight: bold; margin-top: .75rem; }
dd { margin: 0; }
.description { white-space: pre-line; }
`

export const escapeHtml = (value: string) => he.escape(value)

export function renderPreviewPage(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)} – La bonne alternance (sandbox)</title>
<style>${STYLE}</style>
</head>
<body>
<div class="sandbox" role="note">Environnement sandbox — données de test</div>
<main>
${body}
</main>
</body>
</html>`
}

export function renderPreviewFields(fields: [label: string, value: string | null | undefined][]): string {
  const items = fields.filter((field): field is [string, string] => Boolean(field[1])).map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
  return items.length ? `<dl>${items.join("")}</dl>` : ""
}

export function sendPreviewHtml(reply: FastifyReply, statusCode: number, html: string) {
  return reply
    .status(statusCode)
    .header("Content-Type", "text/html; charset=utf-8")
    .header("X-Robots-Tag", "noindex, nofollow")
    .header("Cache-Control", "no-store")
    .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
    .send(html)
}

// Premier de ses doublons (comme parseSearchPageParams) ; valeur vide ou d'espaces = absent.
export const getQueryParam = (url: string, key: string): string | undefined => new URL(url, "http://sandbox").searchParams.get(key)?.trim() || undefined
