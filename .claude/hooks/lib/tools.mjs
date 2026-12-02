import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { closeSync, existsSync, openSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { deserialize } from "node:v8"
import { gunzipSync } from "node:zlib"

import { trackedDeps } from "./repo.mjs"
import { onAbort } from "./state.mjs"

export function binPath(root, name) {
  return join(root, "node_modules", ".bin", name)
}

/** Les binaires de node_modules/.bin démarrent par `env node` : le Node du hook passe en tête du PATH. */
export function toolEnv(extra = {}) {
  return { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}`, FORCE_COLOR: "0", NO_COLOR: "1", ...extra }
}

/**
 * Lance un outil dans son propre groupe de processus, tué en entier au délai.
 * @returns {Promise<{code: number | null, signal: string | null, timedOut: boolean, stdout: string, error?: Error}>}
 */
export function runTool(cmd, args, { cwd, timeoutMs, logFile, captureStdout = false, env = toolEnv() }) {
  return new Promise((resolvePromise) => {
    const log = logFile ? openSync(logFile, "a") : "ignore"
    let child
    try {
      child = spawn(cmd, args, { cwd, env, detached: true, stdio: ["ignore", captureStdout ? "pipe" : log, log] })
    } catch (error) {
      if (logFile) closeSync(log)
      resolvePromise({ code: null, signal: null, timedOut: false, stdout: "", error })
      return
    }
    const chunks = []
    child.stdout?.on("data", (chunk) => chunks.push(chunk))
    let timedOut = false
    const kill = (signal) => {
      try {
        process.kill(-child.pid, signal)
      } catch {
        // groupe déjà terminé
      }
    }
    const forget = onAbort(() => kill("SIGKILL"))
    const timer = setTimeout(() => {
      timedOut = true
      kill("SIGTERM")
      setTimeout(() => kill("SIGKILL"), 2_000).unref()
    }, timeoutMs)
    child.on("error", (error) => {
      forget()
      clearTimeout(timer)
      if (logFile) closeSync(log)
      resolvePromise({ code: null, signal: null, timedOut, stdout: "", error })
    })
    child.on("close", (code, signal) => {
      forget()
      clearTimeout(timer)
      if (logFile) closeSync(log)
      resolvePromise({ code, signal, timedOut, stdout: Buffer.concat(chunks).toString("utf8") })
    })
  })
}

/** Rapport `--reporter=json` de Biome : `summary.errors` fait foi (un fichier absent y produit un diagnostic sans erreur comptée). */
export function parseBiomeReport(stdout) {
  const start = stdout.indexOf("{")
  if (start < 0) throw new Error("rapport Biome illisible")
  const report = JSON.parse(stdout.slice(start))
  if (typeof report?.summary?.errors !== "number") throw new Error("rapport Biome sans summary.errors")
  return { summary: report.summary, diagnostics: report.diagnostics ?? [] }
}

export function biomeFileCount(summary) {
  return (summary.changed ?? 0) + (summary.unchanged ?? 0)
}

export function parseTscErrors(text) {
  return text.split("\n").filter((line) => /\(\d+,\d+\): error TS\d+/.test(line) || /^error TS\d+/.test(line))
}

export function parseVitestReport(json) {
  const results = json.testResults ?? []
  const failures = []
  for (const file of results) {
    const failed = (file.assertionResults ?? []).filter((test) => test.status === "failed")
    for (const test of failed) failures.push({ file: file.name, title: test.fullName ?? test.title, message: (test.failureMessages ?? [])[0] ?? "" })
    if (file.status === "failed" && !failed.length) failures.push({ file: file.name, title: "(fichier)", message: file.message ?? "" })
  }
  return { files: results.length, failedFiles: results.filter((file) => file.status === "failed").length, failures, success: json.success !== false }
}

export function readEnvFiles(paths) {
  const values = {}
  for (const path of paths) {
    let text
    try {
      text = readFileSync(path, "utf8")
    } catch {
      continue
    }
    for (const line of text.split("\n")) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
      if (!match) continue
      values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2")
    }
  }
  return values
}

/** URI Mongo des tests (server/.env.test, surchargé par .env.test.local comme loadEnvForTests), hôte affichable sans identifiants. */
export function testMongoTarget(root) {
  const env = readEnvFiles([join(root, "server/.env.test"), join(root, "server/.env.test.local")])
  const uri = env.LBA_MONGODB_URI?.replace("VITEST_POOL_ID", "")
  if (!uri) return null
  let host = "?"
  try {
    host = new URL(uri).host
  } catch {
    // URI non analysable : l'hôte reste « ? »
  }
  return { uri, host }
}

export async function probeMongo(root, timeoutMs) {
  const target = testMongoTarget(root)
  if (!target) return { ok: false, detail: "LBA_MONGODB_URI absent de server/.env.test" }
  let MongoClient
  try {
    ;({ MongoClient } = createRequire(join(root, "server", "package.json"))("mongodb"))
  } catch {
    return { ok: false, detail: `${target.host}, driver mongodb introuvable` }
  }
  const client = new MongoClient(target.uri, { serverSelectionTimeoutMS: timeoutMs, connectTimeoutMS: timeoutMs, socketTimeoutMS: timeoutMs })
  try {
    await client.db("admin").command({ ping: 1 })
    return { ok: true, detail: target.host }
  } catch (error) {
    return { ok: false, detail: `${target.host}, ${String(error?.message ?? error).split("\n")[0]}` }
  } finally {
    await client.close(true).catch(() => undefined)
  }
}

/**
 * Fraîcheur de node_modules. Yarn ne réécrit ni .yarn-state.yml ni install-state.gz quand rien ne change : une comparaison de
 * dates resterait « périmée » après un checkout qui touche yarn.lock. On compare le lockFileChecksum que Yarn mémorise
 * (sha512 de "1" + yarn.lock dans Yarn 3, cf. contracts.test.mjs) au yarn.lock courant. Ce checksum ne prouve pas
 * l'installation : tout `yarn run` le réécrit (restoreInstallState puis applyLightResolution) sans toucher à node_modules.
 * D'où le second contrôle, les dépendances directes des workspaces présentes à la version du lock (cf. missingDirectDeps).
 * @returns {{status: "fresh" | "stale" | "missing" | "tracked", detail?: string}}
 */
export function depsState(root) {
  const tracked = trackedDeps(root)
  if (tracked.length) return { status: "tracked", detail: tracked.slice(0, 3).join(", ") }
  if (!existsSync(join(root, "node_modules"))) return { status: "missing" }
  let lock
  try {
    lock = readFileSync(join(root, "yarn.lock"), "utf8")
  } catch {
    return { status: "fresh" }
  }
  let state
  try {
    state = deserialize(gunzipSync(readFileSync(join(root, ".yarn", "install-state.gz"))))
  } catch {
    return { status: "stale", detail: ".yarn/install-state.gz absent ou illisible" }
  }
  if (state?.lockFileChecksum !== lockfileChecksum(lock)) return { status: "stale", detail: "yarn.lock modifié depuis le dernier yarn install" }
  const missing = missingDirectDeps(root, lock)
  return missing.length ? { status: "stale", detail: missing.slice(0, 3).join(", ") } : { status: "fresh" }
}

/** Version fixée par yarn.lock pour chaque descripteur (`nom@npm:plage`). */
export function lockVersions(lock) {
  const versions = new Map()
  for (const block of lock.split(/\n\n/)) {
    const head = block.match(/^"?(.+?)"?:$/m)
    const version = block.match(/^ {2}version: (.+)$/m)
    if (!head || !version) continue
    for (const descriptor of head[1].split(", ")) versions.set(descriptor.replace(/^"|"$/g, ""), version[1])
  }
  return versions
}

/**
 * Dépendances directes des workspaces (package.json["workspaces"]), avec la version que fixe le lock (`wanted`, null pour un
 * descripteur absent du lock, comme un paquet patché par `resolutions`) et celle installée (`installed`, null si absente).
 */
export function directDeps(root, lock = readFileSync(join(root, "yarn.lock"), "utf8")) {
  const versions = lockVersions(lock)
  const manifest = (dir) => JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8"))
  const deps = []
  for (const workspace of [".", ...(manifest(".").workspaces ?? [])]) {
    const { dependencies = {}, devDependencies = {} } = manifest(workspace)
    for (const [name, range] of Object.entries({ ...dependencies, ...devDependencies })) {
      if (/^(workspace|link|file|portal):/.test(range)) continue
      const path = [join(root, workspace, "node_modules", name, "package.json"), join(root, "node_modules", name, "package.json")].find((candidate) => existsSync(candidate))
      deps.push({
        workspace,
        name,
        range,
        wanted: versions.get(`${name}@${range.includes(":") ? range : `npm:${range}`}`) ?? null,
        installed: path ? JSON.parse(readFileSync(path, "utf8")).version : null,
      })
    }
  }
  return deps
}

/** Dépendances directes jugées (présentes dans le lock) mais absentes de node_modules ou à une autre version. */
export function missingDirectDeps(root, lock) {
  return directDeps(root, lock)
    .filter((dep) => dep.wanted && dep.installed !== dep.wanted)
    .map((dep) => (dep.installed ? `${dep.name} installé en ${dep.installed}, ${dep.wanted} dans yarn.lock` : `${dep.name} absent de node_modules`))
}

export function lockfileChecksum(content) {
  return createHash("sha512").update(`1${content}`).digest("hex")
}

export function expectedNode(root) {
  try {
    // Version seule : le fichier vient de la branche et sert à composer un chemin d'exécutable.
    const raw = readFileSync(join(root, ".node-version"), "utf8").trim()
    return /^v?\d+\.\d+\.\d+$/.test(raw) ? (raw.startsWith("v") ? raw : `v${raw}`) : null
  } catch {
    return null
  }
}

/** Node de .node-version s'il est installé par nvm. */
export function pickNode(root) {
  const version = expectedNode(root)
  if (!version) return null
  if (version === process.version) return process.execPath
  const candidate = join(process.env.HOME || homedir(), ".nvm", "versions", "node", version, "bin", "node")
  return existsSync(candidate) ? candidate : null
}
