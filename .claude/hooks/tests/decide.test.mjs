import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join, matchesGlob, posix, relative, resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { configDefaults } from "vitest/config"

import vitestConfig from "../../../vitest.config.ts"
import {
  cacheApplies,
  decideCached,
  decideRun,
  inScope,
  isGlobalTrigger,
  LINT_EXTENSIONS,
  MAX_TRANSIENT_RETRIES,
  needsTypecheck,
  nextCycle,
  planTests,
  SERVER_PROJECTS,
  WORKSPACE_PROJECTS,
} from "../lib/decide.mjs"
import { listTestFiles } from "../lib/repo.mjs"
import { expectedNode } from "../lib/tools.mjs"
import { makeRepo, REPO_ROOT, write } from "./helpers.mjs"

const change = (path, status = "M") => ({ path, status })
const coverage = { lintFiles: 10, typecheck: true, tests: { files: 2, projects: ["ui"] }, node: "v26.13.1" }
const red = { failed: ["tests"], report: "Tests : 1 fichier(s) en échec sur 1", causes: [], coverage }
const green = { failed: [], report: "", causes: [], coverage }

describe("périmètre et plan de tests : faux positifs", () => {
  it("ne met dans le périmètre ni la doc, ni les workflows, ni un .md de workspace", () => {
    for (const path of ["docs/notes.md", ".github/workflows/ci.yml", "README.md", "ui/AGENTS.md", "server/README.md", ".husky/pre-commit"]) {
      expect(inScope(path), path).toBe(false)
    }
  })

  it("met dans le périmètre le code, les configs racine, les hooks et tout fichier géré par Biome", () => {
    for (const path of [
      "server/.env.test",
      "server/src/a.ts",
      "ui/c.tsx",
      "shared/src/b.ts",
      "package.json",
      "biome.json",
      ".claude/hooks/run.sh",
      ".github/pr-title-checker-config.json",
      "server/src/x.mjml",
    ]) {
      expect(inScope(path), path).toBe(true)
    }
  })

  it("ne passe jamais package.json ni aucun déclencheur global à vitest related", () => {
    const plan = planTests([change("package.json"), change("server/package.json"), change("yarn.lock"), change("server/tests/utils/setup.ts"), change("ui/c.tsx")])
    expect(plan.args).toEqual(["ui/c.tsx"])
    expect(plan.causes).toContain("global-change")
    for (const arg of plan.args) expect(isGlobalTrigger(arg)).toBe(false)
  })

  it("ne passe pas un fichier supprimé", () => {
    const plan = planTests([change("server/src/gone.ts", "D"), change("server/src/gone.test.ts", "D")])
    expect(plan).toEqual({ args: [], projects: [], causes: [] })
  })

  it("au-delà de 60 fichiers, ne garde que les fichiers de test modifiés", () => {
    const many = Array.from({ length: 61 }, (_, i) => change(`ui/f${i}.tsx`))
    const plan = planTests([...many, change("ui/f0.test.tsx")])
    expect(plan.args).toEqual(["ui/f0.test.tsx"])
    expect(plan.causes).toEqual(["too-broad"])
  })

  it("ignore les fichiers hors workspace même dans le périmètre", () => {
    expect(planTests([change(".github/pr-title-checker-config.json"), change("biome.json")]).args).toEqual([])
  })
})

