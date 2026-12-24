// `record <id>`, `record new`, `record set` and `record delete`.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fromText } from "../../records/fields.ts"
import type { RecordGesture } from "../../records/gesture.ts"
import { backlinks } from "../../records/links.ts"
import { getRecord, kindOfId, problemText, relativeFile } from "../../records/store.ts"
import type { Json, KindDef } from "../../types.ts"
import { clean, CliError, oneLine, pairs, parse, projectRoot, QUEUED, USAGE, type Command, type Context } from "../common.ts"
import { defOf, kindsOf, plain, valueText } from "./common.ts"
import { writeRecord } from "./write.ts"

function show(context: Context, root: string, id: string, json: boolean): number {
  const all = kindsOf(context, root)
  const def = kindOfId(all, id)
  const found = getRecord(root, def, id)
  if (!found) throw new CliError(`no record ${id}`)
  const { record, problems } = found
  const links = backlinks(root, all, def.name, id)
  if (json) {
    context.out(JSON.stringify({ record: plain(record), links, problems }, null, 2))
    return 0
  }
  context.out(`${record.id}  ${oneLine(record.title)}`)
  context.out(`  kind: ${def.name}   status: ${record.status}   hash: ${record.hash.slice(0, 12)}`)
  const dates = [record.created_at && `created ${record.created_at}`, record.updated_at && `updated ${record.updated_at}`, record.updated_by && `by ${record.updated_by}`].filter(Boolean)
  if (dates.length) context.out(`  ${dates.join("  ")}`)
  context.out(`  file: ${relativeFile(def.name, id)}`)
  for (const [name, value] of Object.entries(record.fields)) context.out(`  ${name}: ${clean(valueText(value))}`)
  for (const link of links) context.out(`  linked from ${link.id} (${link.field}): ${oneLine(link.title, 80)}`)
  if (record.body) context.out(`\n${clean(record.body)}`)
  for (const p of problems) context.err(clean(problemText(p)))
  return 0
}

/** `name=value` as typed, read with the type of the field. An empty value clears it. */
function values(def: KindDef, list: string[]): Record<string, Json> {
  const bare = list.find((item) => item.indexOf("=") < 1)
  if (bare !== undefined) throw new CliError(`give values as name=value, such as title=${JSON.stringify(bare)}: got ${bare}`)
  return Object.fromEntries(Object.entries(pairs(list, "record")).map(([name, text]) => {
    const spec = Object.hasOwn(def.fields, name) ? def.fields[name] : undefined
    return [name, spec ? fromText(spec, text) : text]
  }))
}

async function apply(context: Context, root: string, gesture: RecordGesture): Promise<number> {
  const result = await writeRecord(root, gesture)
  if (!result) {
    context.out(QUEUED.replace("no host is running, start `openflow up` to apply it", "the running host has not answered yet"))
    return 2
  }
  if (!result.ok) throw new CliError(result.message)
  const id = (result.data as { id: string }).id
  context.out(gesture.action === "create" ? `created ${id} (${relativeFile(gesture.kind, id)})` : `${gesture.action === "delete" ? "deleted" : "updated"} ${id}`)
  return 0
}

const ACTIONS = ["new", "set", "delete"]

export const record: Command = async (context, argv) => {
  const args = parse(argv, { status: "string", body: "string", "body-file": "string", base: "string", json: "boolean" }, 1, 200, USAGE.record)
  const root = projectRoot(context.cwd)
  const [first, second, ...rest] = args.args as [string, ...string[]]
  const file = args.text("body-file")
  const body = file === undefined ? args.text("body") : readFileSync(file === "-" ? 0 : resolve(context.cwd, file), "utf8")
  const status = args.text("status")
  const base = args.text("base")

  /** Ids are written in capitals; typing them so is not required. */
  const typed = (id: string) => id.toUpperCase()
  if (!ACTIONS.includes(first)) {
    if (second !== undefined) throw new CliError(`usage: openflow ${USAGE.record}`)
    return show(context, root, typed(first), args.flag("json"))
  }
  if (second === undefined) throw new CliError(`usage: openflow ${USAGE.record}`)
  const all = kindsOf(context, root)
  if (first === "new") {
    const def = defOf(all, second)
    const fields = { ...values(def, rest), ...(status === undefined ? {} : { status }) }
    return apply(context, root, { type: "record", action: "create", kind: def.name, fields, ...(body === undefined ? {} : { body }) })
  }
  const id = typed(second)
  const def = kindOfId(all, id)
  const common = { type: "record" as const, kind: def.name, id, ...(base === undefined ? {} : { base }) }
  if (first === "delete") {
    if (rest.length || body !== undefined || status !== undefined) throw new CliError(`usage: openflow ${USAGE.record}`)
    return apply(context, root, { ...common, action: "delete" })
  }
  const fields = { ...values(def, rest), ...(status === undefined ? {} : { status }) }
  if (!Object.keys(fields).length && body === undefined) throw new CliError("nothing to change: give name=value, --status or --body")
  return apply(context, root, { ...common, action: "update", fields, ...(body === undefined ? {} : { body }) })
}
