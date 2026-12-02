import { spawn, spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"

import { cleanup, editPayload, git, lastRun, linkMongoDriver, makeRepo, runHook, runHookAsync, stateFile, stopPayload, write, writeInstallState } from "./helpers.mjs"

afterAll(cleanup)

const toolCalls = (repo, name) => repo.calls().filter((call) => !name || call[0] === name)

function closedPort() {
  return new Promise((done) => {
    const server = createServer()
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
}

describe("stop : sessions sans code (code 0 en moins d'une seconde, aucun outil)", () => {
  it("arbre égal au point de départ de la branche", () => {
    const repo = makeRepo()
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result).toMatchObject({ code: 0, stderr: "" })
    expect(toolCalls(repo)).toEqual([])
  })

  it("modification puis retour au contenu d'origine", () => {
    const repo = makeRepo()
    write(repo.root, "server/src/a.ts", "export const a = 2\n")
    write(repo.root, "server/src/a.ts", "export const a = 1\n")
    expect(runHook(repo, "stop", stopPayload(repo))).toMatchObject({ code: 0, stderr: "" })
    expect(toolCalls(repo)).toEqual([])
  })

  it("seuls docs/ et .github/ modifiés", () => {
    const repo = makeRepo()
    write(repo.root, "docs/notes.md", "# autre\n")
    write(repo.root, ".github/workflows/ci.yml", "name: autre\n")
    write(repo.root, "docs/nouveau.md", "x\n")
    expect(runHook(repo, "stop", stopPayload(repo))).toMatchObject({ code: 0, stderr: "" })
    expect(toolCalls(repo)).toEqual([])
    expect(lastRun(repo).verdict).toBe("skipped")
  })

  it("fichier ignoré par git modifié", () => {
    const repo = makeRepo()
    write(repo.root, "server/src/ignored-x.ts", "debugger\n")
    write(repo.root, "server/.env.test.local", "LBA_X=1\n")
    expect(runHook(repo, "stop", stopPayload(repo))).toMatchObject({ code: 0, stderr: "" })
    expect(toolCalls(repo)).toEqual([])
  })

  it("arbre égal à la base posée par session-start, même si la branche diffère de main", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "debugger\n")
    git(repo.root, "commit", "-qam", "rouge antérieur à la session")
    expect(runHook(repo, "session-start", { session_id: "s2", cwd: repo.root, source: "startup" }).code).toBe(0)
    expect(runHook(repo, "stop", stopPayload(repo, { session_id: "s2" }))).toMatchObject({ code: 0, stderr: "" })
    expect(toolCalls(repo)).toEqual([])
  })

  it("SubagentStop sur l'arbre de la session parente", () => {
    const repo = makeRepo()
    expect(runHook(repo, "session-start", { session_id: "s1", cwd: repo.root, source: "startup" }).code).toBe(0)
    write(repo.root, "ui/c.tsx", "debugger\n")
    const result = runHook(repo, "stop", stopPayload(repo, { hook_event_name: "SubagentStop", agent_id: "a1", agent_type: "Explore" }))
    expect(result).toMatchObject({ code: 0, stderr: "" })
    expect(toolCalls(repo)).toEqual([])
  })

  it("SubagentStop sans base de session, worktree qui n'est pas celui de l'agent", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "debugger\n")
    expect(runHook(repo, "stop", stopPayload(repo, { hook_event_name: "SubagentStop", agent_id: "a1" })).code).toBe(0)
    expect(toolCalls(repo)).toEqual([])
  })
})

