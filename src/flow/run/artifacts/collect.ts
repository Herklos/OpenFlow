// Copies what a node declared under `artifacts` into runs/<id>/files/<node>/<visit>[.<index>]/.
import { appendFileSync, closeSync, constants, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve, sep } from "node:path"
import { evaluate } from "../../def/index.ts"
import { segments } from "../../def/template.ts"
import type { Artifact } from "../../types.ts"
import { fail, messageOf, type Outcome } from "../exec/outcome.ts"
import { nodeDir, runDir } from "../journal.ts"
import { textOf, type Scope } from "../scope.ts"
import { findFiles, globProblem, literal } from "./glob.ts"
import { mimeOf } from "./types.ts"

const FILE_MAX = 20 * 1024 * 1024
const RUN_MAX = 100 * 1024 * 1024
const COUNT_MAX = 1000
const MB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

export type Collect = {
  root: string
  run: string
  node: string
  visit: number
  index?: number
  globs: string[]
  scope: Scope
  /** The project, or the worktree of the node. */
  base: string
  /** Where the node worked: `base`, or a `cwd` under it. */
  folder: string
}

const within = (parent: string, path: string) => path === parent || path.startsWith(parent + sep)

function sizeOf(dir: string): number {
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true, recursive: true }) } catch { return 0 }
  return entries.reduce((total, e) => total + (e.isFile() ? statSync(join(e.parentPath, e.name)).size : 0), 0)
}

function render(glob: string, scope: Scope): string {
  const out = segments(glob).map((part) => ("expr" in part ? literal(textOf(evaluate(part.expr, scope))) : part.text)).join("")
  const problem = globProblem(out)
  if (problem) throw new Error(`artifacts "${out}" ${problem}`)
  return out
}

function read(path: string, folder: string, name: string): Buffer {
  if (!within(folder, realpathSync(path))) throw new Error(`${name} is reached through a link that leaves the node's folder`)
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile()) throw new Error(`${name} is not a file`)
    if (stat.size > FILE_MAX) throw new Error(`${name} is ${MB(stat.size)}, over the ${MB(FILE_MAX)} limit for one artifact: make it smaller or leave it out of \`artifacts\``)
    return readFileSync(fd)
  } finally { closeSync(fd) }
}

function copy(job: Collect, note: (line: string) => void): Artifact[] {
  const folder = realpathSync(job.folder)
  const base = realpathSync(job.base)
  if (!within(base, folder) || within(join(base, ".flows"), folder)) throw new Error(`the node's folder ${job.folder} is outside the project: artifacts are taken only from inside it`)
  const names = new Set<string>()
  for (const glob of job.globs) {
    const wanted = render(glob, job.scope)
    const found = findFiles(folder, wanted)
    for (const link of found.links) note(`artifacts: ${link} is a link and was not followed`)
    if (!found.files.length) note(`artifacts: nothing matches ${wanted}`)
    for (const file of found.files) names.add(file)
  }
  if (names.size > COUNT_MAX) throw new Error(`artifacts match ${names.size} files, more than ${COUNT_MAX}: name fewer, or zip them`)
  const where = ["files", job.node, job.index === undefined ? String(job.visit) : `${job.visit}.${job.index}`]
  const dest = join(runDir(job.root, job.run), ...where)
  rmSync(dest, { recursive: true, force: true })
  let total = sizeOf(join(runDir(job.root, job.run), "files"))
  const out: Artifact[] = []
  try {
    for (const name of [...names].sort()) {
      const bytes = read(resolve(folder, name), folder, name)
      total += bytes.length
      if (total > RUN_MAX) throw new Error(`with ${name} the artifacts of this run are over the ${MB(RUN_MAX)} limit: keep fewer or smaller files`)
      mkdirSync(dirname(join(dest, name)), { recursive: true })
      writeFileSync(join(dest, name), bytes)
      out.push({ name, path: [...where, name].join("/"), size: bytes.length, type: mimeOf(name), visit: job.visit, ...(job.index === undefined ? {} : { index: job.index }) })
    }
  } catch (e) {
    rmSync(dest, { recursive: true, force: true })
    throw e
  }
  return out
}

/** A successful attempt with its files; one whose files cannot be kept fails with `artifacts`. */
export function withArtifacts(job: Collect, outcome: Outcome): Outcome {
  const dir = nodeDir(job.root, job.run, job.node, job.visit, job.index)
  const note = (line: string) => appendFileSync(join(dir, "log.txt"), `${line}\n`)
  try {
    mkdirSync(dir, { recursive: true })
    const artifacts = copy(job, note)
    if (artifacts.length) note(`artifacts: kept ${artifacts.map((a) => a.name).join(", ")}`)
    return { ...outcome, artifacts }
  } catch (e) {
    note(`artifacts: ${messageOf(e)}`)
    return { ...outcome, ...fail("artifacts", messageOf(e), false) }
  }
}
