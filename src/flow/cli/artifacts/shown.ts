// The files of `show` as the terminal lists them: `show <run> <node>`, the prompt and `needs`.
import { basename, relative } from "node:path"
import { realpathSync } from "node:fs"
import { markChanged, shownPath } from "../../attach/shown.ts"
import { readNeeds, readRun } from "../../run/index.ts"
import type { HumanRequest } from "../../types.ts"
import { lastQuestion } from "../../attach/web.ts"
import { CliError, findRun, oneLine, type Context } from "../common.ts"
import { treeOf } from "../follow.ts"
import { size } from "./files.ts"

/** One line a file, with where to open it. Names come from outside, so no control character is printed. */
export function shownLines(root: string, run: string, request: HumanRequest): string[] {
  if (!request.shown?.length) return []
  const nodes = readRun(root, run)?.nodes ?? {}
  const base = realpathSync(root)
  const lines = markChanged(root, run, nodes, request.shown).map((file) => {
    const real = shownPath(root, run, nodes, file)
    const where = real === undefined || (file.missing && !file.changed) ? file.path : relative(base, real)
    const state = file.missing && !file.changed ? `missing${file.why ? `: ${file.why}` : ""}`
      : file.missing ? "not there when the question was asked" : file.changed ? "changed since the question was asked" : ""
    const facts = [file.size === undefined ? "" : size(file.size), state].filter(Boolean).join(", ")
    const named = basename(where) === file.name || where === file.name ? "" : `${oneLine(file.name, 80)}: `
    return `${named}${oneLine(where, 300)}${facts ? `  (${oneLine(facts, 300)})` : ""}`
  })
  if (request.shown_more) lines.push(`and ${request.shown_more} more that are not listed`)
  return ["files to look at:", ...lines.map((line) => `  ${line}`)]
}

/** `openflow show <run> <node>`: the files of the question that waits, or of the last one. */
export function showFiles(context: Context, root: string, ref: string, node: string, index: number | undefined, json: boolean): number {
  const top = findRun(root, ref)
  const tree = treeOf(root, top.id)
  const ids = new Set(tree.map((r) => r.id))
  const waiting = readNeeds(root).filter((n) => ids.has(n.run) && n.node === node && (index === undefined || n.index === index))
  const run = tree.find((r) => r.id === waiting[0]?.run) ?? tree.find((r) => r.def.nodes.some((n) => n.id === node && n.type === "human"))
  if (!run) throw new CliError(`${top.id} has no human node "${node}": openflow status ${top.id} lists its nodes`)
  const found = waiting.length ? waiting.map((n) => ({ index: n.index, request: n.request }))
    : [{ index, request: lastQuestion(root, run, node, index) }]
  const asked = found.filter((one): one is { index: number | undefined; request: HumanRequest } => !!one.request)
  if (!asked.length) throw new CliError(run.nodes[node]?.items ? `${node} asks once for each item: name one with --index` : `${node} in ${run.id} has asked nothing yet`)
  if (json) {
    context.out(JSON.stringify({ run: run.id, node, questions: asked.map((one) => ({ index: one.index, shown: markChanged(root, run.id, run.nodes, one.request.shown ?? []) })) }, null, 2))
    return 0
  }
  for (const one of asked) {
    if (one.index !== undefined) context.out(`${node} --index ${one.index}`)
    const lines = shownLines(root, run.id, one.request)
    for (const line of lines.length ? lines : [`the question of ${node} shows no files`]) context.out(line)
  }
  return 0
}
