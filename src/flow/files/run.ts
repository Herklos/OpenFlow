// `file` nodes. The host runs them itself, at once. What an append or a move is about to do is noted in the node's
// folder first, so that a node run again after a crash does not do it twice.
import { isUtf8 } from "node:buffer"
import { createHash, randomBytes } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, dirname, join, relative, sep } from "node:path"
import { filesToSend } from "../attach/send.ts"
import { isObject } from "../def/expr-eval.ts"
import { evaluate, renderTemplate, validateOutput } from "../def/index.ts"
import { segments } from "../def/template.ts"
import { findFiles, globProblem, literal } from "../run/artifacts/glob.ts"
import { readable } from "../run/artifacts/read.ts"
import { fail, messageOf, type Outcome } from "../run/exec/outcome.ts"
import { ensureTree } from "../run/exec/worktree.ts"
import type { Worktree } from "../run/fold.ts"
import { nodeDir } from "../run/journal.ts"
import { textOf, type Scope } from "../run/scope.ts"
import type { Artifact, FileNode, Json } from "../types.ts"
import { decode, encode, encodeCsv } from "./content.ts"
import { copyFiles } from "./copy.ts"
import { writeEml } from "./mail/write.ts"
import { readMail } from "./mail/save.ts"
import { formatOf } from "./parse.ts"
import { FileError, resolveIn } from "./paths.ts"

const FILE_MAX = 10 * 1024 * 1024
export const TOTAL_MAX = 25 * 1024 * 1024
const COUNT_MAX = 10_000

export type FileJob = { root: string; node: FileNode; tree?: Worktree; run: string; visit: number; /** The first visit whose work this one takes over. */ since?: number; index?: number; scope: Scope }

export function renderFile(node: FileNode, scope: Scope) {
  const text = (value: string | undefined) => (value === undefined ? undefined : textOf(renderTemplate(value, scope)))
  // A value inside a glob matches only itself.
  const glob = node.glob === undefined ? undefined : segments(node.glob).map((part) => ("expr" in part ? literal(textOf(evaluate(part.expr, scope))) : part.text)).join("")
  const content = node.content === undefined ? null : renderTemplate(node.content, scope)
  return { path: text(node.path), glob, to: text(node.to), template: text(node.template), content }
}

const hash = (data: Buffer | string) => createHash("sha256").update(data).digest("hex")

function size(path: string, name: string): number {
  let stat: ReturnType<typeof statSync>
  try { stat = statSync(path) } catch { throw new FileError("not_found", `there is no file "${name}"`) }
  if (!stat.isFile()) throw new FileError("not_a_file", `"${name}" is not a file`)
  if (stat.size > FILE_MAX) throw new FileError("too_large", `"${name}" is larger than 10 MB`)
  return stat.size
}

export function read(path: string, name: string): string {
  size(path, name)
  const data = readFileSync(path)
  if (data.includes(0) || !isUtf8(data)) throw new FileError("not_text", `"${name}" is not text: say what it is with \`format:\` (pdf, docx, odt, xlsx, image), save it as UTF-8, or give it to an agent with \`attach:\``)
  return data.toString("utf8")
}

/** Written beside the target and renamed over it: a reader never sees half a file. */
export function replace(path: string, text: string | Buffer) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = join(dirname(path), `.${randomBytes(6).toString("hex")}.tmp`)
  try {
    writeFileSync(temp, text, { flag: "wx", mode: existsSync(path) ? statSync(path).mode : 0o666 })
    renameSync(temp, path)
  } finally { rmSync(temp, { force: true }) }
}

const markerPath = (job: FileJob, visit: number) => join(nodeDir(job.root, job.run, job.node.id, visit, job.index), "file.json")

/** What this node, item and run already set out to do: in this visit, or in one that was retried. */
function noted<T>(job: FileJob): T | undefined {
  for (let visit = job.visit; visit >= (job.since ?? job.visit); visit--) {
    try { return JSON.parse(readFileSync(markerPath(job, visit), "utf8")) as T } catch { /* none in this visit */ }
  }
}

const note = (job: FileJob, value: unknown) => replace(markerPath(job, job.visit), JSON.stringify(value))

type Appended = { path: string; at: number; length: number; hash: string; rows?: number }

