// The private copy a dry run works in, and what changed in it. It is removed when the run ends.
import { spawnSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { ensureMap, ensureSeq, edit, root as top } from "../../../apps/openflow/src/edit/model/doc.ts"
import { gitBin, gitEnv } from "../../root.ts"
import { privatePaths, secretsPath } from "../connect/secrets.ts"
import { equal } from "../def/expr-eval.ts"
import { Ledger } from "../limits/ledger.ts"
import { recordSpent } from "../limits/spent.ts"
import { loadKinds } from "../records/kinds.ts"
import { listRecords, type StoredRecord } from "../records/store.ts"
import { repositoryPath, repositoryProblem } from "../run/exec/worktree.ts"
import { scratch } from "../testing/scratch.ts"
import type { FlowsConfig, Json } from "../types.ts"
import type { FileChange, RecordChange } from "./types.ts"

/** What a run reads of the state of the project; the rest belongs to its host. */
const STATE = ["flows", "knowledge", "catalog.json"]

export type Copy = { root: string; space: string; remove: () => void }

/** Links that lead out of the project: those of `.flows/` become copies, as the engine writes there; the others stay readable. */
function settleLinks(project: string, root: string): void {
  const real = realpathSync(project)
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      const name = relative(root, path)
      if (entry.name === "node_modules" || name === ".git") continue
      if (entry.isDirectory()) { walk(path); continue }
      if (!entry.isSymbolicLink()) continue
      let target: string
      try { target = realpathSync(join(project, name)) } catch { continue }
      if (target === real || target.startsWith(real + sep)) continue
      rmSync(path)
      if (name === ".flows" || name.startsWith(".flows" + sep)) cpSync(target, path, { recursive: true, dereference: true })
      else symlinkSync(target, path)
    }
  }
  walk(root)
}

/** The other repositories of the config, with their branches: a dry run makes its worktrees there. One that cannot be read is left out, and its step says so. */
function copyRepositories(project: string, space: string, config: FlowsConfig): [string, string][] {
  return Object.entries(config.repositories ?? {}).map(([name, { path }]) => {
    const from = repositoryPath(project, path)
    const to = join(space, "repositories", name)
    if (repositoryProblem(from)) return [name, from]
    mkdirSync(dirname(to), { recursive: true })
    const git = (cwd: string, args: string[]) => {
      const done = spawnSync(gitBin(), args, { cwd, encoding: "utf8", env: gitEnv(), timeout: 60_000 })
      if (done.status !== 0) throw new Error(`the copy of the repository "${name}" failed: ${(done.stderr || done.error?.message || "").trim()}`)
    }
    git(space, ["clone", "-q", "--shared", from, to])
    git(to, ["fetch", "-q", "--update-head-ok", "origin", "+refs/heads/*:refs/heads/*", "+refs/remotes/*:refs/remotes/*"])
    git(to, ["remote", "remove", "origin"])
    return [name, to]
  })
}

export function copyProject(project: string, config: FlowsConfig): Copy {
  const made = scratch(project, true, config.base_branch ?? "main", existsSync(join(project, ".git")))
  try {
    const root = realpathSync(made.root)
    const flows = join(root, ".flows")
    settleLinks(project, root)
    for (const name of ["runs", "inbox", "state", ".lock"]) rmSync(join(flows, name), { recursive: true, force: true })
    mkdirSync(join(flows, "state"), { recursive: true })
    for (const name of ["records", "secrets.env", ...STATE.map((one) => join("state", one))]) {
      const from = join(project, ".flows", name)
      if (existsSync(from)) cpSync(realpathSync(from), join(flows, name), { recursive: true, dereference: true, force: true })
    }
    if (existsSync(secretsPath(root))) chmodSync(secretsPath(root), 0o600)
    // The secrets of the project itself stay as unreadable as those of the copy.
    const file = join(flows, "config.yaml")
    writeFileSync(file, edit(existsSync(file) ? readFileSync(file, "utf8") : "version: 1\n", (doc) => {
      const denied = ensureSeq(doc, ensureMap(doc, top(doc), "sandbox"), "deny_read")
      for (const path of privatePaths(project)) denied.add(path)
      for (const [name, path] of copyRepositories(project, dirname(root), config)) ensureMap(doc, ensureMap(doc, top(doc), "repositories"), name).set("path", path)
    }))
    // The server of a dry run is handed what it needs: an installed plugin of an older version would wrap commands twice.
    const plugin = join(root, ".opencode", "plugins", "openflow.js")
    if (existsSync(plugin)) { rmSync(plugin); writeFileSync(plugin, 'export default { id: "openflow", setup() {} }\n') }
    // Caps count what the project has spent today.
    for (const entry of new Ledger(project).entries()) recordSpent(root, { ...entry, ts: entry.ts ?? new Date().toISOString() })
    return { root, space: dirname(root), remove: made.remove }
  } catch (e) {
    made.remove()
    throw e
  }
}