describe("plan de tests : cas nominaux", () => {
  it("relie shared/src par son chemin dist aux projets server, ui et shared", () => {
    const plan = planTests([change("shared/src/helpers/x.ts")])
    expect(plan.args).toEqual(["shared/dist/src/helpers/x.js", "shared/src/helpers/x.ts"])
    expect(plan.projects).toEqual(["server", "server-isolated", "shared", "ui"])
  })

  it("lance un fichier de test pour lui-même, dans son projet", () => {
    expect(planTests([change("ui/app/x.test.tsx")])).toEqual({ args: ["ui/app/x.test.tsx"], projects: ["ui"], causes: [] })
    expect(planTests([change("server/src/x.test.ts")]).projects).toEqual(SERVER_PROJECTS)
  })

  it("dossier de fixtures X/ : lance le test voisin X.test.*, pas un fichier voisin hors du dossier", () => {
    const listTests = (dir) => (dir === "server/tests/utils" ? ["server/tests/utils/mock-isolation.test.ts", "server/tests/utils/test-database.test.ts"] : [])
    for (const path of [
      "server/tests/utils/mock-isolation/1-factory.fixture.ts",
      "server/tests/utils/mock-isolation/mocked.ts",
      "server/tests/utils/mock-isolation/nested-run.config.ts",
    ]) {
      expect(planTests([change(path)], { listTests }).args, path).toContain("server/tests/utils/mock-isolation.test.ts")
    }
    for (const path of ["server/tests/utils/voisin.ts", "server/tests/utils/mock-isolation-bis/x.ts", "server/tests/utils/sub/mock-isolation.ts"]) {
      expect(planTests([change(path)], { listTests }).args, path).not.toContain("server/tests/utils/mock-isolation.test.ts")
    }
  })

  it("fixtures réelles de mock-isolation : leur test est lancé", () => {
    const fixtures = execFileSync("git", ["ls-files", "server/tests/utils/mock-isolation"], { cwd: REPO_ROOT, encoding: "utf8" }).split("\n").filter(Boolean)
    expect(fixtures.length).toBeGreaterThan(0)
    for (const path of fixtures) {
      expect(planTests([change(path)], { listTests: (dir) => listTestFiles(REPO_ROOT, dir) }).args, path).toContain("server/tests/utils/mock-isolation.test.ts")
    }
  })

  it("relie un snapshot à son test et un gabarit aux tests de son dossier", () => {
    expect(planTests([change("server/src/__snapshots__/mail.test.ts.snap")]).args).toEqual(["server/src/mail.test.ts"])
    const listTests = (dir) => (dir === "server/src/templates" ? ["server/src/templates/render.test.ts"] : [])
    expect(planTests([change("server/src/templates/mail.mjml")], { listTests }).args).toEqual(["server/src/templates/render.test.ts"])
  })

  it("lance tous les tests des hooks pour un script des hooks, importé ou non par eux", () => {
    const listTests = (dir) => (dir === ".claude/hooks/tests" ? [".claude/hooks/tests/stop.test.mjs"] : [])
    for (const path of [".claude/hooks/run.sh", ".claude/hooks/lib/stop.mjs", ".claude/hooks/cli.mjs"]) {
      expect(planTests([change(path)], { listTests }), path).toEqual({ args: [".claude/hooks/tests/stop.test.mjs"], projects: ["hooks"], causes: [] })
    }
  })

  it("demande le typecheck pour du TypeScript ou une config, pas pour du CSS seul", () => {
    expect(needsTypecheck(["ui/styles.css"])).toBe(false)
    expect(needsTypecheck(["ui/c.tsx"])).toBe(true)
    expect(needsTypecheck(["server/tsconfig.json"])).toBe(true)
  })
})

