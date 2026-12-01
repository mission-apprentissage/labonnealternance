import { execFileSync, spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { deserialize } from "node:v8"
import { gunzipSync } from "node:zlib"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { DEFAULTS, HOOK_COMMANDS } from "../lib/decide.mjs"
import { EDIT_TOOLS } from "../lib/post-edit.mjs"
import { trackedDeps } from "../lib/repo.mjs"
import { biomeFileCount, depsState, directDeps, expectedNode, lockfileChecksum, missingDirectDeps, parseBiomeReport } from "../lib/tools.mjs"
import { cleanup, git, REPO_ROOT, tempDir, write } from "./helpers.mjs"

afterAll(cleanup)

const EDIT_SKIPS = ["--skip=types", "--skip=correctness/noUnusedVariables"]

describe("contrat : vrai Biome du dépôt", () => {
  const biome = join(REPO_ROOT, "node_modules", ".bin", "biome")
  let root

  beforeAll(() => {
    expect(existsSync(biome), `${biome} absent : yarn install`).toBe(true)
    root = join(tempDir(), "biome")
    mkdirSync(root)
    git(root, "init", "-q")
    cpSync(join(REPO_ROOT, "biome.json"), join(root, "biome.json"))
    cpSync(join(REPO_ROOT, ".biome"), join(root, ".biome"), { recursive: true })
  })

  const lint = (rel, skips = EDIT_SKIPS) => {
    const run = spawnSync(biome, ["lint", "--reporter=json", "--colors=off", "--no-errors-on-unmatched", ...skips, rel], { cwd: root, encoding: "utf8" })
    return { code: run.status, report: parseBiomeReport(run.stdout) }
  }

  it("rapport JSON : summary.errors, diagnostic avec catégorie, chemin relatif, ligne et colonne", () => {
    write(root, "src/debugger.ts", "export const x = 1\n  debugger\n")
    const { code, report } = lint("src/debugger.ts")
    expect(code).not.toBe(0)
    expect(report.summary.errors).toBe(1)
    expect(biomeFileCount(report.summary)).toBe(1)
    expect(report.diagnostics[0]).toMatchObject({ severity: "error", category: "lint/suspicious/noDebugger", location: { path: "src/debugger.ts", start: { line: 2, column: 3 } } })
  })

  it("fichier absent : code 0 et aucune erreur comptée (le script filtre lui-même)", () => {
    const { code, report } = lint("src/absent.ts")
    expect(code).toBe(0)
    expect(report.summary.errors).toBe(0)
    expect(biomeFileCount(report.summary)).toBe(0)
  })

  it(".md : code 0, aucun fichier traité", () => {
    write(root, "notes.md", "# notes\n")
    const { code, report } = lint("notes.md")
    expect(code).toBe(0)
    expect(biomeFileCount(report.summary)).toBe(0)
  })

  it("règles écartées à l'édition : en error dans biome.json, rattrapées sans --skip", () => {
    const config = JSON.parse(readFileSync(join(REPO_ROOT, "biome.json"), "utf8"))
    expect(config.linter.rules.correctness.noUnusedVariables).toBe("error")
    expect(config.linter.rules.nursery.noFloatingPromises).toBe("error")
    expect(config.linter.rules.nursery.useExhaustiveSwitchCases).toBe("error")

    write(root, "src/unused.ts", "export function f() {\n  const unused = 1\n  return 2\n}\n")
    write(root, "src/floating.ts", "async function g() {\n  return 1\n}\nexport function h() {\n  g()\n}\n")
    for (const rel of ["src/unused.ts", "src/floating.ts"]) {
      expect(lint(rel).report.summary.errors, `${rel} avec --skip`).toBe(0)
      expect(lint(rel, []).report.summary.errors, `${rel} sans --skip`).toBeGreaterThan(0)
    }
  })
})

describe("contrat : état d'installation Yarn", () => {
  it('lockFileChecksum de .yarn/install-state.gz = sha512("1" + yarn.lock)', () => {
    const statePath = join(REPO_ROOT, ".yarn", "install-state.gz")
    expect(existsSync(statePath), `${statePath} absent : yarn install`).toBe(true)
    const state = deserialize(gunzipSync(readFileSync(statePath)))
    expect(state.lockFileChecksum).toBe(lockfileChecksum(readFileSync(join(REPO_ROOT, "yarn.lock"), "utf8")))
    expect(depsState(REPO_ROOT)).toEqual({ status: "fresh" })
  })

  it("dépendances directes du dépôt présentes à la version du lock", () => {
    expect(missingDirectDeps(REPO_ROOT), "node_modules ne correspond pas à yarn.lock : lance yarn install").toEqual([])
  })

  it("toute dépendance directe est jugée, sauf celles que resolutions remplace", () => {
    const root = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"))
    const overridden = Object.keys(root.resolutions ?? {}).map((key) => key.replace(/@[^@/]*$/, ""))
    const deps = directDeps(REPO_ROOT)
    expect(deps.length).toBeGreaterThan(0)
    for (const dep of deps.filter((candidate) => !candidate.wanted)) {
      expect(
        overridden,
        `${dep.workspace}/package.json : ${dep.name}@${dep.range} introuvable dans yarn.lock, donc jamais jugé : adapte le descripteur de directDeps dans .claude/hooks/lib/tools.mjs`
      ).toContain(dep.name)
    }
  })
})

describe("contrat : câblage de .claude/settings.json", () => {
  // Lecture sans garde : un fichier absent fait échouer ces tests, il ne les saute pas.
  const settings = () => JSON.parse(readFileSync(join(REPO_ROOT, ".claude", "settings.json"), "utf8"))
  const handlers = (event) => settings().hooks[event].flatMap((group) => group.hooks.map((hook) => ({ ...hook, matcher: group.matcher })))
  const COMMAND = /^\[ -f "\$CLAUDE_PROJECT_DIR\/\.claude\/hooks\/run\.sh" \] \|\| exit 0; exec bash "\$CLAUDE_PROJECT_DIR\/\.claude\/hooks\/run\.sh" ([a-z-]+)$/
  const EXPECTED = { SessionStart: "session-start", PostToolUse: "post-edit", Stop: "stop", SubagentStop: "stop" }

  it("chaque événement lance run.sh avec une commande que cli.mjs connaît", () => {
    expect(Object.keys(settings().hooks).sort()).toEqual(Object.keys(EXPECTED).sort())
    for (const [event, mode] of Object.entries(EXPECTED)) {
      for (const { command } of handlers(event)) {
        expect(command, event).toMatch(COMMAND)
        expect(command.match(COMMAND)[1], event).toBe(mode)
        expect(HOOK_COMMANDS).toContain(mode)
      }
    }
  })

  it("délai de Stop et SubagentStop au-dessus du budget interne de la garde", () => {
    for (const event of ["Stop", "SubagentStop"]) for (const { timeout } of handlers(event)) expect(timeout * 1000, event).toBeGreaterThan(DEFAULTS.budgetMs)
  })

  it("délai de PostToolUse au-dessus du délai du lint d'édition", () => {
    for (const { timeout } of handlers("PostToolUse")) expect(timeout * 1000).toBeGreaterThan(DEFAULTS.editLintMs)
  })

  it("outils du matcher de PostToolUse tous traités par post-edit", () => {
    for (const { matcher } of handlers("PostToolUse")) for (const tool of matcher.split("|")) expect(EDIT_TOOLS.has(tool), tool).toBe(true)
  })
})

describe("contrat : dépôt réel accepté par les gardes de sécurité", () => {
  it("aucune dépendance suivie par git : les outils restent lancés", () => {
    expect(trackedDeps(REPO_ROOT)).toEqual([])
  })

  it(".node-version du dépôt accepté comme version", () => {
    expect(expectedNode(REPO_ROOT)).toBe(readFileSync(join(REPO_ROOT, ".node-version"), "utf8").trim())
  })
})

describe("contrat : lanceur", () => {
  it("run.sh est exécutable dans l'index git (usage direct en ligne de commande)", () => {
    const entry = execFileSync("git", ["ls-files", "-s", "--", ".claude/hooks/run.sh"], { cwd: REPO_ROOT, encoding: "utf8" })
    expect(entry, "run.sh absent de l'index").not.toBe("")
    expect(entry.split(" ")[0]).toBe("100755")
  })
})
