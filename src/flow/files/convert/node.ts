// The `file` nodes that need a converter. They take a while, so the host does not wait for them.
import { basename, join } from "node:path"
import { renderTemplate, validateOutput } from "../../def/index.ts"
import { literal } from "../../run/artifacts/glob.ts"
import { withArtifacts } from "../../run/artifacts/collect.ts"
import { readable } from "../../run/artifacts/read.ts"
import { fail, messageOf, type Outcome } from "../../run/exec/outcome.ts"
import { ensureTree } from "../../run/exec/worktree.ts"
import { nodeDir } from "../../run/journal.ts"
import { textOf } from "../../run/scope.ts"
import type { FlowDef, FlowsConfig, Json, Problem } from "../../types.ts"
import { decode } from "../content.ts"
import { formatOf, isReadDoc, isWriteDoc } from "../parse.ts"
import { FileError, resolveIn } from "../paths.ts"
import { isFolder, matches, optional, read, renderFile, replace, TOTAL_MAX, type FileJob } from "../run.ts"
import { OUTPUT_MAX } from "./exec.ts"
import { stepsFor } from "./programs.ts"
import { readDocument } from "./document.ts"
import { writeDocument } from "./write.ts"

/** Whether this node has a document to convert. What cannot be told yet is left to `runFile`, which says why. */
export function converts(job: FileJob): boolean {
  const { node } = job
  if (node.action !== "read" && node.action !== "write") return false
  try {
    const { path, glob } = renderFile(node, job.scope)
    if (node.action === "write") return isWriteDoc(node.format ?? formatOf(path!))
    const names = glob === undefined ? [path!] : node.format ? [] : matches(job.tree?.path ?? job.root, glob, false)
    return node.format ? isReadDoc(node.format) : names.some((name) => isReadDoc(formatOf(name)))
  } catch { return false }
}

async function perform(job: FileJob, config: FlowsConfig, base: string, signal: AbortSignal): Promise<Outcome> {
  const { node, root } = job
  const { path, glob, content, template } = renderFile(node, job.scope)
  if (node.action === "write") {
    const format = node.format ?? formatOf(path!)
    if (!isWriteDoc(format)) throw new FileError("invalid_file", `${format} is not a document that can be written`)
    const target = resolveIn(base, path!, true)
    if (isFolder(target)) throw new FileError("not_a_file", `"${path}" is a folder`)
    const body = content !== null && typeof content === "object" && !Array.isArray(content) && typeof content.body === "string" ? content.body : textOf(content)
    if (Buffer.byteLength(body) > OUTPUT_MAX) throw new FileError("too_large", "`content` is larger than 20 MB")
    const data = await writeDocument({ root, config, signal, name: path!, markdown: body, template: template ? resolveIn(base, template, false) : undefined }, format)
    replace(target, data)
    const out: Outcome = { status: "succeeded", output: { path: path!, bytes: data.length } }
    return withArtifacts({ root, run: job.run, node: node.id, visit: job.visit, index: job.index, globs: [literal(path!)], scope: job.scope, base, folder: base }, out)
  }
  let total = 0
  let scans = 0
  const lang = node.lang === undefined ? undefined : textOf(renderTemplate(node.lang, job.scope)).trim() || undefined
  const pages = () => join(nodeDir(root, job.run, node.id, job.visit, job.index), "pages", String(scans++))
  const one = async (name: string): Promise<Json> => {
    const format = node.format ?? formatOf(name)
    const real = readable(job, base, name)
    const value = isReadDoc(format) ? await readDocument({ root, config, signal, path: real, name, ...(node.ocr === "off" ? {} : { ocr: { lang, pages: pages() } }) }, format) : decode(node, format, read(real, name), name)
    total += JSON.stringify(value).length
    if (total > TOTAL_MAX) throw new FileError("too_large", `"${glob ?? name}" holds more than 25 MB of text: name fewer files`)
    const problems = node.output ? validateOutput(node.output, value) : []
    if (problems.length) throw new FileError("invalid_output", `${name}: ${problems.slice(0, 5).join("; ")}`)
    return value
  }
  if (glob === undefined) return { status: "succeeded", output: await one(path!) }
  const output: Json[] = []
  for (const file of matches(base, glob, false)) output.push({ path: file, name: basename(file), content: await one(file) })
  return { status: "succeeded", output }
}

/** For `validate`: the documents a flow reads or writes that have no converter here. */
export function converterWarnings(config: FlowsConfig, def: FlowDef): Problem[] {
  return def.nodes.flatMap((node): Problem[] => {
    if (node.type !== "file" || (node.action !== "read" && node.action !== "write")) return []
    const name = node.path ?? node.glob ?? ""
    const format = node.format ?? (/\}\}[^.]*$/.test(name) ? undefined : formatOf(name))
    const write = node.action === "write"
    if (!format || !(write ? isWriteDoc(format) : isReadDoc(format) && format !== "image")) return []
    const found = stepsFor(config, write ? `write_${format}` : format)
    if (!("missing" in found)) return []
    const then = write ? (node.required === false ? "gives null" : "fails") : "gives no text"
    return [{ path: `nodes.${node.id}`, severity: "warning", message: `${write ? "writing" : "reading"} ${format} ${then} on this machine: ${found.missing}` }]
  })
}

export async function convertFile(job: FileJob, config: FlowsConfig, signal: AbortSignal): Promise<Outcome> {
  try {
    if (job.node.worktree_of !== undefined) {
      if (!job.tree) return fail("no_worktree", `"${job.node.worktree_of}" has no worktree yet`, false)
      ensureTree(job.root, job.tree)
    }
    return optional(job) ?? await perform(job, config, job.tree?.path ?? job.root, signal)
  } catch (error) {
    const absent = optional(job, error)
    if (absent) return absent
    if (error instanceof FileError) return fail(error.code, error.message, false)
    return fail("file_failed", messageOf(error))
  }
}
