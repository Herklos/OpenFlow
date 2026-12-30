// `records import` and `records export`.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { signed } from "../../people/me.ts"
import { loadKinds } from "../../records/kinds.ts"
import { queryRecords } from "../../records/list.ts"
import { applyImport, refusedRows, type ImportGesture, type Imported } from "../../records/transfer/apply.ts"
import { exportCsv, exportJson } from "../../records/transfer/export.ts"
import { planImport, type PlanRow } from "../../records/transfer/plan.ts"
import { readImport } from "../../records/transfer/read.ts"
import { CliError, oneLine, pairs, parse, projectRoot, USAGE, type Command, type Context } from "../common.ts"
import { defOf, kindsOf, printProblems, valueText } from "../records/common.ts"
import { writeRecord } from "../records/write.ts"

const SHOWN = 200

const value = (v: unknown) => (v === null ? "(empty)" : oneLine(valueText(v), 40))

function rowText(row: PlanRow): string {
  const head = `row ${String(row.row).padEnd(4)}`
  if (row.action === "refused") return `${head} refused: ${row.title ? `${oneLine(row.title, 60)}: ` : ""}${row.message}`
  if (row.action === "create") return `${head} create  ${oneLine(row.title!, 60)}`
  const changes = row.changes!.map((c) => (c.field === "body" ? "body changes" : `${c.field}: ${value(c.from)} -> ${value(c.to)}`))
  return `${head} update  ${row.id}  ${changes.join(", ")}`
}

function printPlan(context: Context, plan: PlanRow[]) {
  const listed = plan.filter((r) => r.action !== "same")
  for (const row of listed.slice(0, SHOWN)) context.out(rowText(row))
  if (listed.length > SHOWN) context.out(`and ${listed.length - SHOWN} more rows (--json shows all)`)
  const count = (action: PlanRow["action"]) => plan.filter((r) => r.action === action).length
  context.out(`${count("create")} to create, ${count("update")} to change, ${count("same")} unchanged, ${count("refused")} refused`)
}

const importCommand: Command = async (context, argv) => {
  const usage = USAGE.records
  const args = parse(argv, { kind: "string", map: "list", key: "string", "dry-run": "boolean", "skip-invalid": "boolean", json: "boolean" }, 1, 1, usage)
  const root = projectRoot(context.cwd)
  const name = args.args[0]!
  const kind = args.text("kind")
  if (!kind) throw new CliError(`say what the rows are: openflow records import ${name} --kind <kind>`)
  const kinds = kindsOf(context, root)
  let text: string
  try { text = readFileSync(name === "-" ? 0 : resolve(context.cwd, name), "utf8") } catch (error) { throw new CliError(`cannot read ${name}: ${(error as Error).message}`) }
  const format = /\.json$/i.test(name) || (name === "-" && /^\s*[[{]/.test(text)) ? "json" : "csv"
  const def = defOf(kinds, kind)
  const file = readImport(def, text, format, pairs(args.list("map"), "--map"))
  const key = args.text("key")
  const plan: PlanRow[] = planImport({ root, kinds, kind, rows: file.rows, key, delimiter: file.delimiter, column: file.columns[0]?.column }).map(({ values, ...row }) => row)
  const dry = args.flag("dry-run")
  const skip = args.flag("skip-invalid")
  const json = args.flag("json")
  const ignored = file.columns.filter((c) => !c.field).map((c) => c.column)
  if (!json) {
    if (ignored.length) context.out(`left out, no field of ${kind}: ${ignored.join(", ")} (--map "<column>=<field>" reads one)`)
    printPlan(context, plan)
  }
  const blocked = refusedRows(plan).length > 0 && !skip
  const report = (done?: Imported) => json && context.out(JSON.stringify({ kind, columns: file.columns, rows: plan, ...(done ? { done } : {}) }, null, 2))
  if (dry || blocked) {
    report()
    if (!json) context.out(blocked ? "nothing was written: fix the refused rows, or leave them out with --skip-invalid" : "dry run: nothing was written")
    return blocked ? 1 : 0
  }
  const gesture: ImportGesture = { type: "import", kind, rows: file.rows, ...(key === undefined ? {} : { key }), ...(skip ? { skip_invalid: true } : {}), ...(file.delimiter === undefined ? {} : { delimiter: file.delimiter }) }
  const result = await writeRecord(root, signed(root, gesture))
  if (!result) {
    context.out("the running host has not answered yet: the import is queued, look with `openflow records` in a moment")
    return 2
  }
  if (!result.ok) throw new CliError(result.message)
  const done = result.data as unknown as Imported
  report(done)
  if (!json) context.out(`written: ${done.created.length} created, ${done.updated.length} changed`)
  return 0
}

const exportCommand: Command = (context, argv) => {
  const args = parse(argv, { where: "string", format: "string" }, 0, 1, USAGE.records)
  const root = projectRoot(context.cwd)
  const [kind] = args.args
  const format = args.text("format") ?? "csv"
  if (format !== "csv" && format !== "json") throw new CliError("--format takes csv or json")
  const kinds = kindsOf(context, root)
  const def = kind === undefined ? undefined : defOf(kinds, kind)
  if (!def && format === "csv") {
    throw new CliError(`each kind has its own columns: name one (${loadKinds(root).map((k) => k.name).join(", ") || "none yet"}), or use --format json`)
  }
  const { records, problems } = queryRecords(root, kinds, { kind, where: args.text("where") })
  const broken = records.filter((r) => r.broken)
  printProblems(context, problems.filter((p) => p.severity === "error"))
  if (broken.length) context.err(`left out, they do not fit their kind: ${broken.map((r) => r.id).join(", ")}`)
  const good = records.filter((r) => !r.broken)
  context.out((format === "csv" ? exportCsv(def!, good) : exportJson(good)).replace(/\n$/, ""))
  return broken.length ? 1 : 0
}

export const transfer: Record<string, Command> = { import: importCommand, export: exportCommand }
