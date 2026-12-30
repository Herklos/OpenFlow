// `action: copy`: files of the project, or files the run keeps such as a mail's attachments, put into the project.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { randomBytes } from "node:crypto"
import { namedFiles, type Named } from "../attach/resolve.ts"
import { renderTemplate } from "../def/index.ts"
import type { Json } from "../types.ts"
import { FileError, resolveIn } from "./paths.ts"
import { isFolder, matches, type FileJob, type renderFile } from "./run.ts"

/** A file that is there already is left alone when it is the same, so a node run again after a crash is no failure, and never replaced. */
export function copyFiles(job: FileJob, base: string, given: ReturnType<typeof renderFile>): Json {
  const value = given.glob === undefined ? renderTemplate(job.node.path!, job.scope) : matches(base, given.glob, false)
  const found = namedFiles({ root: job.root, cwd: base, run: job.run, scope: job.scope }, value, "path", true)
  const many = Array.isArray(value)
  if (!many && !found.length) throw new FileError("unsafe_path", "`path` is empty")
  const to = given.to!
  const folder = many || to.endsWith("/") || isFolder(resolveIn(base, to, true))
  const plan = found.map((file) => {
    if (file.error) throw file.error
    if (!existsSync(file.real!)) throw new FileError("not_found", `there is no file "${file.path}"`)
    if (!statSync(file.real!).isFile()) throw new FileError("not_a_file", `"${file.path}" is not a file`)
    const path = folder ? `${to.replace(/\/+$/, "")}/${basename(file.name)}` : to
    return { file, path, target: resolveIn(base, path, true) }
  })
  const twice = plan.find((one, i) => plan.findIndex((other) => other.target === one.target) !== i)
  if (twice) throw new FileError("exists", `two files would be copied to "${twice.path}"`)
  // All are looked at first: either every file can go, or none does.
  const todo = plan.filter(({ file, path, target }) => {
    if (!existsSync(target)) return true
    if (statSync(target).isFile() && same(file, target)) return false
    throw new FileError("exists", `"${path}" is there already and is not the same file: a copy does not replace one`)
  })
  for (const { file, target } of todo) {
    mkdirSync(dirname(target), { recursive: true })
    const temp = join(dirname(target), `.${randomBytes(6).toString("hex")}.tmp`)
    try {
      copyFileSync(file.real!, temp)
      renameSync(temp, target)
    } finally { rmSync(temp, { force: true }) }
  }
  const out = plan.map(({ file, path }) => ({ from: file.path, path }))
  return many ? out : out[0]!
}

const same = (file: Named, target: string) => statSync(file.real!).size === statSync(target).size && readFileSync(file.real!).equals(readFileSync(target))