describe("stop : traduction en invocation des outils", () => {
  it("modification de même taille dans la seconde du dernier commit : détectée plus tard (racy git)", async () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 7\n")
    await new Promise((done) => setTimeout(done, 1_100))
    runHook(repo, "stop", stopPayload(repo))
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
    expect(lastRun(repo).files).toEqual(["ui/c.tsx"])
  })

  it("package.json modifié : jamais passé à vitest related, dégradé global-change", () => {
    const repo = makeRepo()
    write(repo.root, "package.json", JSON.stringify({ name: "mna-lba", private: true, version: "1.0.0" }))
    write(repo.root, "ui/c.tsx", "export const c = 2\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    const [vitest] = toolCalls(repo, "vitest")
    expect(vitest).toBeDefined()
    expect(vitest.filter((arg) => arg.endsWith("package.json"))).toEqual([])
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("global-change")
  })

  it("fichier supprimé : ni format ni tests sur lui, typecheck lancé", () => {
    const repo = makeRepo()
    rmSync(join(repo.root, "server/src/a.ts"))
    runHook(repo, "stop", stopPayload(repo))
    const calls = toolCalls(repo)
    expect(calls.filter((call) => call.includes("server/src/a.ts"))).toEqual([])
    expect(toolCalls(repo, "tsc")).toHaveLength(1)
    expect(toolCalls(repo, "vitest")).toEqual([])
  })

  it("zéro test lié : « aucun fichier lié », jamais « vert » sur les tests", () => {
    const repo = makeRepo()
    write(repo.root, "ui/sans-test.tsx", "export const s = 1\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(0)
    const message = JSON.parse(result.stdout).systemMessage
    expect(message).toContain("tests : aucun fichier lié")
    expect(message).not.toMatch(/tests? verts?/)
    expect(lastRun(repo).coverage.tests).toEqual({ files: 0, projects: ["ui"] })
  })

  it("vert : séquence format, lint, typecheck puis tests liés, couverture pour l'utilisateur", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 2\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(0)
    expect(JSON.parse(result.stdout).systemMessage).toMatch(/^\[lba-hooks\] Vert : lint \d+ fichiers?, typecheck 3 projets, tests 1 fichier sur ui, Node v/)
    expect(toolCalls(repo).map((call) => `${call[0]} ${call[1]}`)).toEqual(["biome check", "biome ci", "tsc -b", "vitest related"])
    expect(toolCalls(repo, "vitest")[0]).toEqual(expect.arrayContaining(["ui/c.tsx", "--project", "ui", "--maxWorkers=3"]))
    expect(lastRun(repo).verdict).toBe("green")
    expect(runHook(repo, "stop", stopPayload(repo))).toMatchObject({ code: 0, stderr: "" })
    expect(toolCalls(repo)).toHaveLength(4)
  })

  it("plus de 60 fichiers : seuls les tests modifiés, dégradé too-broad", () => {
    const repo = makeRepo()
    for (let i = 0; i < 61; i++) write(repo.root, `ui/f${i}.tsx`, `export const f${i} = ${i}\n`)
    write(repo.root, "ui/c.test.tsx", "import { c } from './c'\n// modifié\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    const [vitest] = toolCalls(repo, "vitest")
    expect(vitest.filter((arg) => arg.startsWith("ui/"))).toEqual(["ui/c.test.tsx"])
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("too-broad")
  })

  it("code commité non formaté réécrit par --write : rouge", () => {
    const repo = makeRepo()
    git(repo.root, "checkout", "-qb", "branche")
    write(repo.root, "ui/c.tsx", "export const c = 1 /*unformatted*/\n")
    git(repo.root, "commit", "-qam", "commit non formaté")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("code commité non formaté, corrigé par biome check --write dans ui/c.tsx")
    expect(readFileSync(join(repo.root, "ui/c.tsx"), "utf8")).toBe("export const c = 1 \n")
    expect(runHook(repo, "stop", stopPayload(repo, { stop_hook_active: true })).code).toBe(1)
    expect(toolCalls(repo, "biome").filter((call) => call[1] === "ci")).toHaveLength(1)
  })

  it("fichier non commité réécrit par --write : pas rouge, arbre reformaté retenu comme vert", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 1 /*unformatted*/\n")
    expect(runHook(repo, "stop", stopPayload(repo)).code).toBe(0)
    expect(readFileSync(join(repo.root, "ui/c.tsx"), "utf8")).toBe("export const c = 1 \n")
    const calls = toolCalls(repo).length
    expect(runHook(repo, "stop", stopPayload(repo))).toMatchObject({ code: 0, stderr: "" })
    expect(toolCalls(repo)).toHaveLength(calls)
  })
})

describe("stop : verdicts et anti-boucle", () => {
  it("5 rouges, arbre modifié à chaque fois, stop_hook_active à true : 2 2 2 1 1", () => {
    const repo = makeRepo()
    const codes = []
    for (let i = 0; i < 5; i++) {
      write(repo.root, "ui/c.tsx", `export const c = ${i + 10}\n`)
      codes.push(runHook(repo, "stop", stopPayload(repo, { stop_hook_active: i > 0 }), { env: { FAKE_VITEST: "red" } }).code)
    }
    expect(codes).toEqual([2, 2, 2, 1, 1])
    expect(lastRun(repo).verdict).toBe("released")
    expect(toolCalls(repo, "vitest")).toHaveLength(5)
  })

  it("arbre inchangé depuis le blocage : 2 puis 1, sans relancer les outils", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 3\n")
    const first = runHook(repo, "stop", stopPayload(repo), { env: { FAKE_VITEST: "red" } })
    const second = runHook(repo, "stop", stopPayload(repo, { stop_hook_active: true }), { env: { FAKE_VITEST: "red" } })
    expect([first.code, second.code]).toEqual([2, 1])
    expect(first.stderr).toContain("ui/c.test.tsx > fake > it : AssertionError")
    expect(second.stderr).toContain("garde relâchée")
    expect(second.stdout).toBe("")
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
    expect(lastRun(repo).verdict).toBe("released")
  })

  it("lint rouge : tests non lancés, rouge rapporté avec fichier:ligne", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 1\ndebugger\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("ui/c.tsx:2:1 lint/suspicious/noDebugger")
    expect(toolCalls(repo, "vitest")).toEqual([])
  })

  it("typecheck rouge : erreurs tsc rapportées", () => {
    const repo = makeRepo()
    write(repo.root, "shared/src/b.ts", "export const b: number = 'TYPE_ERROR'\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("shared/src/b.ts(1,1): error TS2322")
    expect(toolCalls(repo, "tsc")[0]).toEqual(["tsc", "-b", "ui/tsconfig.json", "server/tsconfig.json", "shared/tsconfig.json", "--pretty", "false"])
  })

  it("double départ de la même session : outils lancés une fois, un seul verdict", async () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 4\n")
    const env = { FAKE_VITEST: "red", FAKE_VITEST_SLEEP_MS: "1500" }
    const results = await Promise.all([runHookAsync(repo, "stop", stopPayload(repo), { env }), runHookAsync(repo, "stop", stopPayload(repo), { env })])
    expect(results.map((result) => result.code).sort()).toEqual([0, 2])
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
    expect(JSON.parse(readFileSync(stateFile(repo, "sessions/s1/blocks.json"), "utf8"))).toHaveLength(1)
    expect(lastRun(repo).verdict).toBe("red")
  })
})