function append(job: FileJob, base: string, name: string, content: Json): Json {
  const { node } = job
  const path = resolveIn(base, name, true)
  const old = existsSync(path) ? read(path, name) : ""
  const format = node.format ?? formatOf(name)
  if (format === "json" || format === "yaml" || format === "eml" || format === "ics") throw new FileError("invalid_file", `${format} cannot be appended to`)
  const done = noted<Appended>(job)
  let before = old
  let after = ""
  // The text of an earlier try is taken out again before the new one goes in its place.
  if (done && done.path === path && hash(old.slice(done.at, done.at + done.length)) === done.hash) {
    before = old.slice(0, done.at)
    after = old.slice(done.at + done.length)
  }
  let chunk: string
  let rows: number | undefined
  if (format === "csv") ({ text: chunk, rows } = encodeCsv(node, content, name, before))
  else {
    // A part of a file is not held to be whole XML.
    chunk = encode(node, format, content, "").text
    if (chunk && !chunk.endsWith("\n")) chunk += "\n"
  }
  if (chunk && before && !before.endsWith("\n")) chunk = `\n${chunk}`
  const text = before + chunk + after
  if (Buffer.byteLength(text) > FILE_MAX) throw new FileError("too_large", `"${name}" would be larger than 10 MB`)
  note(job, { path, at: before.length, length: chunk.length, hash: hash(chunk), rows } satisfies Appended)
  if (text !== old) replace(path, text)
  return { path: name, bytes: Buffer.byteLength(chunk), ...(rows === undefined ? {} : { rows }) }
}

/** The files a glob names, each checked like a path. */
export function matches(base: string, glob: string, write: boolean): string[] {
  const problem = globProblem(glob)
  if (problem) throw new FileError("unsafe_path", `"${glob}" ${problem}`)
  const { files } = findFiles(base, glob)
  if (files.length > COUNT_MAX) throw new FileError("too_large", `"${glob}" matches more than ${COUNT_MAX} files: name a narrower one`)
  for (const file of files) resolveIn(base, file, write)
  return files
}

type Move = { from: string; path: string; hash: string }

function plan(base: string, froms: string[], to: string, folder: boolean): Move[] {
  // `resolveIn` answers with real paths, so they are compared with the real folder.
  const root = realpathSync(base)
  const moves = froms.map((from): Move => {
    const source = resolveIn(base, from, true)
    if (!existsSync(source)) throw new FileError("not_found", `there is no file "${from}"`)
    // Moving what a link points at would leave the link behind, and move a file nobody named.
    if (relative(root, source).split(sep).join("/") !== from.replace(/^(\.\/)+/, "")) throw new FileError("unsafe_path", `"${from}" is or goes through a link: name the file itself`)
    if (!statSync(source).isFile()) throw new FileError("not_a_file", `"${from}" is not a file`)
    const path = folder ? `${to.replace(/\/+$/, "")}/${basename(from)}` : to
    return { from, path, hash: hash(readFileSync(source)) }
  })
  const taken = moves.find((move, i) => moves.findIndex((other) => other.path === move.path) !== i)
  if (taken) throw new FileError("exists", `two files would be moved to "${taken.path}"`)
  for (const move of moves) {
    if (move.path !== move.from && existsSync(resolveIn(base, move.path, true))) throw new FileError("exists", `"${move.path}" is there already: a move does not replace a file`)
  }
  return moves
}

function move(job: FileJob, base: string, given: ReturnType<typeof renderFile>): Json {
  const to = given.to!
  const folder = given.glob !== undefined || to.endsWith("/") || isFolder(resolveIn(base, to.replace(/\/+$/, ""), true))
  let moves = noted<Move[]>(job)
  if (!moves) {
    moves = plan(base, given.glob === undefined ? [given.path!] : matches(base, given.glob, true), to, folder)
    note(job, moves)
  }
  for (const one of moves) {
    const source = resolveIn(base, one.from, true)
    const target = resolveIn(base, one.path, true)
    if (source === target) continue
    if (existsSync(source)) {
      if (existsSync(target)) throw new FileError("exists", `"${one.path}" is there already: a move does not replace a file`)
      mkdirSync(dirname(target), { recursive: true })
      renameSync(source, target)
    } else if (!existsSync(target) || hash(readFileSync(target)) !== one.hash) throw new FileError("not_found", `there is no file "${one.from}"`)
  }
  const out = moves.map(({ from, path }) => ({ from, path }))
  return given.glob === undefined ? out[0]! : out
}

export const isFolder = (path: string) => existsSync(path) && statSync(path).isDirectory()

