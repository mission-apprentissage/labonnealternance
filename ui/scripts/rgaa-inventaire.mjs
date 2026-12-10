#!/usr/bin/env node
// Inventaire RGAA des pages de ui/app, sortie JSON (lu par les skills /audit-rgaa et /review-rgaa).
//
//   node ui/scripts/rgaa-inventaire.mjs                        toutes les pages et les états (404, erreur, chargement)
//   node ui/scripts/rgaa-inventaire.mjs --fichier <chemin>...  pages qui rendent chacun de ces fichiers
//
// Une page compte dans le score sauf sous /espace-pro/administration, réservé AUTHTYPE.ADMIN
// (cf. isUnallowedPathForUser dans ui/proxy.ts) : elle est contrôlée mais « hors-score ».
// La remontée d'imports se fait par fichier : un barrel (`export *`, `shared/constants/index`) rattache toutes ses
// cibles à chacun de ses importeurs, le résultat est donc un majorant à confirmer sur le code.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
export const REPO_DIR = path.resolve(here, "..", "..")
const UI_DIR = path.join(REPO_DIR, "ui")
const APP_DIR = path.join(UI_DIR, "app")
const SHARED_SRC_DIR = path.join(REPO_DIR, "shared", "src")

const ETATS = ["not-found", "error", "global-error", "loading"]
const SOURCE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs"]
const IGNORED_DIRS = new Set(["node_modules", ".next", "public", "e2e", "tests", "scripts"])
const ADMIN_PREFIX = "/espace-pro/administration"

const toRepoPath = (absolute) => path.relative(REPO_DIR, absolute).split(path.sep).join("/")

/** `ui/app/(groupe)/a/[id]/page.tsx` -> `/a/[id]` : groupes `(…)` et slots `@…` retirés. */
function routeOf(dirAbsolute) {
  const segments = path
    .relative(APP_DIR, dirAbsolute)
    .split(path.sep)
    .filter((segment) => segment && !(segment.startsWith("(") && segment.endsWith(")")) && !segment.startsWith("@"))
  return `/${segments.join("/")}`
}

const perimetreOf = (route) => (route === ADMIN_PREFIX || route.startsWith(`${ADMIN_PREFIX}/`) ? "hors-score" : "score")

function walk(dir, onFile) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const absolute = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) walk(absolute, onFile)
    } else {
      onFile(absolute)
    }
  }
}

export function inventorierPages() {
  const pages = []
  const etats = []
  walk(APP_DIR, (absolute) => {
    const base = path.basename(absolute, ".tsx")
    if (!absolute.endsWith(".tsx")) return
    const dir = path.dirname(absolute)
    if (
      path
        .relative(APP_DIR, dir)
        .split(path.sep)
        .some((segment) => segment.startsWith("_"))
    )
      return
    const route = routeOf(dir)
    if (base === "page") pages.push({ route, perimetre: perimetreOf(route), fichier: toRepoPath(absolute) })
    else if (ETATS.includes(base)) etats.push({ etat: base, route, perimetre: perimetreOf(route), fichier: toRepoPath(absolute) })
  })
  const byFile = (a, b) => a.fichier.localeCompare(b.fichier)
  pages.sort(byFile)
  etats.sort(byFile)
  return {
    pages,
    etats,
    totaux: {
      pages: pages.length,
      score: pages.filter((page) => page.perimetre === "score").length,
      horsScore: pages.filter((page) => page.perimetre === "hors-score").length,
      etats: etats.length,
    },
  }
}