describe("stop : cache du dernier run et arbre vérifié", () => {
  const status = (repo, ...args) => runHook(repo, "status", undefined, { args: ["--cwd", repo.root, ...args] })

  it("commit de la correction de format demandée : vert, status 0", () => {
    const repo = makeRepo()
    git(repo.root, "checkout", "-qb", "branche")
    write(repo.root, "ui/c.tsx", "export const c = 1 /*unformatted*/\n")
    git(repo.root, "commit", "-qam", "commit non formaté")
    expect(runHook(repo, "stop", stopPayload(repo)).code).toBe(2)
    git(repo.root, "commit", "-qam", "format")
    const after = runHook(repo, "stop", stopPayload(repo, { stop_hook_active: true }))
    expect(after.code).toBe(0)
    expect(JSON.parse(after.stdout).systemMessage).toContain("Vert")
    expect(status(repo).code).toBe(0)
  })

  it("rouge de format, puis commit d'un autre fichier déjà modifié (HEAD bouge, pas l'arbre) : toujours rouge", () => {
    const repo = makeRepo()
    git(repo.root, "checkout", "-qb", "branche")
    write(repo.root, "ui/c.tsx", "export const c = 1 /*unformatted*/\n")
    git(repo.root, "commit", "-qam", "commit non formaté")
    write(repo.root, "shared/src/b.ts", "export const b = 35\n")
    expect(runHook(repo, "stop", stopPayload(repo)).code).toBe(2)
    git(repo.root, "commit", "-qm", "autre fichier", "--", "shared/src/b.ts")
    expect(runHook(repo, "stop", stopPayload(repo, { stop_hook_active: true })).code).toBe(1)
    expect(status(repo).code).toBe(4)
  })

  it("fichier écrit par un tiers pendant biome check --write : arbre du départ retenu, tout relu ensuite", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 1 /*unformatted*/\n")
    expect(runHook(repo, "stop", stopPayload(repo), { env: { FAKE_BIOME_APPEND: "server/src/a.test.ts" } }).code).toBe(0)
    expect(status(repo).code).toBe(5)
    runHook(repo, "stop", stopPayload(repo, { prompt_id: "p2" }))
    expect(toolCalls(repo).filter((call) => call[1] === "ci")).toHaveLength(2)
  })

  it("tests rouges puis commit sans correction : toujours relâché, Vitest lancé une fois", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 16\n")
    expect(runHook(repo, "stop", stopPayload(repo), { env: { FAKE_VITEST: "red" } }).code).toBe(2)
    git(repo.root, "commit", "-qam", "commit sans correction")
    expect(runHook(repo, "stop", stopPayload(repo, { stop_hook_active: true }), { env: { FAKE_VITEST: "red" } }).code).toBe(1)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("fichier écrit pendant la vérification : hors du vert, relu au stop suivant", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 14\n")
    expect(runHook(repo, "stop", stopPayload(repo), { env: { FAKE_VITEST_APPEND: "ui/c.tsx" } }).code).toBe(0)
    expect(status(repo)).toMatchObject({ code: 5 })
    const next = runHook(repo, "stop", stopPayload(repo, { prompt_id: "p2" }))
    expect(next.code).toBe(2)
    expect(next.stderr).toContain("ui/c.tsx:2:1 lint/suspicious/noDebugger")
  })

  it("sans Biome : l'arbre retenu est celui du départ, pas celui d'après les outils", () => {
    const repo = makeRepo()
    rmSync(join(repo.root, "node_modules", ".bin", "biome"))
    write(repo.root, "ui/c.tsx", "export const c = 17\n")
    runHook(repo, "stop", stopPayload(repo), { env: { FAKE_VITEST_APPEND: "ui/c.tsx" } })
    expect(status(repo).stdout).toContain("arbre modifié depuis le run")
  })

  it("créneaux de tests occupés (busy) : retenté au message suivant, pas sur le même arbre et le même message", () => {
    const repo = makeRepo()
    const slots = join(repo.home, "slots")
    for (const slot of ["0", "1"]) {
      mkdirSync(join(slots, slot), { recursive: true })
      writeFileSync(join(slots, slot, "pid"), String(process.pid))
    }
    write(repo.root, "ui/c.tsx", "export const c = 18\n")
    const env = { LBA_HOOKS_BUDGET_S: "11" }
    const first = runHook(repo, "stop", stopPayload(repo), { env })
    expect(first.code).toBe(2)
    expect(first.stderr).toContain("busy")
    rmSync(slots, { recursive: true, force: true })
    expect(runHook(repo, "stop", stopPayload(repo, { stop_hook_active: true }), { env }).code).toBe(0)
    expect(toolCalls(repo, "vitest")).toHaveLength(0)
    runHook(repo, "stop", stopPayload(repo, { prompt_id: "p2" }), { env })
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("tests au-delà du budget : Vitest tué, tests-timeout, retenté au message suivant", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 19\n")
    const env = { LBA_HOOKS_BUDGET_S: "4", FAKE_VITEST_SLEEP_MS: "9000" }
    const first = runHook(repo, "stop", stopPayload(repo), { env })
    expect(first.code).toBe(2)
    expect(first.stderr).toContain("tests-timeout")
    expect(first.ms).toBeLessThan(8_000)
    runHook(repo, "stop", stopPayload(repo, { prompt_id: "p2" }), { env: { LBA_HOOKS_BUDGET_S: "4" } })
    expect(toolCalls(repo, "vitest")).toHaveLength(2)
  })

  it("server/.env.test modifié seul : vérifié et signalé global-change, jamais passé à related", () => {
    const repo = makeRepo({ files: { "server/.env.test": "X=1\n" } })
    write(repo.root, "server/.env.test", "X=2\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("global-change")
    expect(toolCalls(repo, "tsc")).toHaveLength(1)
  })
})

describe("stop : relance des causes transitoires", () => {
  const takeSlots = (repo) => {
    const slots = join(repo.home, "slots")
    for (const slot of ["0", "1"]) {
      mkdirSync(join(slots, slot), { recursive: true })
      writeFileSync(join(slots, slot, "pid"), String(process.pid))
    }
    return slots
  }

  it("mode strict : busy relancé au message suivant, pas relâché à vie", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 31\n")
    const env = { LBA_HOOKS_BUDGET_S: "11", LBA_HOOKS_STRICT: "1" }
    const slots = takeSlots(repo)
    expect(runHook(repo, "stop", stopPayload(repo), { env }).code).toBe(2)
    rmSync(slots, { recursive: true, force: true })
    expect(runHook(repo, "stop", stopPayload(repo, { prompt_id: "p2" }), { env }).code).toBe(0)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("tests toujours plus longs que le budget : une seule relance par arbre", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 32\n")
    const env = { LBA_HOOKS_BUDGET_S: "4", FAKE_VITEST_SLEEP_MS: "9000" }
    for (const prompt of ["p1", "p2", "p3", "p4"]) runHook(repo, "stop", stopPayload(repo, { prompt_id: prompt }), { env })
    expect(toolCalls(repo, "vitest")).toHaveLength(2)
  })

  it("sans prompt_id : relance au Stop suivant hors continuation, pas sur la continuation", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 33\n")
    const env = { LBA_HOOKS_BUDGET_S: "11" }
    const payload = (active) => ({ session_id: "s1", cwd: repo.root, hook_event_name: "Stop", stop_hook_active: active })
    const slots = takeSlots(repo)
    expect(runHook(repo, "stop", payload(false), { env }).code).toBe(2)
    rmSync(slots, { recursive: true, force: true })
    expect(runHook(repo, "stop", payload(true), { env }).code).toBe(0)
    expect(toolCalls(repo, "vitest")).toHaveLength(0)
    runHook(repo, "stop", payload(false), { env })
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })
})

