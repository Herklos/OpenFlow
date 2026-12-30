// What an agent may do with the project. `access: read`: what git sees of a checkout, before and after.
// `access: { files }`: the files it can read, worked out when the attempt starts.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs"
import { isAbsolute, join, relative, sep } from "node:path"
import { gitBin, gitEnv } from "../../../root.ts"
import { at, knownKeys, type Reader } from "../../def/check.ts"
import { evaluate } from "../../def/expr-eval.ts"
import { checkTemplate } from "../../def/refs.ts"
import type { NodeContext } from "../../def/nodes.ts"
import { segments } from "../../def/template.ts"
import type { Access, AgentRequest, Json } from "../../types.ts"
import { findFiles, literal } from "../artifacts/glob.ts"
import { textOf, type Scope } from "../scope.ts"

export type Snapshot = { head: string; files: Map<string, string> }

/** The engine's own files, which it writes while the node runs; records too, written by other nodes and by people. In a project that has OpenBoard, also its log. */
const RUNTIME = /(^|\/)(\.flows\/(runs\/|inbox\/|records\/|state\/|\.lock)|\.board\/log\/)/

function git(cwd: string, args: string[]) {
  return spawnSync(gitBin(), ["--no-optional-locks", ...args], { cwd, encoding: "utf8", env: gitEnv(), timeout: 60_000, maxBuffer: 64 * 1024 * 1024 })
}

function content(path: string): string {
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) return `link ${readlinkSync(path)}`
    return stat.isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : "dir"
  } catch { return "gone" }
}

/** Throws outside a git repository. */
export function snapshot(cwd: string): Snapshot {
  const top = git(cwd, ["rev-parse", "--show-toplevel"])
  if (top.status !== 0) throw new Error(`access: read needs a git repository, and ${cwd} is not in one`)
  const status = git(cwd, ["status", "--porcelain=v1", "-z", "-uall"])
  if (status.status !== 0) throw new Error(`access: read cannot read the tree: ${(status.stderr || status.error?.message || "").trim().slice(0, 300)}`)
  const head = `${git(cwd, ["symbolic-ref", "--quiet", "HEAD"]).stdout.trim()} ${git(cwd, ["rev-parse", "--verify", "--quiet", "HEAD"]).stdout.trim()}`
  const files = new Map<string, string>()
  const fields = status.stdout.split("\0")
  for (let i = 0; i < fields.length; i++) {
    const code = fields[i]!.slice(0, 2)
    const path = fields[i]!.slice(3)
    if (!path) continue
    // A rename or copy is followed by the path it came from.
    const from = /[RC]/.test(code) ? fields[++i] : undefined
    if (!RUNTIME.test(path)) files.set(path, `${code} ${from ?? ""} ${content(join(top.stdout.trim(), path))}`)
  }
  return { head, files }
}

/** The paths that differ, and HEAD when it moved. */
export function changes(before: Snapshot, after: Snapshot): string[] {
  const paths = new Set([...before.files.keys(), ...after.files.keys()])
  const changed = [...paths].filter((p) => before.files.get(p) !== after.files.get(p)).sort()
  return before.head === after.head ? changed : ["HEAD", ...changed]
}

/** Rules for the provider: files, folders with all below them, and links inside those, which stay shut. */
export type Reads = NonNullable<AgentRequest["reads"]>

const SECRETS = ".flows/secrets.env"
/** Each file is a permission rule, and the prompt names it. */
const FILES_MAX = 500
const WALK_MAX = 100_000
const GLOB = /[*?[\]{}]/
const WILD = /[*?]/

/** Why a written or rendered entry cannot name files of the project. */
function entryProblem(entry: string): string | undefined {
  if (entry.startsWith("/") || entry.startsWith("~") || /^[A-Za-z]:/.test(entry)) return "must be a path inside the project, not an absolute one"
  if (entry.includes("\\")) return "use / between folders"
  if (entry.split("/").includes("..")) return "must not leave the project with .."
  if (entry.replace(/^(\.\/)+/, "") === SECRETS) return "holds the keys of the project, which no agent reads"
}

export function parseAccess(ctx: NodeContext, reader: Reader, provider: string, item: boolean): Access | undefined {
  const raw = reader.get("access")
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return reader.oneOf("access", ["write", "read", "none"] as const)
  const path = at(reader.path, "access")
  knownKeys(ctx.problems, path, raw, ["files"])
  const files = raw.files
  if (!Array.isArray(files) || !files.length || !files.every((f) => typeof f === "string" && f.trim())) {
    ctx.problems.error(at(path, "files"), "must be a list of paths, globs or folders ending in /**")
    return { files: [] }
  }
  const list = files as string[]
  list.forEach((entry, i) => {
    checkTemplate(ctx, at(path, `files.${i}`), entry, { item })
    const problem = entryProblem(entry.replace(/\{\{.*?\}\}/g, "x"))
    if (problem) ctx.problems.error(at(path, `files.${i}`), problem)
  })
  if (ctx.config.providers[provider]?.type === "command") {
    ctx.problems.error(path, `provider "${provider}" is a command, which cannot be held to a list of files: use an opencode provider, or access: none or read`)
  }
  return { files: list }
}

