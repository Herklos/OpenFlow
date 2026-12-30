// `record <id>`, `record new`, `record set`, `record delete`, `record note` and `record log`.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { signed } from "../../people/me.ts"
import { fromText } from "../../records/fields.ts"
import type { RecordGesture } from "../../records/gesture.ts"
import { backlinks } from "../../records/links.ts"
import { offers } from "../../records/merge/match.ts"
import { historyOf, readLog, type HistoryEntry } from "../../records/log.ts"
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
  if (record.id !== id && !json) context.out(`${id} was merged into ${record.id}:`)
  const links = backlinks(root, all, def.name, record.id)
  if (json) {
    context.out(JSON.stringify({ record: plain(record), links, problems }, null, 2))
    return 0
  }
  context.out(`${record.id}  ${oneLine(record.title)}`)
  context.out(`  kind: ${def.name}   status: ${record.status}   hash: ${record.hash.slice(0, 12)}`)
  const dates = [record.created_at && `created ${record.created_at}`, record.updated_at && `updated ${record.updated_at}`, record.updated_by && `by ${record.updated_by}`].filter(Boolean)
  if (dates.length) context.out(`  ${dates.join("  ")}`)
  context.out(`  file: ${relativeFile(def.name, record.id)}`)
  for (const [name, value] of Object.entries(record.fields)) context.out(`  ${name}: ${clean(valueText(value))}`)
  for (const link of links) context.out(`  linked from ${link.id} (${link.field}): ${oneLine(link.title, 80)}`)
  if (record.body) context.out(`\n${clean(record.body)}`)
  for (const p of problems) context.err(clean(problemText(p)))
  return 0
}

function change(name: string, [was, is]: [Json, Json]): string {
  if (name === "body") return "text changed"
  const said = (value: Json) => (value === null ? "nothing" : oneLine(valueText(value), 60))
  return `${name} from ${said(was)} to ${said(is)}`
}

function entryLines({ at, by, type, changes, text, from }: HistoryEntry): string[] {
  const what = type === "note" ? "note" : changes ? Object.entries(changes).map(([name, pair]) => change(name, pair)).join(", ") : type
  return [[at, oneLine(by, 40), from && `(on ${oneLine(from, 20)})`, clean(what)].filter(Boolean).join("  "), ...(text === undefined ? [] : clean(text).split("\n").map((line) => `    ${line}`))]
}

function history(context: Context, root: string, id: string, json: boolean): number {
  const def = kindOfId(kindsOf(context, root), id)
  const found = getRecord(root, def, id)
  if (!found) throw new CliError(`no record ${id}`)
  const { entries, problems } = readLog(root, def.name, found.record.id)
  const all = historyOf(found.record, entries)
  if (json) context.out(JSON.stringify({ history: all, problems }, null, 2))
  else {
    for (const entry of all) for (const line of entryLines(entry)) context.out(line)
    for (const p of problems) context.err(clean(problemText(p)))
  }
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

async function apply(context: Context, root: string, gesture: RecordGesture, then?: (id: string) => void): Promise<number> {
  const result = await writeRecord(root, signed(root, gesture))
  if (!result) {
    context.out(QUEUED.replace("no host is running, start `openflow up` to apply it", "the running host has not answered yet"))
    return 2
  }
  if (!result.ok) throw new CliError(result.message)
  const id = (result.data as { id: string }).id
  const done = { create: `created ${id} (${relativeFile(gesture.kind, id)})`, update: `updated ${id}`, delete: `deleted ${id}`, note: `added a note to ${id}` }
  context.out(done[gesture.action])
  then?.(id)
  return 0
}

/** A new record that looks like one that is there: said, and linked only when the person does it. */
function offer(context: Context, root: string, def: KindDef, id: string) {
  const all = kindsOf(context, root)
  const found = getRecord(root, def, id)?.record
  for (const { field, matches } of found ? offers(root, all, def, found.fields) : []) {
    context.out(`${id} may be about:`)
    for (const one of matches) context.out(clean(`  ${oneLine(one.label, 100)}`))
    context.out(`nothing is linked; to link: openflow record set ${id} ${field}=${matches[0]!.id}`)
  }
}

const ACTIONS = ["new", "set", "delete", "note", "log"]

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
  const only = first === "log" || first === "note"
  if (only && (status !== undefined || body !== undefined || base !== undefined || rest.length !== (first === "note" ? 1 : 0))) throw new CliError(`usage: openflow ${USAGE.record}`)
  if (first === "log") return history(context, root, typed(second), args.flag("json"))
  const all = kindsOf(context, root)
  if (first === "new") {
    const def = defOf(all, second)
    const fields = { ...values(def, rest), ...(status === undefined ? {} : { status }) }
    return apply(context, root, { type: "record", action: "create", kind: def.name, fields, ...(body === undefined ? {} : { body }) }, (id) => offer(context, root, def, id))
  }
  const id = typed(second)
  const def = kindOfId(all, id)
  // Said and written as the record it went into; a delete is left to refuse.
  const now = first === "delete" ? id : getRecord(root, def, id)?.record.id ?? id
  const common = { type: "record" as const, kind: def.name, id: now, ...(base === undefined ? {} : { base }) }
  if (first === "note") return apply(context, root, { ...common, action: "note", text: rest[0] })
  if (first === "delete") {
    if (rest.length || body !== undefined || status !== undefined) throw new CliError(`usage: openflow ${USAGE.record}`)
    return apply(context, root, { ...common, action: "delete" })
  }
  const fields = { ...values(def, rest), ...(status === undefined ? {} : { status }) }
  if (!Object.keys(fields).length && body === undefined) throw new CliError("nothing to change: give name=value, --status or --body")
  return apply(context, root, { ...common, action: "update", fields, ...(body === undefined ? {} : { body }) })
}