describe("constantes re-dérivées de leur source", () => {
  const packageJson = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"))

  it("extensions lintées à l'édition = celles de lint-staged qui lancent Biome", () => {
    const pattern = Object.entries(packageJson["lint-staged"]).find(([, commands]) => commands.some((command) => command.startsWith("biome ")))
    expect(pattern, "aucune entrée Biome dans lint-staged").toBeDefined()
    const extensions = pattern[0].match(/^\*\.\{(.+)\}$/)[1].split(",")
    expect([...LINT_EXTENSIONS].sort()).toEqual(extensions.sort())
  })

  it("projets Vitest = ceux de vitest.config.ts, rattachés au bon dossier", () => {
    const projects = vitestConfig.test.projects.map((project) => {
      const name = typeof project.test.name === "string" ? project.test.name : project.test.name.label
      return { name, root: relative(REPO_ROOT, resolve(REPO_ROOT, project.test.root)) }
    })
    expect(projects.length).toBeGreaterThan(0)
    expect(projects.map((project) => project.name).sort()).toEqual(Object.values(WORKSPACE_PROJECTS).flat().sort())
    for (const { name, root } of projects) expect(WORKSPACE_PROJECTS[root], `${name} (${root})`).toContain(name)
  })

  it("fichiers de setup des projets Vitest = déclencheurs globaux", () => {
    const setups = vitestConfig.test.projects.flatMap((project) =>
      [...(project.test.setupFiles ?? []), ...(project.test.globalSetup ?? [])].map((file) => relative(REPO_ROOT, resolve(REPO_ROOT, project.test.root, file)))
    )
    expect(setups.length).toBeGreaterThan(0)
    for (const setup of setups)
      expect(isGlobalTrigger(setup), `${setup} est un fichier de setup de vitest.config.ts : ajoute-le à GLOBAL_FILES de .claude/hooks/lib/decide.mjs`).toBe(true)
  })

  describe("modules importés par les fichiers de setup", () => {
    const sources = execFileSync("git", ["ls-files", "server", "ui", "shared"], { cwd: REPO_ROOT, encoding: "utf8" })
      .split("\n")
      .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    const known = new Set(sources)
    const resolveImport = (from, spec) => {
      let base = null
      if (spec.startsWith(".")) base = posix.join(posix.dirname(from), spec)
      else if (spec.startsWith("@tests/")) base = `server/tests/${spec.slice("@tests/".length)}`
      else if (spec.startsWith("@/") && from.startsWith("server/")) base = `server/src/${spec.slice(2)}`
      if (!base) return null
      return [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`, `${base}/index.ts`].find((candidate) => known.has(candidate)) ?? null
    }
    const imports = (file) =>
      [...readFileSync(join(REPO_ROOT, file), "utf8").matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((match) => ({
        spec: match[1],
        file: resolveImport(file, match[1]),
      }))
    const setups = vitestConfig.test.projects.flatMap((project) =>
      [...(project.test.setupFiles ?? []), ...(project.test.globalSetup ?? [])].map((file) => relative(REPO_ROOT, resolve(REPO_ROOT, project.test.root, file)))
    )
    // Fermeture par imports relatifs seulement : les alias (`@/…`) mènent au code applicatif, que des tests importent.
    const closure = new Set(setups)
    for (const file of closure) for (const dep of imports(file)) if (dep.spec.startsWith(".") && dep.file) closure.add(dep.file)
    const importers = new Map()
    for (const file of sources) for (const dep of imports(file)) if (dep.file) importers.set(dep.file, [...(importers.get(dep.file) ?? []), file])
    const outside = (file) => (importers.get(file) ?? []).filter((importer) => !closure.has(importer))

    it("faux positifs : un module que des tests importent aussi n'est pas global, ni le code applicatif", () => {
      for (const file of ["server/tests/utils/test-database.ts", "server/tests/utils/mongo.test.utils.ts", "server/src/common/utils/mongodb-utils.ts"]) {
        expect(isGlobalTrigger(file), `${file} est importé par des tests ou du code applicatif : retire-le de GLOBAL_FILES de .claude/hooks/lib/decide.mjs`).toBe(false)
      }
      expect(closure.has("server/tests/utils/test-database.ts")).toBe(true)
      expect(outside("server/tests/utils/test-database.ts").length).toBeGreaterThan(0)
      expect([...closure].filter((file) => file.startsWith("server/src/"))).toEqual([])
    })

    it("module atteint seulement depuis les fichiers de setup = déclencheur global", () => {
      expect(closure).toContain("server/tests/utils/loadEnvForTests.ts")
      expect(closure).toContain("server/tests/utils/test-database-registry.ts")
      for (const file of closure) {
        if (setups.includes(file)) continue
        if (!outside(file).length) {
          expect(isGlobalTrigger(file), `${file} n'est importé que par des fichiers de setup : ajoute-le à GLOBAL_FILES de .claude/hooks/lib/decide.mjs`).toBe(true)
        } else {
          expect(isGlobalTrigger(file), `${file} est importé par ${outside(file)[0]} : retire-le de GLOBAL_FILES de .claude/hooks/lib/decide.mjs`).toBe(false)
        }
      }
    })
  })

  it("forceRerunTriggers de Vitest = déclencheurs globaux", () => {
    expect(configDefaults.forceRerunTriggers.length).toBeGreaterThan(0)
    const samples = ["package.json", "server/package.json", "vitest.config.ts", "vite.config.mjs", "ui/vitest.config.mts", "ui/c.tsx", "server/src/package-json.ts"]
    const matched = samples.filter((sample) => configDefaults.forceRerunTriggers.some((glob) => matchesGlob(sample, glob) || matchesGlob(`${sample}/x`, glob)))
    expect(matched.length).toBeGreaterThan(0)
    for (const sample of samples) expect(isGlobalTrigger(sample), sample).toBe(matched.includes(sample))
  })
})