describe("stop : arbre propre d'origin/main", () => {
  const status = (repo) => runHook(repo, "status", undefined, { args: ["--cwd", repo.root] })
  // Commit sur main repris par origin/main, comme après un pull en avance rapide.
  const advanceMain = (repo, rel, content) => {
    write(repo.root, rel, content)
    git(repo.root, "add", "-A")
    git(repo.root, "commit", "-qm", `main : ${rel}`)
    git(repo.root, "update-ref", "refs/remotes/origin/main", "HEAD")
  }
  const skipped = (result) => result.stdout.includes("Arbre de origin/main")

  it("fichier non suivi non ignoré, HEAD sur origin/main : vérification normale", () => {
    const repo = makeRepo()
    advanceMain(repo, "ui/c.tsx", "export const c = 50\n")
    write(repo.root, "ui/nouveau.tsx", "export const n = 1\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(skipped(result)).toBe(false)
    expect(toolCalls(repo, "biome").length).toBeGreaterThan(0)
  })

  it("modification non commitée, HEAD sur origin/main : vérification normale", () => {
    const repo = makeRepo()
    advanceMain(repo, "ui/c.tsx", "export const c = 51\n")
    write(repo.root, "ui/c.tsx", "export const c = 52\n")
    expect(skipped(runHook(repo, "stop", stopPayload(repo)))).toBe(false)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("commit local absent d'origin/main (ref périmée ou commit non poussé), arbre propre : vérification normale", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 53\n")
    git(repo.root, "commit", "-qam", "commit local")
    expect(skipped(runHook(repo, "stop", stopPayload(repo)))).toBe(false)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("fusion de main dans une branche de travail : vérification normale", () => {
    const repo = makeRepo()
    git(repo.root, "checkout", "-qb", "travail")
    write(repo.root, "shared/src/b.ts", "export const b = 54\n")
    git(repo.root, "commit", "-qam", "commit de la branche")
    git(repo.root, "checkout", "-q", "main")
    advanceMain(repo, "ui/c.tsx", "export const c = 54\n")
    git(repo.root, "checkout", "-q", "travail")
    git(repo.root, "merge", "-q", "--no-edit", "main")
    expect(skipped(runHook(repo, "stop", stopPayload(repo)))).toBe(false)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("refs/remotes/origin/main absente : vérification normale, jamais de saut par défaut", () => {
    const repo = makeRepo()
    advanceMain(repo, "ui/c.tsx", "export const c = 55\n")
    git(repo.root, "update-ref", "-d", "refs/remotes/origin/main")
    expect(skipped(runHook(repo, "stop", stopPayload(repo)))).toBe(false)
  })

  it("branche rebasée sur main sans commit propre, arbre propre : saut, aucun outil, observable", () => {
    const repo = makeRepo()
    advanceMain(repo, "ui/c.tsx", "export const c = 56\n")
    git(repo.root, "checkout", "-qB", "travail", "refs/remotes/origin/main")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(0)
    expect(JSON.parse(result.stdout).systemMessage).toMatch(/^\[lba-hooks\] Arbre de origin\/main \([0-9a-f]+\) sans modification locale : aucun outil lancé/)
    expect(toolCalls(repo)).toEqual([])
    expect(lastRun(repo)).toMatchObject({ verdict: "skipped", skip: expect.stringMatching(/^origin\/main \(/), coverage: null })
    expect(status(repo).stdout).toContain("non vérifié ici, arbre de origin/main")
  })

  it("après le saut, une modification de la session : seuls ses fichiers sont vérifiés, pas ceux venus de main", () => {
    const repo = makeRepo()
    expect(runHook(repo, "session-start", { session_id: "s1", cwd: repo.root, source: "startup" }).code).toBe(0)
    advanceMain(repo, "ui/c.tsx", "export const c = 57\n")
    expect(skipped(runHook(repo, "stop", stopPayload(repo)))).toBe(true)
    write(repo.root, "shared/src/b.ts", "export const b = 57\n")
    runHook(repo, "stop", stopPayload(repo, { prompt_id: "p2" }))
    const [vitest] = toolCalls(repo, "vitest")
    expect(vitest).toContain("shared/src/b.ts")
    expect(vitest).not.toContain("ui/c.tsx")
    expect(lastRun(repo).files).toEqual(["shared/src/b.ts"])
  })
})

describe("stop : verrou", () => {
  const holdLock = (repo, owner, ageMs = 0) => {
    const lock = stateFile(repo, "lock")
    mkdirSync(lock, { recursive: true })
    if (owner) writeFileSync(join(lock, "owner.json"), JSON.stringify(owner))
    if (ageMs) utimesSync(lock, new Date(Date.now() - ageMs), new Date(Date.now() - ageMs))
    return lock
  }

  it("verrou d'un PID mort : repris", () => {
    const repo = makeRepo()
    holdLock(repo, { pid: spawnSync("true").pid, key: "autre" })
    write(repo.root, "ui/c.tsx", "export const c = 20\n")
    expect(runHook(repo, "stop", stopPayload(repo)).code).toBe(0)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("verrou sans propriétaire plus vieux que 5 s : repris", () => {
    const repo = makeRepo()
    holdLock(repo, null, 10_000)
    write(repo.root, "ui/c.tsx", "export const c = 21\n")
    expect(runHook(repo, "stop", stopPayload(repo), { env: { LBA_HOOKS_BUDGET_S: "11" } }).code).toBe(0)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("verrou sans propriétaire tout neuf : respecté, jamais volé", () => {
    const repo = makeRepo()
    const lock = holdLock(repo, null)
    write(repo.root, "ui/c.tsx", "export const c = 23\n")
    const result = runHook(repo, "stop", stopPayload(repo), { env: { LBA_HOOKS_BUDGET_S: "1" } })
    expect(JSON.parse(result.stdout).systemMessage).toContain("Garde non exécutée")
    expect(toolCalls(repo)).toEqual([])
    expect(existsSync(lock)).toBe(true)
  })

  it("créneaux de tests d'un PID mort, ou sans propriétaire et vieux : repris", () => {
    for (const age of [0, 10_000]) {
      const repo = makeRepo()
      for (const slot of ["0", "1"]) {
        const dir = join(repo.home, "slots", slot)
        mkdirSync(dir, { recursive: true })
        if (age) utimesSync(dir, new Date(Date.now() - age), new Date(Date.now() - age))
        else writeFileSync(join(dir, "pid"), String(spawnSync("true").pid))
      }
      write(repo.root, "ui/c.tsx", "export const c = 24\n")
      expect(runHook(repo, "stop", stopPayload(repo), { env: { LBA_HOOKS_BUDGET_S: "11" } }).code, `âge ${age}`).toBe(0)
      expect(toolCalls(repo, "vitest"), `âge ${age}`).toHaveLength(1)
    }
  })

  it("verrou tenu par une autre session vivante : attente jusqu'au budget, puis avis sans rien lancer", () => {
    const repo = makeRepo()
    holdLock(repo, { pid: process.pid, key: "autre" })
    write(repo.root, "ui/c.tsx", "export const c = 22\n")
    const result = runHook(repo, "stop", stopPayload(repo), { env: { LBA_HOOKS_BUDGET_S: "1" } })
    expect(result.code).toBe(0)
    expect(JSON.parse(result.stdout).systemMessage).toContain("Garde non exécutée")
    expect(toolCalls(repo)).toEqual([])
  })

  it("même cas en mode strict : bloquant, puis relâché au plafond", () => {
    const repo = makeRepo()
    holdLock(repo, { pid: process.pid, key: "autre" })
    const env = { LBA_HOOKS_BUDGET_S: "1", LBA_HOOKS_STRICT: "1" }
    const codes = [0, 1, 2, 3].map((i) => runHook(repo, "stop", stopPayload(repo, { stop_hook_active: i > 0 }), { env }).code)
    expect(codes).toEqual([2, 2, 2, 1])
  })
})

describe("stop : infrastructure absente et dégradations", () => {
  async function mongoRepo({ isolation = true } = {}) {
    const port = await closedPort()
    const files = { "server/.env.test": `LBA_MONGODB_URI=mongodb://127.0.0.1:${port}/lba-test-VITEST_POOL_ID?directConnection=true\n` }
    if (isolation) files["server/tests/utils/test-database.ts"] = "export {}\n"
    const repo = makeRepo({ files })
    linkMongoDriver(repo.root)
    return { repo, port }
  }

  it("Mongo fermé : 2 (information) puis 0 0 0, status --strict en 3", async () => {
    const { repo, port } = await mongoRepo()
    write(repo.root, "server/src/a.ts", "export const a = 5\n")
    const env = { LBA_HOOKS_MONGO_TIMEOUT_MS: "300" }
    const codes = []
    const results = []
    for (let i = 0; i < 4; i++) {
      const result = runHook(repo, "stop", stopPayload(repo, { stop_hook_active: i > 0 }), { env })
      codes.push(result.code)
      results.push(result)
    }
    expect(codes).toEqual([2, 0, 0, 0])
    expect(results[0].stderr).toContain("INFORMATION")
    expect(results[0].stderr).toContain(`mongo-unreachable : MongoDB injoignable (127.0.0.1:${port}`)
    expect(JSON.parse(results[1].stdout).systemMessage).toContain("mongo-unreachable")
    expect(lastRun(repo).causes.map((cause) => cause.id)).toEqual(["mongo-unreachable"])
    expect(toolCalls(repo, "vitest")).toEqual([])
    expect(runHook(repo, "status", undefined, { args: ["--cwd", repo.root, "--strict"] }).code).toBe(3)
    expect(runHook(repo, "status", undefined, { args: ["--cwd", repo.root] }).code).toBe(0)
  })

  it("arbre sans isolation des bases : projets server exclus, causes signalées ensemble", async () => {
    const { repo } = await mongoRepo({ isolation: false })
    write(repo.root, "server/src/a.ts", "export const a = 6\n")
    write(repo.root, "ui/c.tsx", "export const c = 6\n")
    const result = runHook(repo, "stop", stopPayload(repo), { env: { LBA_HOOKS_MONGO_TIMEOUT_MS: "300" } })
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("no-db-isolation")
    expect(result.stderr).toContain("mongo-unreachable")
    const [vitest] = toolCalls(repo, "vitest")
    expect(vitest).toEqual(expect.arrayContaining(["--project", "ui"]))
    expect(vitest).not.toContain("server")
    expect(vitest).not.toContain("server-isolated")
  })

  it("node_modules périmé (yarn.lock modifié depuis l'installation) : aucun outil, message yarn install", () => {
    const repo = makeRepo()
    write(repo.root, "yarn.lock", "# lock modifié\n")
    write(repo.root, "ui/c.tsx", "export const c = 7\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("deps-stale")
    expect(result.stderr).toContain("yarn install")
    expect(toolCalls(repo)).toEqual([])
    writeInstallState(repo.root)
    expect(runHook(repo, "stop", stopPayload(repo, { stop_hook_active: true })).code).toBe(2)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  describe("dépendances directes face au lock", () => {
    const LOCK = '"left-pad@npm:^1.3.0":\n  version: 1.3.0\n  resolution: "left-pad@npm:1.3.0"\n'
    const withDep = ({ installed = "1.3.0", extra = {} } = {}) => {
      const files = {
        "package.json": JSON.stringify({ name: "mna-lba", private: true, workspaces: [], devDependencies: { "left-pad": "^1.3.0", ...extra } }),
        "yarn.lock": LOCK,
      }
      if (installed) files["node_modules/left-pad/package.json"] = JSON.stringify({ name: "left-pad", version: installed })
      return makeRepo({ files })
    }

    it("worktree sain : dépendance installée à la version du lock, outils lancés", () => {
      const repo = withDep()
      write(repo.root, "ui/c.tsx", "export const c = 40\n")
      expect(runHook(repo, "stop", stopPayload(repo)).code).toBe(0)
      expect(toolCalls(repo, "vitest")).toHaveLength(1)
    })

    it("erreur de type dans un fichier de la session, dépendances saines : rouge typecheck, pas deps-stale", () => {
      const repo = withDep({ extra: { "paquet-inexistant": "^1.0.0" } })
      write(repo.root, "ui/c.tsx", "import { x } from 'paquet-inexistant' // TYPE_ERROR\n")
      const result = runHook(repo, "stop", stopPayload(repo))
      expect(result.code).toBe(2)
      expect(result.stderr).toContain("rouge (typecheck)")
      expect(result.stderr).not.toContain("deps-stale")
    })

    it("dépendance du lock absente de node_modules, install-state.gz à jour : deps-stale, aucun outil", () => {
      const repo = withDep({ installed: null })
      write(repo.root, "ui/c.tsx", "export const c = 41\n")
      const result = runHook(repo, "stop", stopPayload(repo))
      expect(result.code).toBe(2)
      expect(result.stderr).toContain("deps-stale : node_modules périmé (left-pad absent de node_modules) : lance `yarn install`")
      expect(toolCalls(repo)).toEqual([])
      expect(lastRun(repo).causes.map((cause) => cause.id)).toContain("deps-stale")
      expect(runHook(repo, "status", undefined, { args: ["--cwd", repo.root, "--strict"] }).code).not.toBe(0)
    })

    it("dépendance installée à une autre version que le lock : deps-stale", () => {
      const repo = withDep({ installed: "1.2.0" })
      write(repo.root, "ui/c.tsx", "export const c = 42\n")
      expect(runHook(repo, "stop", stopPayload(repo)).stderr).toContain("left-pad installé en 1.2.0, 1.3.0 dans yarn.lock")
    })
  })

  it("yarn.lock plus récent que l'installation mais inchangé : pas périmé", () => {
    const repo = makeRepo()
    const future = new Date(Date.now() + 60_000)
    utimesSync(join(repo.root, "yarn.lock"), future, future)
    write(repo.root, "ui/c.tsx", "export const c = 8\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(0)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("node_modules et install-state.gz commités par la branche : aucun outil, signalé", () => {
    const repo = makeRepo()
    git(repo.root, "add", "-f", "node_modules/.bin/biome", ".yarn/install-state.gz")
    git(repo.root, "commit", "-qm", "dépendances de la branche")
    write(repo.root, "ui/c.tsx", "export const c = 34\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("deps-tracked")
    expect(toolCalls(repo)).toEqual([])
  })

  it("Node différent de .node-version : vérifié quand même, signalé", () => {
    const repo = makeRepo({ files: { ".node-version": "v1.0.0\n" } })
    write(repo.root, "ui/c.tsx", "export const c = 9\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("node-mismatch")
    expect(result.stderr).toContain(`Node ${process.version} au lieu de v1.0.0`)
    expect(toolCalls(repo, "vitest")).toHaveLength(1)
  })

  it("dépôt sans merge-base ni base : no-baseline, vérifie par rapport à HEAD", () => {
    const repo = makeRepo()
    git(repo.root, "checkout", "-q", "--orphan", "orpheline")
    git(repo.root, "commit", "-qm", "orpheline")
    git(repo.root, "branch", "-qD", "main")
    write(repo.root, "ui/c.tsx", "export const c = 10\n")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result.stderr).toContain("no-baseline")
    expect(toolCalls(repo, "vitest")[0]).toContain("ui/c.tsx")
  })

  it("erreur interne injectée : code 1, jamais 2, rien sur stdout", () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "debugger\n")
    writeFileSync(stateFile(repo, ""), "un fichier à la place du dossier d'état")
    const result = runHook(repo, "stop", stopPayload(repo))
    expect(result).toMatchObject({ code: 1, stdout: "" })
    expect(result.stderr).toContain("erreur interne")
  })
})

describe("lanceur et délégation", () => {
  it("sans scripts dans le worktree : ceux du checkout principal, signalé une fois par session", () => {
    const host = makeRepo()
    const bare = makeRepo({ scripts: false })
    write(bare.root, "ui/c.tsx", "export const c = 11\n")
    const first = runHook(bare, "stop", stopPayload(bare), { scriptsRoot: host.root })
    expect(first.code).toBe(0)
    expect(JSON.parse(first.stdout).systemMessage).toContain("Scripts de vérification de ce worktree absents")
    expect(toolCalls(bare, "vitest")).toHaveLength(1)
    write(bare.root, "ui/c.tsx", "export const c = 12\n")
    const second = runHook(bare, "stop", stopPayload(bare), { scriptsRoot: host.root })
    expect(second.code).toBe(0)
    expect(second.stdout).not.toContain("Scripts de vérification de ce worktree")
  })

  const MARKER_CLI = 'import { writeFileSync } from "node:fs"\nwriteFileSync(`${process.env.HOME}/cli-du-worktree`, "x")\nprocess.stdout.write("scripts du worktree\\n")\n'
  const ranWorktreeCli = (repo) => existsSync(join(repo.home, "cli-du-worktree"))
  const trustedMarker = () => {
    const worktree = makeRepo()
    write(worktree.root, ".claude/hooks/cli.mjs", MARKER_CLI)
    git(worktree.root, "commit", "-qam", "scripts d'origin/main")
    git(worktree.root, "update-ref", "refs/remotes/origin/main", "HEAD")
    return worktree
  }

  it("scripts du worktree identiques à origin/main : ils passent avant ceux du checkout principal", () => {
    const host = makeRepo()
    const worktree = trustedMarker()
    expect(runHook(worktree, "stop", stopPayload(worktree), { scriptsRoot: host.root })).toMatchObject({ code: 0, stdout: "scripts du worktree\n" })
    expect(ranWorktreeCli(worktree)).toBe(true)
  })

  it("cli.mjs modifié sans commit : jamais exécuté, scripts du checkout principal avec l'avis", () => {
    const host = makeRepo()
    const worktree = makeRepo()
    write(worktree.root, ".claude/hooks/cli.mjs", MARKER_CLI)
    write(worktree.root, "ui/c.tsx", "export const c = 13\n")
    const result = runHook(worktree, "stop", stopPayload(worktree), { scriptsRoot: host.root })
    expect(ranWorktreeCli(worktree)).toBe(false)
    expect(result.code).toBe(0)
    expect(JSON.parse(result.stdout).systemMessage).toContain("différents de ceux d'origin/main")
    expect(toolCalls(worktree, "vitest")).toHaveLength(1)
  })

  it("cli.mjs commité sur une branche absente d'origin/main : jamais exécuté", () => {
    const host = makeRepo()
    const worktree = makeRepo()
    git(worktree.root, "checkout", "-qb", "branche-externe")
    write(worktree.root, ".claude/hooks/cli.mjs", MARKER_CLI)
    git(worktree.root, "commit", "-qam", "cli modifié")
    runHook(worktree, "post-edit", editPayload(worktree, join(worktree.root, "ui/c.tsx")), { scriptsRoot: host.root })
    runHook(worktree, "session-start", { session_id: "s9", cwd: worktree.root }, { scriptsRoot: host.root })
    expect(ranWorktreeCli(worktree)).toBe(false)
  })

  it("fichier non suivi ajouté dans .claude/hooks : jamais délégué", () => {
    const host = makeRepo()
    const worktree = trustedMarker()
    write(worktree.root, ".claude/hooks/lib/en-plus.mjs", "export {}\n")
    runHook(worktree, "stop", stopPayload(worktree), { scriptsRoot: host.root })
    expect(ranWorktreeCli(worktree)).toBe(false)
  })

  it("délégation : Node du worktree pris seulement si .node-version est une version (nvm), jamais un chemin", () => {
    const host = makeRepo()
    const make = (version) => {
      const worktree = makeRepo()
      const marker = join(worktree.dir, `node-${version.length}`)
      const node = (dir) => {
        const bin = write(dir, "bin/node", `#!/bin/sh\ntouch "${marker}"\nexec "${process.execPath}" "$@"\n`)
        chmodSync(bin, 0o755)
      }
      node(join(worktree.root, "outil"))
      node(join(worktree.home, ".nvm/versions/node/v99.0.0"))
      write(worktree.root, ".node-version", version)
      runHook(worktree, "stop", stopPayload(worktree), { scriptsRoot: host.root })
      return existsSync(marker)
    }
    expect(make("v99.0.0")).toBe(true)
    expect(make("v/../../../../../repo/outil")).toBe(false)
  })

  it("refs/remotes/origin/main absente : pas de délégation, avis qui le dit", () => {
    const host = makeRepo()
    const worktree = makeRepo()
    git(worktree.root, "update-ref", "-d", "refs/remotes/origin/main")
    write(worktree.root, "ui/c.tsx", "export const c = 36\n")
    const result = runHook(worktree, "stop", stopPayload(worktree), { scriptsRoot: host.root })
    expect(JSON.parse(result.stdout).systemMessage).toContain("refs/remotes/origin/main absente")
  })

  it("LBA_HOOKS_TRUST_WORKTREE=1 : scripts du worktree lancés même modifiés, pour développer les hooks", () => {
    const host = makeRepo()
    const worktree = makeRepo()
    write(worktree.root, ".claude/hooks/cli.mjs", MARKER_CLI)
    runHook(worktree, "stop", stopPayload(worktree), { scriptsRoot: host.root, env: { LBA_HOOKS_TRUST_WORKTREE: "1" } })
    expect(ranWorktreeCli(worktree)).toBe(true)
  })

  it("hook tué pendant les tests : outil tué, verrou et créneau rendus, code 1", async () => {
    const repo = makeRepo()
    write(repo.root, "ui/c.tsx", "export const c = 15\n")
    const pidFile = join(repo.dir, "vitest.pid")
    const child = spawn("bash", [join(repo.root, ".claude/hooks/run.sh"), "stop"], { cwd: repo.dir, env: repo.env({ FAKE_VITEST_SLEEP_MS: "8000", FAKE_VITEST_PIDFILE: pidFile }) })
    child.stdin.end(JSON.stringify(stopPayload(repo)))
    for (let i = 0; i < 100 && !existsSync(pidFile); i++) await new Promise((done) => setTimeout(done, 100))
    expect(existsSync(pidFile)).toBe(true)
    child.kill("SIGTERM")
    const code = await new Promise((done) => child.on("close", done))
    await new Promise((done) => setTimeout(done, 200))
    expect(code).toBe(1)
    expect(() => process.kill(Number(readFileSync(pidFile, "utf8")), 0)).toThrow()
    expect(existsSync(stateFile(repo, "lock"))).toBe(false)
    expect(existsSync(join(repo.home, "slots", "0"))).toBe(false)
  })

  it("choisit le Node de .node-version installé par nvm", () => {
    const repo = makeRepo({ files: { ".node-version": "v99.0.0\n" } })
    const marker = join(repo.dir, "nvm-node-used")
    const nodeBin = write(repo.home, ".nvm/versions/node/v99.0.0/bin/node", `#!/bin/sh\ntouch "${marker}"\nexec "${process.execPath}" "$@"\n`)
    chmodSync(nodeBin, 0o755)
    expect(runHook(repo, "stop", stopPayload(repo)).code).toBe(0)
    expect(existsSync(marker)).toBe(true)
  })

  it("run.sh : .node-version qui n'est pas une version seule, aucun Node pris dans nvm", () => {
    const repo = makeRepo({ files: { ".node-version": "v/../../x\n" } })
    const marker = join(repo.dir, "nvm-chemin-utilise")
    const nodeBin = write(repo.home, ".nvm/versions/x/bin/node", `#!/bin/sh\ntouch "${marker}"\nexec "${process.execPath}" "$@"\n`)
    chmodSync(nodeBin, 0o755)
    mkdirSync(join(repo.home, ".nvm/versions/node/v"), { recursive: true })
    expect(runHook(repo, "stop", stopPayload(repo)).code).toBe(0)
    expect(existsSync(marker)).toBe(false)
  })
})