type Entry = { path: string; glob: string; folder: boolean }

/** A value written into an entry is a name, never a pattern: `glob` has it escaped. */
function render(source: string, scope: Scope): Entry[] {
  const parts = segments(source)
  const only = parts.length === 1 && "expr" in parts[0]! ? evaluate(parts[0].expr, scope) : undefined
  if (parts.length === 1 && "expr" in parts[0]!) return names(only ?? null).map((path) => ({ path, glob: literal(path), folder: false }))
  let path = "", glob = ""
  for (const part of parts) {
    const value = "expr" in part ? textOf(evaluate(part.expr, scope)) : part.text
    // An empty value leaves the whole entry out: what is left of it would name something else.
    if (!value) return []
    path += value
    glob += "expr" in part ? literal(value) : value
  }
  const last = parts.at(-1)!
  const folder = "text" in last && last.text.endsWith("/**")
  return [{ path: folder ? path.slice(0, -3) : path, glob, folder }]
}

function names(value: Json): string[] {
  if (value === null || value === "") return []
  if (Array.isArray(value)) return value.flatMap(names)
  if (typeof value === "string") return [value]
  if (typeof value === "object" && typeof value.path === "string") return names(value.path)
  throw new Error(`access.files names files: got ${JSON.stringify(value).slice(0, 80)}`)
}

/** What the entries of `access.files` name now, under `cwd`. Nothing reached through a link is among it. */
export function readable(cwd: string, scope: Scope, entries: string[]): { reads: Reads; left: string[] } {
  const top = realpathSync(cwd)
  const files = new Set<string>(), folders = new Set<string>(), shut = new Set<string>(), left: string[] = []
  const stat = (rel: string) => { try { return lstatSync(join(top, rel)) } catch { return undefined } }
  const direct = (rel: string) => { try { return realpathSync(join(top, rel)) === join(top, rel) } catch { return false } }
  const add = (rel: string) => {
    if (rel.toLowerCase() === SECRETS) return
    if (WILD.test(rel)) left.push(`${rel}: a name with * or ? cannot be given alone`)
    else if (!direct(rel)) left.push(`${rel}: it is reached through a link`)
    else files.add(rel)
  }
  const links = (folder: string) => {
    let seen = 0
    const walk = (rel: string) => {
      for (const entry of readdirSync(join(top, rel), { withFileTypes: true })) {
        if (++seen > WALK_MAX) throw new Error(`access.files: "${folder}" holds more than ${WALK_MAX} files: name a narrower folder`)
        const path = `${rel}/${entry.name}`
        if (entry.isSymbolicLink()) shut.add(path)
        else if (entry.isDirectory()) walk(path)
      }
    }
    walk(folder)
  }
  for (const source of entries) {
    for (const entry of render(source, scope)) {
      let path = entry.path
      if (isAbsolute(path)) {
        // An earlier step may give a whole path: it has to lie in the project.
        const inside = relative(path.startsWith(top + sep) ? top : cwd, path)
        if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) throw new Error(`access.files: ${path} is not inside the project`)
        path = inside.split(sep).join("/")
      }
      path = path.replace(/^(\.\/)+/, "").replace(/\/+$/, "")
      const problem = entryProblem(path)
      if (problem) throw new Error(`access.files: "${path}" ${problem}`)
      const found = stat(path)
      if (entry.folder) {
        if (found && !direct(path)) left.push(`${path}/**: it is reached through a link`)
        else if (!found?.isDirectory()) left.push(`${path}/**: there is no such folder`)
        else if (WILD.test(path) || path === ".") left.push(`${path}/**: name one folder of the project`)
        else { folders.add(path); links(path) }
      } else if (found?.isDirectory()) left.push(`${path}: a folder is named with /** after it`)
      else if (found) add(path)
      else if (GLOB.test(entry.glob)) {
        const matched = findFiles(top, entry.glob.replace(/^(\.\/)+/, ""))
        matched.files.forEach(add)
        for (const link of matched.links) left.push(`${link}: it is a link`)
        if (!matched.files.length) left.push(`${path}: no file matches`)
      } else left.push(`${path}: there is no such file`)
      if (files.size > FILES_MAX) throw new Error(`access.files names more than ${FILES_MAX} files: name their folder with /** instead`)
    }
  }
  return { reads: { files: [...files].sort(), folders: [...folders].sort(), shut: [...shut].sort() }, left }
}

/** What the prompt says about it: without a search tool, the agent has to be told the names. */
export function readNote({ files, folders }: Reads): string {
  const lines = [...files.map((f) => `- ${f}`), ...folders.map((f) => `- ${f}/ (every file in it: read the folder to see their names)`)]
  return `You can read these files of the project with the read tool, and nothing else. You have no shell, no search and no other tool.\n\n${lines.join("\n")}`
}
