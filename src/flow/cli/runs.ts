// Read-only views: `runs`, `status`, `log`, `needs`, `verify`.
import { closeSync, fstatSync, openSync, readdirSync, readSync } from "node:fs"
import { join } from "node:path"
import { hostStatus } from "../host/index.ts"
import { listRuns, nodeDir, readNeeds, readRun, verifyRun } from "../run/index.ts"
import { runDir } from "../run/journal.ts"
import { runIds } from "../run/read.ts"
import { clean, CliError, findRun, oneLine, parse, projectRoot, whole, type Command, type Context } from "./common.ts"

export const runs: Command = (context, argv) => {
  const args = parse(argv, { flow: "string", status: "string" }, 0, 0, "runs [--flow <name>] [--status <status>]")
  const root = projectRoot(context.cwd)
  const found = listRuns(root).filter((r) => (!args.text("flow") || r.flow === args.text("flow")) && (!args.text("status") || r.status === args.text("status")))
  if (!found.length) context.out("no runs")
  for (const r of found) context.out(`${r.id}  ${r.status.padEnd(9)}  ${r.flow}  ${oneLine(r.title ?? "", 80)}`.trimEnd())
  return 0
}

export const status: Command = (context, argv) => {
  const args = parse(argv, {}, 1, 1, "status <run>")
  const root = projectRoot(context.cwd)
  const run = findRun(root, args.args[0]!)
  context.out(`${run.id}  ${run.flow}  ${run.status}${run.title ? `  ${oneLine(run.title)}` : ""}`)
  for (const node of Object.values(run.nodes)) {
    const items = node.items ? `  ${node.items.done}/${node.items.total} items` : ""
    const error = node.error ? `  ${oneLine(node.error.message)}` : ""
    const children = node.children.length ? `  runs ${node.children.join(" ")}` : ""
    context.out(`  ${node.id.padEnd(16)} ${node.status}${node.visit > 1 ? ` (visit ${node.visit})` : ""}${items}${children}${error}`)
  }
  for (const need of readNeeds(root).filter((n) => n.run === run.id)) context.out(`needs: ${need.node}${need.index === undefined ? "" : `[${need.index}]`}: ${oneLine(need.request.prompt)} (${need.request.options.map((o) => o.id).join("|")})`)
  if (run.error) context.out(`error: ${oneLine(run.error.message, 500)}`)
  if (run.outputs !== undefined) context.out(`outputs: ${JSON.stringify(run.outputs, null, 2)}`)
  return 0
}

export const needs: Command = (context, argv) => {
  parse(argv, {}, 0, 0, "needs")
  const found = readNeeds(projectRoot(context.cwd))
  if (!found.length) context.out("nothing waits for you")
  for (const need of found) {
    context.out(`${need.run}  ${need.flow}  ${need.node}${need.index === undefined ? "" : ` --index ${need.index}`}  (${need.request.options.map((o) => o.id).join("|")})`)
    context.out(`  ${oneLine(need.request.prompt, 300)}`)
  }
  return 0
}

/** The logs of the latest visit, one per item. */
function logs(root: string, run: string, node: string, index?: number): { name: string; file: string }[] {
  const base = join(runDir(root, run), "nodes", node)
  let names: string[]
  try { names = readdirSync(base) } catch { return [] }
  const all = names.flatMap((name) => {
    const match = /^(\d+)(?:\.(\d+))?$/.exec(name)
    return match ? [{ visit: Number(match[1]), index: match[2] === undefined ? undefined : Number(match[2]) }] : []
  })
  const visit = Math.max(...all.map((a) => a.visit))
  return all.filter((a) => a.visit === visit && (index === undefined || a.index === index))
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((a) => ({ name: `${node} visit ${a.visit}${a.index === undefined ? "" : ` item ${a.index}`}`, file: join(nodeDir(root, run, node, a.visit, a.index), "log.txt") }))
}

function copy(context: Context, file: string, offset: number): number {
  let fd: number
  try { fd = openSync(file, "r") } catch { return offset }
  try {
    const size = fstatSync(fd).size
    if (size <= offset) return offset
    const chunk = Buffer.alloc(Math.min(size - offset, 1024 * 1024))
    const got = readSync(fd, chunk, 0, chunk.length, offset)
    // Whole lines only, so a character or an escape is never cut; a longer line goes as it is.
    const end = chunk.subarray(0, got).lastIndexOf(10) + 1 || (got === chunk.length ? got : 0)
    if (end) context.out(clean(chunk.subarray(0, end).toString("utf8").replace(/\n$/, "")))
    return offset + end
  } finally { closeSync(fd) }
}

export const log: Command = async (context, argv) => {
  const args = parse(argv, { follow: "boolean", index: "string" }, 2, 2, "log <run> <node> [--follow] [--index n]")
  const root = projectRoot(context.cwd)
  const [id, node] = args.args as [string, string]
  const run = findRun(root, id)
  if (!Object.hasOwn(run.nodes, node)) throw new CliError(`no node ${node} in ${id}`)
  const index = whole(args.text("index"), "--index")
  const offsets = new Map<string, number>()
  let shown = ""
  for (;;) {
    const state = readRun(root, id)!.nodes[node]!.status
    const live = state === "pending" || state === "running" || state === "retrying"
    const moving = args.flag("follow") && live && hostStatus(root).running
    const found = logs(root, id, node, index)
    for (const { name, file } of found) {
      const offset = offsets.get(file) ?? 0
      if (found.length > 1 && shown !== name && copy({ ...context, out: () => {} }, file, offset) > offset) {
        context.out(`== ${name} ==`)
        shown = name
      }
      let next = copy(context, file, offset)
      while (next > (offsets.get(file) ?? 0)) {
        offsets.set(file, next)
        next = copy(context, file, next)
      }
    }
    if (!moving) break
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!offsets.size) context.err("no log yet")
  return 0
}

export const verify: Command = (context, argv) => {
  const args = parse(argv, {}, 0, 1, "verify [run]")
  const root = projectRoot(context.cwd)
  const ids = args.args.length ? args.args : runIds(root)
  let failed = false
  for (const id of ids) {
    if (!runIds(root).includes(id)) throw new CliError(`no run ${id}`)
    const result = verifyRun(root, id)
    failed ||= !result.ok
    context.out(result.ok ? `${id}  ok` : `${id}  broken: ${JSON.stringify(result)}`)
  }
  if (!ids.length) context.out("no runs")
  return failed ? 1 : 0
}