export type Before = { records: Map<string, StoredRecord>; files: Map<string, string>; branches: Map<string, string> }

const recordsOf = (root: string) => {
  const kinds = loadKinds(root)
  return new Map(kinds.filter((k) => k.def).flatMap((k) => listRecords(root, k.name, kinds).records.map((r): [string, StoredRecord] => [`${k.name}/${r.id}`, r])))
}

const OWN = [".git", join(".flows", "runs"), join(".flows", "state"), join(".flows", "records"), join(".flows", "inbox"), join(".flows", ".lock")]

function filesOf(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      const name = relative(root, path)
      if (OWN.includes(name) || entry.name === "node_modules") continue
      if (entry.isDirectory()) walk(path)
      else try {
        const stat = lstatSync(path)
        out.set(name, `${stat.size}:${stat.mtimeMs}:${stat.ino}`)
      } catch { /* gone meanwhile */ }
    }
  }
  walk(root)
  return out
}

function branchesOf(root: string): Map<string, string> {
  if (!existsSync(join(root, ".git"))) return new Map()
  const done = spawnSync(gitBin(), ["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads", "refs/tags"], { cwd: root, encoding: "utf8", env: gitEnv(), timeout: 60_000 })
  return new Map((done.stdout ?? "").split("\n").filter(Boolean).map((line) => line.split(" ") as [string, string]))
}

export const look = (root: string): Before => ({ records: recordsOf(root), files: filesOf(root), branches: branchesOf(root) })

function compared(before: Map<string, string>, after: Map<string, string>): FileChange[] {
  const out: FileChange[] = []
  for (const [path, was] of after) if (before.get(path) !== was) out.push({ path, change: before.has(path) ? "update" : "create" })
  for (const path of before.keys()) if (!after.has(path)) out.push({ path, change: "delete" })
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

const plain = (r: StoredRecord): Record<string, Json> => ({ title: r.title, status: r.status, ...r.fields, body: r.body })

function changedRecords(before: Map<string, StoredRecord>, after: Map<string, StoredRecord>): RecordChange[] {
  const out: RecordChange[] = []
  for (const [key, now] of after) {
    const was = before.get(key)
    const [old, next] = [was ? plain(was) : {}, plain(now)] as [Record<string, Json>, Record<string, Json>]
    const fields: RecordChange["fields"] = {}
    for (const name of new Set([...Object.keys(old), ...Object.keys(next)])) {
      const [from, to] = [old[name] ?? null, next[name] ?? null]
      if (!equal(from, to) && !(from === null && to === "") && (was || name !== "title")) fields[name] = { ...(from === null ? {} : { from }), to }
    }
    if (!was || Object.keys(fields).length) out.push({ kind: now.kind, id: now.id, change: was ? "update" : "create", title: now.title, fields })
  }
  for (const [key, was] of before) if (!after.has(key)) out.push({ kind: was.kind, id: was.id, change: "delete", title: was.title, fields: {} })
  return out
}

export function changes(root: string, before: Before): { records: RecordChange[]; files: FileChange[]; branches: FileChange[] } {
  const now = look(root)
  return { records: changedRecords(before.records, now.records), files: compared(before.files, now.files), branches: compared(before.branches, now.branches) }
}

/** Models were asked for real: what they cost counts for the day of the project. */
export function passCosts(copy: string, project: string, config: FlowsConfig, runs: string[]): number {
  const ledger = new Ledger(copy)
  const day = ledger.day()
  let total = 0
  for (const id of runs) for (const entry of day.runs.get(id)?.entries ?? []) {
    if (entry.cost === undefined && config.providers[entry.adapter]?.type === "mock") continue
    recordSpent(project, { ...entry, ts: entry.ts ?? new Date().toISOString() })
    total += entry.cost ?? 0
  }
  return total
}
