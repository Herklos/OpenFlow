// `kinds`, `records` and `search`.
import { merging } from "./merge.ts"
import { limitNote } from "../../records/limits/limits.ts"
import { overShared } from "../../records/limits/share.ts"
import { brokenLinks } from "../../records/links.ts"
import { queryRecords } from "../../records/list.ts"
import { readLog } from "../../records/log.ts"
import { matcher } from "../../records/query.ts"
import { fileNames, listRecords } from "../../records/store.ts"
import { readRun } from "../../run/index.ts"
import { runHead, runIds } from "../../run/read.ts"
import { CliError, oneLine, parse, projectRoot, USAGE, whole, type Command } from "../common.ts"
import { knowledge } from "../knowledge/search.ts"
import { transfer } from "../transfer/records.ts"
import { defOf, kindsOf, line, plain, printProblems } from "./common.ts"
import { personal } from "./personal.ts"

export const kinds: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 0, 0, USAGE.kinds)
  const root = projectRoot(context.cwd)
  const all = kindsOf(context, root)
  const count = (name: string) => fileNames(root, name).filter((file) => file.endsWith(".md")).length
  if (args.flag("json")) {
    context.out(JSON.stringify(all.map(({ name, file, def }) => ({ name, file, valid: !!def, records: count(name), def })), null, 2))
    return 0
  }
  if (!all.length) context.out("no kinds yet: a kind is a file .flows/kinds/<kind>.yaml (docs/FLOWS.md, Records)")
  for (const { name, def } of all) {
    if (!def) {
      context.out(`${name.padEnd(16)} invalid: openflow validate ${name}`)
      continue
    }
    const total = count(name)
    context.out(`${name.padEnd(16)} ${def.prefix}-n  ${total} record${total === 1 ? "" : "s"}${def.title ? `  ${oneLine(def.title, 60)}` : ""}`)
    context.out(`  status: ${def.statuses.map((s) => s.id).join(", ")}`)
    const fields = Object.entries(def.fields).map(([field, spec]) => `${field} (${spec.type === "link" ? `link to ${spec.kind}${spec.many ? ", many" : ""}` : `${spec.format ?? spec.type}${spec.unit ? ` ${spec.unit}` : ""}${limitNote(spec)}`}${spec.required ? ", required" : ""})`)
    context.out(`  fields: ${fields.join(", ") || "none"}`)
  }
  return all.some((k) => !k.def) ? 1 : 0
}

/** `--sort -amount` reads as two options to the parser. */
const joinSort = (argv: string[]) => argv.flatMap((arg, i) => (argv[i - 1] === "--sort" && arg.startsWith("-") ? [] : arg === "--sort" && argv[i + 1]?.startsWith("-") ? [`--sort=${argv[i + 1]}`] : [arg]))

export const records: Command = (context, argv) => {
  if (argv[0] && Object.hasOwn(transfer, argv[0])) return transfer[argv[0]]!(context, argv.slice(1))
  if (argv[0] && Object.hasOwn(personal, argv[0])) return personal[argv[0]]!(context, argv.slice(1))
  if (argv[0] && Object.hasOwn(merging, argv[0])) return merging[argv[0]]!(context, argv.slice(1))
  const args = parse(joinSort(argv), { where: "string", sort: "string", limit: "string", json: "boolean" }, 0, 2, USAGE.records)
  const root = projectRoot(context.cwd)
  const [first, second] = args.args
  const all = kindsOf(context, root)

  if (first === "check") {
    if (second !== undefined) defOf(all, second)
    const listed = listRecords(root, second, all)
    const logs = listed.records.flatMap((record) => readLog(root, record.kind, record.id).problems)
    const across = [...brokenLinks(root, all), ...overShared(root, all)].filter((p) => second === undefined || p.kind === second)
    const problems = [...listed.problems, ...logs, ...across]
    const errors = problems.filter((p) => p.severity === "error").length
    if (args.flag("json")) context.out(JSON.stringify({ ok: !errors, records: listed.records.length, problems }, null, 2))
    else {
      printProblems(context, problems)
      context.out(`${listed.records.length} record${listed.records.length === 1 ? "" : "s"} checked, ${problems.length ? `${errors} error(s), ${problems.length - errors} warning(s)` : "all fit their kinds"}`)
    }
    return errors || all.some((k) => !k.def) ? 1 : 0
  }
  if (second !== undefined) throw new CliError(`usage: openflow ${USAGE.records}`)
  if (first !== undefined) defOf(all, first)
  const limit = whole(args.text("limit"), "--limit")
  const found = queryRecords(root, all, { kind: first, where: args.text("where"), sort: args.text("sort"), limit })
  const errors = found.problems.filter((p) => p.severity === "error")
  printProblems(context, errors)
  if (args.flag("json")) context.out(JSON.stringify(found.records.map(plain), null, 2))
  else {
    for (const record of found.records) context.out(line(record))
    if (!found.records.length) context.out(args.text("where") === undefined ? "no records yet: openflow record new <kind> title=..." : "no record matches")
    else if (found.total > found.records.length) context.out(`${found.total - found.records.length} more: raise --limit`)
  }
  return 0
}

const SHOWN = 30

export const search: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean", in: "list", limit: "string", rebuild: "boolean" }, 0, 20, USAGE.search)
  const root = projectRoot(context.cwd)
  const words = args.args.join(" ")
  if (args.list("in").length) return knowledge(context, root, { sources: args.list("in"), query: words, limit: whole(args.text("limit"), "--limit"), rebuild: args.flag("rebuild"), json: args.flag("json") })
  if (!words || args.text("limit") !== undefined || args.flag("rebuild")) throw new CliError(`usage: openflow ${USAGE.search}`)
  const found = queryRecords(root, kindsOf(context, root), { q: words })
  printProblems(context, found.problems.filter((p) => p.severity === "error"))
  const match = matcher(words)
  const heads = runIds(root).flatMap((id) => runHead(root, id) ?? []).filter((run) => match(run.id, run.flow, run.title ?? ""))
  heads.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
  // Only the runs that are printed are read whole, for their status.
  const runs = (args.flag("json") ? heads : heads.slice(0, SHOWN)).flatMap((head) => readRun(root, head.id) ?? [])
  if (args.flag("json")) {
    context.out(JSON.stringify({ records: found.records.map(plain), runs: runs.map(({ id, flow, title, status }) => ({ id, flow, title, status })) }, null, 2))
    return 0
  }
  for (const record of found.records.slice(0, SHOWN)) context.out(line(record))
  for (const run of runs.slice(0, SHOWN)) context.out(`${run.id}  ${run.status.padEnd(9)} ${run.flow}${run.title ? `  ${oneLine(run.title, 60)}` : ""}`)
  const more = Math.max(0, found.records.length - SHOWN) + Math.max(0, heads.length - SHOWN)
  if (more) context.out(`${more} more: add a word, or use --json`)
  if (!found.records.length && !runs.length) context.out(`nothing has "${oneLine(words)}": records are searched whole, runs by id, flow and title`)
  return 0
}