describe("réutilisation du dernier run", () => {
  const last = { tree: "t", envKey: "e", promptId: "p1", verdict: "red", failed: ["tests"], causes: [] }
  const ask = (overrides, context = {}) => cacheApplies({ last: { ...last, ...overrides }, tree: "t", envKey: "e", promptId: "p1", ...context })
  const degraded = (id, extra = {}) => ({ verdict: "degraded", failed: [], causes: [{ id }], ...extra })

  it("même arbre, même environnement : réutilisé, même à un autre message", () => {
    expect(ask({})).toBe(true)
    expect(ask({}, { promptId: "p2" })).toBe(true)
  })

  it("correction de format commitée telle quelle : relancé", () => {
    expect(ask({ failed: ["format"] }, { formatCommitted: true })).toBe(false)
    expect(ask({ failed: ["format"] })).toBe(true)
  })

  it("cause transitoire (busy, tests-timeout, mongo-unreachable) : relancé à un nouveau message seulement", () => {
    for (const id of ["busy", "tests-timeout", "mongo-unreachable"]) {
      expect(ask(degraded(id), { promptId: "p2" }), id).toBe(false)
      expect(ask(degraded(id)), id).toBe(true)
    }
    expect(ask(degraded("no-db-isolation"), { promptId: "p2" })).toBe(true)
  })

  it("mode strict : un rouge sans échec propre, dû à une cause transitoire, est relancé aussi", () => {
    expect(ask({ verdict: "released", failed: [], causes: [{ id: "busy" }] }, { promptId: "p2" })).toBe(false)
    expect(ask({ verdict: "released", failed: ["tests"], causes: [{ id: "busy" }] }, { promptId: "p2" })).toBe(true)
  })

  it("une seule relance par arbre", () => {
    expect(ask(degraded("tests-timeout", { transientRetries: MAX_TRANSIENT_RETRIES }), { promptId: "p3" })).toBe(true)
  })

  it("sans prompt_id : un Stop hors continuation compte comme un nouveau message", () => {
    expect(ask(degraded("busy", { promptId: null }), { promptId: undefined, stopHookActive: true })).toBe(true)
    expect(ask(degraded("busy", { promptId: null }), { promptId: undefined, stopHookActive: false })).toBe(false)
  })

  it("arbre ou environnement différent : jamais réutilisé", () => {
    expect(ask({}, { tree: "u" })).toBe(false)
    expect(ask({}, { envKey: "f" })).toBe(false)
  })
})

describe(".node-version", () => {
  it("version seule acceptée, avec ou sans v", () => {
    for (const [content, expected] of [
      ["v26.13.1\n", "v26.13.1"],
      ["26.13.1", "v26.13.1"],
    ]) {
      const repo = makeRepo({ files: { ".node-version": content } })
      expect(expectedNode(repo.root), content).toBe(expected)
    }
  })

  it("tout autre contenu refusé : il composerait un chemin d'exécutable", () => {
    for (const content of ["v/../../../../../repo/outil", "v26.13.1/../../x", "lts/iron", "v26"]) {
      const repo = makeRepo()
      write(repo.root, ".node-version", content)
      expect(expectedNode(repo.root), content).toBeNull()
    }
  })
})