function perform(job: FileJob, base: string, saved: Artifact[]): Json {
  const { node } = job
  const given = renderFile(node, job.scope)
  const { path, glob, content } = given
  if (node.action === "move") return move(job, base, given)
  if (node.action === "copy") return copyFiles(job, base, given)
  if (node.action === "list") {
    const folder = path?.replace(/\/+$/, "")
    const top = folder === "" || folder === "."
    if (folder !== undefined && !top && !isFolder(resolveIn(base, folder, false))) return []
    return matches(base, glob ?? `${folder === "." ? "" : `${literal(folder!)}/`}*`, false).map((file) => {
      const stat = statSync(resolveIn(base, file, false))
      return { path: file, name: basename(file), size: stat.size, modified: stat.mtime.toISOString() }
    })
  }
  if (node.action === "read") {
    let total = 0
    const one = (name: string): Json => {
      if ((node.format ?? formatOf(name)) === "eml") {
        const path = readable(job, base, name)
        total += size(path, name)
        if (total > TOTAL_MAX) throw new FileError("too_large", `"${glob}" holds more than 25 MB: name fewer files`)
        return readMail(job, readFileSync(path), name, saved)
      }
      const text = read(readable(job, base, name), name)
      total += text.length
      if (total > TOTAL_MAX) throw new FileError("too_large", `"${glob}" holds more than 25 MB: name fewer files`)
      const value = decode(node, node.format ?? formatOf(name), text, name)
      const problems = node.output ? validateOutput(node.output, value) : []
      if (problems.length) throw new FileError("invalid_output", `${name}: ${problems.slice(0, 5).join("; ")}`)
      return value
    }
    return glob === undefined ? one(path!) : matches(base, glob, false).map((file) => ({ path: file, name: basename(file), content: one(file) }))
  }
  if (node.action === "append") return append(job, base, path!, content)
  const target = resolveIn(base, path!, true)
  if (isFolder(target)) throw new FileError("not_a_file", `"${path}" is a folder`)
  const format = node.format ?? formatOf(path!)
  const out: { text: string; rows?: number } = format === "eml" ? { text: writeEml(content, undefined, mailFiles(job, base, content)) } : encode(node, format, content, path!)
  if (format !== "eml" && Buffer.byteLength(out.text) > FILE_MAX) throw new FileError("too_large", `"${path}" would be larger than 10 MB`)
  replace(target, out.text)
  return { path: path!, bytes: Buffer.byteLength(out.text), ...(out.rows === undefined ? {} : { rows: out.rows }) }
}

const MAIL_MAX = 20 * 1024 * 1024

const mailFiles = (job: FileJob, base: string, content: Json) =>
  isObject(content) && content.attachments !== undefined ? filesToSend({ root: job.root, cwd: base, run: job.run, scope: job.scope }, content.attachments, "attachments", MAIL_MAX) : []

const ABSENT = ["not_found", "no_converter", "sandbox_unavailable"]

/** `required: false`: what is not there gives null, with a line in the node's log saying why. */
function nothing(job: FileJob, why: string): Outcome {
  const dir = nodeDir(job.root, job.run, job.node.id, job.visit, job.index)
  mkdirSync(dir, { recursive: true })
  appendFileSync(join(dir, "log.txt"), `gives null: ${why}\n`)
  return { status: "succeeded", output: null }
}

/** The outcome of an optional node that has nothing to do, or undefined to go on or to fail as usual. */
export function optional(job: FileJob, error?: unknown): Outcome | undefined {
  if (job.node.required !== false) return
  if (error !== undefined) return error instanceof FileError && ABSENT.includes(error.code) ? nothing(job, error.message) : undefined
  const { path, glob } = renderFile(job.node, job.scope)
  return (path ?? glob ?? "").trim() ? undefined : nothing(job, `\`${path === undefined ? "glob" : "path"}\` is empty`)
}

export function runFile(job: FileJob): Outcome {
  try {
    if (job.node.worktree_of !== undefined) {
      if (!job.tree) return fail("no_worktree", `"${job.node.worktree_of}" has no worktree yet`, false)
      ensureTree(job.root, job.tree)
    }
    const empty = optional(job)
    if (empty) return empty
    const saved: Artifact[] = []
    const output = perform(job, job.tree?.path ?? job.root, saved)
    return { status: "succeeded", output, ...(saved.length ? { artifacts: saved } : {}) }
  } catch (error) {
    const absent = optional(job, error)
    if (absent) return absent
    // Trying again gives the same answer: the file or the value has to change first.
    if (error instanceof FileError) return fail(error.code, error.message, false)
    return fail("file_failed", messageOf(error))
  }
}