// Les imports de type ne rendent rien : `import type` et `export type … from` sont ignorés.
const IMPORT_PATTERNS = [
  /^\s*import\s+(?!type\s)(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']/gm,
  /^\s*export\s+(?!type\s)(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+["']([^"']+)["']/gm,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
]

function stripLineComments(source) {
  return source.replace(/^\s*\/\*[\s\S]*?\*\//gm, "").replace(/^\s*\/\/.*$/gm, "")
}

function resolveCandidate(base) {
  if (existsSync(base) && statSync(base).isFile()) return base
  // Imports ESM de shared en `.js` qui désignent un `.ts`.
  const withoutJs = base.replace(/\.js$/, "")
  for (const extension of SOURCE_EXTENSIONS) {
    if (existsSync(withoutJs + extension)) return withoutJs + extension
  }
  for (const extension of SOURCE_EXTENSIONS) {
    const index = path.join(base, `index${extension}`)
    if (existsSync(index)) return index
  }
  return null
}

function resolveSpecifier(specifier, fromFile) {
  if (specifier.startsWith("@/")) return resolveCandidate(path.join(UI_DIR, specifier.slice(2)))
  if (specifier === "shared") return resolveCandidate(path.join(SHARED_SRC_DIR, "index"))
  if (specifier.startsWith("shared/")) return resolveCandidate(path.join(SHARED_SRC_DIR, specifier.slice("shared/".length)))
  if (specifier.startsWith(".")) return resolveCandidate(path.resolve(path.dirname(fromFile), specifier))
  return null
}

/** Graphe inverse : fichier -> fichiers qui l'importent (ui et shared). */
function buildImportersGraph() {
  const importers = new Map()
  const visit = (absolute) => {
    if (!SOURCE_EXTENSIONS.some((extension) => absolute.endsWith(extension)) || absolute.endsWith(".d.ts")) return
    const source = stripLineComments(readFileSync(absolute, "utf8"))
    for (const pattern of IMPORT_PATTERNS) {
      for (const [, specifier] of source.matchAll(pattern)) {
        const target = resolveSpecifier(specifier, absolute)
        if (!target) continue
        if (!importers.has(target)) importers.set(target, new Set())
        importers.get(target).add(absolute)
      }
    }
  }
  walk(UI_DIR, visit)
  walk(SHARED_SRC_DIR, visit)
  return importers
}

const ENVELOPPES = new Set(["layout", "template"])

export function pagesRendant(fichiers, inventaire = inventorierPages()) {
  const importers = buildImportersGraph()
  return fichiers.map((fichier) => {
    const absolute = path.resolve(fichier)
    if (!existsSync(absolute)) return { fichier, erreur: "fichier introuvable" }

    const atteints = new Set([absolute])
    const queue = [absolute]
    while (queue.length > 0) {
      for (const importer of importers.get(queue.pop()) ?? []) {
        if (!atteints.has(importer)) {
          atteints.add(importer)
          queue.push(importer)
        }
      }
    }

    // Un layout (ou template) rend toutes les pages et tous les états de son sous-arbre, sauf global-error qui le remplace.
    const enveloppes = [...atteints].filter((file) => file.startsWith(APP_DIR + path.sep) && ENVELOPPES.has(path.basename(file).replace(/\.[^.]+$/, "")))
    const sousArbres = enveloppes.map((file) => path.dirname(file) + path.sep)
    const estRendu = (entry) => {
      const absoluteEntry = path.join(REPO_DIR, entry.fichier)
      return atteints.has(absoluteEntry) || (entry.etat !== "global-error" && sousArbres.some((dir) => absoluteEntry.startsWith(dir)))
    }

    const pages = inventaire.pages.filter(estRendu)
    const etats = inventaire.etats.filter(estRendu)
    return {
      fichier: toRepoPath(absolute),
      enveloppes: enveloppes.map(toRepoPath).sort(),
      pages,
      etats,
      totaux: {
        pages: pages.length,
        score: pages.filter((page) => page.perimetre === "score").length,
        horsScore: pages.filter((page) => page.perimetre === "hors-score").length,
        etats: etats.length,
      },
    }
  })
}

function parseArgs(argv) {
  const fichiers = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--fichier" && argv[i + 1]) fichiers.push(argv[++i])
    else if (argv[i] === "--help" || argv[i] === "-h") return { aide: true, fichiers }
    else throw new Error(`Argument inconnu : ${argv[i]} (usage : rgaa-inventaire.mjs [--fichier <chemin>]...)`)
  }
  return { aide: false, fichiers }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { aide, fichiers } = parseArgs(process.argv.slice(2))
  if (aide) {
    console.log("Usage : node ui/scripts/rgaa-inventaire.mjs [--fichier <chemin>]...")
  } else {
    const inventaire = inventorierPages()
    const sortie = fichiers.length === 0 ? inventaire : { rendus: pagesRendant(fichiers, inventaire) }
    console.log(JSON.stringify(sortie, null, 2))
  }
}