describe("anti-boucle", () => {
  const run = (sequence) => {
    let cycle = null
    let lastVerdict = null
    const codes = []
    for (const { stopHookActive, promptId = "p1", result = red } of sequence) {
      cycle = nextCycle(cycle && { ...cycle, lastVerdict }, { promptId, stopHookActive, now: 0 })
      const decision = decideRun({ result, cycle, windowCount: 0, notified: [], strict: false })
      if (decision.block) cycle = { ...cycle, blocks: cycle.blocks + 1 }
      lastVerdict = decision.verdict
      codes.push(decision.exit)
    }
    return codes
  }

  it("5 rouges en continuation : 2 2 2 1 1", () => {
    expect(run(Array.from({ length: 5 }, () => ({ stopHookActive: true })))).toEqual([2, 2, 2, 1, 1])
  })

  it("5 rouges avec stop_hook_active à false et le même prompt : 2 2 2 1 1", () => {
    expect(run(Array.from({ length: 5 }, () => ({ stopHookActive: false })))).toEqual([2, 2, 2, 1, 1])
  })

  it("5 rouges sans prompt_id ni stop_hook_active : 2 2 2 1 1", () => {
    expect(run(Array.from({ length: 5 }, () => ({ stopHookActive: false, promptId: null })))).toEqual([2, 2, 2, 1, 1])
  })

  it("un nouveau message de l'utilisateur rouvre un cycle", () => {
    expect(run([{ stopHookActive: false }, { stopHookActive: true }, { stopHookActive: true }, { stopHookActive: true }, { stopHookActive: false, promptId: "p2" }])).toEqual([
      2, 2, 2, 1, 2,
    ])
  })

  it("prompt_id constant : après un vert, un nouveau rouge bloque de nouveau", () => {
    expect(run([{ stopHookActive: false }, { stopHookActive: false, result: green }, { stopHookActive: false }])).toEqual([2, 0, 2])
  })

  it("plafond de 6 blocages sur la fenêtre glissante", () => {
    const decision = decideRun({ result: red, cycle: { blocks: 0 }, windowCount: 6, notified: [], strict: false })
    expect(decision).toMatchObject({ verdict: "released", exit: 1, block: false })
  })

  it("rouge sur arbre inchangé : relâche immédiate, jamais rebloqué", () => {
    expect(decideCached({ last: { verdict: "red", report: "x" }, notified: [] })).toMatchObject({ verdict: "released", exit: 1 })
    expect(decideCached({ last: { verdict: "released", report: "x" }, notified: [] })).toMatchObject({ verdict: "released", exit: 1 })
  })
})

describe("dégradations", () => {
  const degraded = { ...green, causes: [{ id: "mongo-unreachable", detail: "127.0.0.1:1" }, { id: "no-db-isolation" }] }

  it("premier signal au modèle en un seul code 2, puis message à l'utilisateur", () => {
    const first = decideRun({ result: degraded, cycle: { blocks: 0 }, windowCount: 0, notified: [], strict: false })
    expect(first).toMatchObject({ verdict: "degraded", exit: 2, block: false })
    expect(first.stderr).toContain("INFORMATION")
    expect(first.notify.sort()).toEqual(["mongo-unreachable", "no-db-isolation"])
    const next = decideRun({ result: degraded, cycle: { blocks: 0 }, windowCount: 0, notified: first.notify, strict: false })
    expect(next).toMatchObject({ verdict: "degraded", exit: 0 })
    expect(JSON.parse(next.stdout).systemMessage).toContain("mongo-unreachable")
  })

  it("mode strict : la dégradation bloque, puis relâche au plafond", () => {
    expect(decideRun({ result: degraded, cycle: { blocks: 0 }, windowCount: 0, notified: [], strict: true })).toMatchObject({ exit: 2, block: true })
    expect(decideRun({ result: degraded, cycle: { blocks: 3 }, windowCount: 0, notified: [], strict: true })).toMatchObject({ exit: 1, verdict: "released" })
  })

  it("aucun test lié ne s'écrit jamais « vert » sur les tests", () => {
    const decision = decideRun({
      result: { ...green, coverage: { ...coverage, tests: { files: 0, projects: [] } } },
      cycle: { blocks: 0 },
      windowCount: 0,
      notified: [],
      strict: false,
    })
    expect(JSON.parse(decision.stdout).systemMessage).toContain("tests : aucun fichier lié")
    expect(JSON.parse(decision.stdout).systemMessage).not.toMatch(/tests? verts?/)
  })
})
