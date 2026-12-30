// .flows/kinds/<kind>.yaml: what a record of a kind holds.
import { createHash } from "node:crypto"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { setMatcher } from "../def/functions/matches.ts"
import { at, didYouMean, ID, knownKeys, Problems, Reader, readFlowFile, readYaml } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { inputSpecs } from "../def/spec.ts"
import { checkUnits } from "../def/value/unit.ts"
import type { FieldSpec, Json, KindDef, LoadedKind, RecordStatus, Repeat } from "../types.ts"
import { RESERVED } from "./fields.ts"
import { matchRecords } from "./merge/match.ts"
import { checkShareTargets, checkShares, shareOf } from "./limits/share-spec.ts"
import { repeatOfKind } from "../calendar/repeat-kind.ts"
import { setRepeats } from "../calendar/repeat.ts"

export const KIND_NAME = /^[a-z][a-z0-9_-]{0,63}$/
const PREFIX = /^[A-Z][A-Z0-9]{0,9}$/
/** `openflow records check`, `import` and `export` are commands. */
const TAKEN_NAMES = ["check", "import", "export", "forget", "about", "purge", "due-to-delete", "merge", "duplicates"]

function statuses(problems: Problems, raw: Json | undefined): RecordStatus[] {
  if (!Array.isArray(raw) || !raw.length) {
    problems.error("statuses", "needs a list such as [{id: open}, {id: done, done: true}]; a new record gets the first")
    return []
  }
  const seen = new Set<string>()
  return raw.flatMap((item, i): RecordStatus[] => {
    const where = at("statuses", i)
    if (!isObject(item) && typeof item !== "string") {
      problems.error(where, "needs a string, or a map with an id")
      return []
    }
    const map: Record<string, Json> = typeof item === "string" ? { id: item } : item
    knownKeys(problems, where, map, ["id", "title", "done"])
    const reader = new Reader(problems, where, map)
    const id = reader.string("id")
    if (id === undefined || !ID.test(id)) problems.error(where, "needs an id of [a-z][a-z0-9_-]*")
    else if (seen.has(id)) problems.error(where, `duplicate status "${id}"`)
    if (id === undefined) return []
    seen.add(id)
    const status: RecordStatus = { id }
    const title = reader.string("title")
    if (title !== undefined) status.title = title
    const done = reader.boolean("done")
    if (done !== undefined) status.done = done
    return [status]
  })
}

function field(problems: Problems, name: string, raw: Json): FieldSpec {
  const where = at("fields", name)
  if (RESERVED.includes(name)) problems.error(where, `"${name}" is a name every record has already; choose another`)
  if (!isObject(raw)) return inputSpecs(problems, "fields", { [name]: raw })[name]!
  if (raw.type !== "link") {
    const { deadline, share_of: share, unit_from: from, ...rest } = raw
    const spec: FieldSpec = inputSpecs(problems, "fields", { [name]: rest })[name]!
    if (share !== undefined) spec.share_of = shareOf(problems, at(where, "share_of"), spec.type, share)
    if (typeof from === "string") spec.unit_from = from
    else if (from !== undefined) problems.error(at(where, "unit_from"), "names the text field that holds the unit, such as currency")
    if (deadline === undefined) return spec
    if (typeof deadline !== "boolean") problems.error(at(where, "deadline"), "must be true or false")
    else if (deadline && spec.format !== "date" && spec.format !== "datetime") problems.error(at(where, "deadline"), "only goes with `format: date` or `datetime`")
    return deadline === true ? { ...spec, deadline } : spec
  }
  knownKeys(problems, where, raw, ["type", "kind", "title", "many", "description", "required", "personal", "like"])
  const reader = new Reader(problems, where, raw)
  const kind = reader.string("kind")
  if (kind === undefined) problems.error(at(where, "kind"), "is required: the kind the link points to")
  const spec: FieldSpec = { type: "link", kind: kind ?? "" }
  const title = reader.string("title")
  if (title !== undefined) spec.title = title
  const many = reader.boolean("many")
  if (many !== undefined) spec.many = many
  const description = reader.string("description")
  if (description !== undefined) spec.description = description
  const required = reader.boolean("required")
  if (required !== undefined) spec.required = required
  if (reader.boolean("personal")) spec.personal = true
  if (reader.boolean("like")) spec.like = true
  return spec
}

function personalParts(problems: Problems, top: Reader, def: KindDef) {
  const parts = top.strings("personal")
  if (!parts) return
  const other = parts.find((part) => part !== "title" && part !== "body")
  if (other !== undefined) return problems.error("personal", `lists title and body; a field says \`personal: true\` itself, not "${other}"`)
  def.personal = parts as ("title" | "body")[]
}

function retention(problems: Problems, top: Reader, def: KindDef) {
  const keep = top.string("keep_for")
  const after = top.string("after")
  if (keep === undefined) {
    if (after !== undefined) problems.error("after", "only goes with `keep_for`, such as `keep_for: 180d`")
    return
  }
  const days = /^([1-9]\d{0,4})d$/.exec(keep.trim())
  if (!days) return problems.error("keep_for", 'must be a number of days such as "180d"')
  def.keep_for_days = Number(days[1])
  if (after === undefined) return
  const dates = Object.entries(def.fields).flatMap(([name, spec]) => (spec.type === "string" && (spec.format === "date" || spec.format === "datetime") ? [name] : []))
  if (after !== "status" && after !== "updated" && !dates.includes(after)) problems.error("after", `is updated, status (since the record was done) or a field with format date${didYouMean(after, ["updated", "status", ...dates])}`)
  def.after = after
}

function build(problems: Problems, raw: Record<string, Json>, name: string): KindDef {
  knownKeys(problems, "", raw, ["version", "name", "title", "description", "prefix", "statuses", "fields", "title_field", "personal", "keep_for", "after", "repeat"])
  const top = new Reader(problems, "", raw)
  if (top.get("version") !== 1) problems.error("version", 'must be 1: add "version: 1"')
  if (top.get("name") !== undefined && top.get("name") !== name) problems.error("name", `the file name is the kind name, "${name}"`)
  const prefix = top.string("prefix")
  if (prefix === undefined) problems.error("prefix", `is required, such as ${name.replace(/[^a-z]/g, "").slice(0, 3).toUpperCase() || "REC"}: ids are <prefix>-1, <prefix>-2`)
  else if (!PREFIX.test(prefix)) problems.error("prefix", "must be capital letters and digits, such as INV (at most 10)")
  const fields = Object.fromEntries(Object.entries(top.object("fields") ?? {}).map(([key, value]) => [key, field(problems, key, value)]))
  const titleField = top.string("title_field") ?? "title"
  if (titleField !== "title" && fields[titleField]?.type !== "string") problems.error("title_field", `names no string field of this kind${didYouMean(titleField, Object.keys(fields))}`)
  const def: KindDef = { version: 1, name, prefix: prefix ?? "", statuses: statuses(problems, top.get("statuses")), fields, title_field: titleField }
  const title = top.string("title")
  if (title !== undefined) def.title = title
  const description = top.string("description")
  if (description !== undefined) def.description = description
  checkShares(problems, def)
  checkUnits(problems, def)
  personalParts(problems, top, def)
  retention(problems, top, def)
  repeatOfKind(problems, top.get("repeat"), def)
  return def
}

function parse(source: string, name: string): { kind: LoadedKind; problems: Problems; def?: KindDef } {
  const problems = new Problems()
  const kind: LoadedKind = { name, file: `.flows/kinds/${name}.yaml`, problems: problems.list, hash: createHash("sha256").update(source).digest("hex") }
  if (!KIND_NAME.test(name) || TAKEN_NAMES.includes(name)) problems.error("", `invalid kind name "${name}": use [a-z][a-z0-9_-]*, and not ${TAKEN_NAMES.join(", ")}`)
  const raw = readYaml(problems, source)
  return { kind, problems, def: raw && build(problems, raw, name) }
}

let held: Map<string, LoadedKind[]> | undefined

/** Every record node of every flow asks for the kinds: within `read`, which must not wait, they are read once. */
export function holdingKinds<T>(read: () => T): T {
  if (held) return read()
  held = new Map()
  try { return read() } finally { held = undefined }
}

/** Reads with these kinds in place of the ones on disk, to see what they would do to flows and domains. */
export function withKinds<T>(root: string, kinds: LoadedKind[], read: () => T): T {
  const before = held
  held = new Map([[root, kinds]])
  try { return read() } finally { held = before }
}

/** Every kind as it would be with this text for one of them. */
export const draftKinds = (root: string, draft: { name: string; source: string }): LoadedKind[] => readKinds(root, draft)

/** Unchanged files are not parsed again. */
let last: { key: string; kinds: LoadedKind[] } | undefined

export const repeatsOf = (kinds: LoadedKind[]): Record<string, Repeat> =>
  Object.fromEntries(kinds.flatMap((kind) => (kind.def?.repeat ? [[kind.name, kind.def.repeat]] : [])))

/** Every kind file, the broken ones with their problems and no `def`. */
export function loadKinds(root: string): LoadedKind[] {
  setMatcher((kind, given) => matchRecords(root, loadKinds(root), kind, given))
  const known = held?.get(root)
  if (known) return known
  const kinds = readKinds(root)
  setRepeats(repeatsOf(kinds))
  held?.set(root, kinds)
  return kinds
}

function readKinds(root: string, draft?: { name: string; source: string }): LoadedKind[] {
  let files: string[] = []
  try {
    files = readdirSync(join(root, ".flows", "kinds")).filter((file) => file.endsWith(".yaml")).sort()
  } catch { /* no kinds yet */ }
  const own = draft && `${draft.name}.yaml`
  if (own && !files.includes(own)) files = [...files, own].sort()
  const sources = files.map((file) => ({ file, read: file === own ? { text: draft!.source } : readFlowFile(root, "kinds", file) }))
  const key = JSON.stringify([root, sources])
  if (last?.key === key) return last.kinds
  const all = sources.map(({ file, read }) => {
    const name = file.slice(0, -".yaml".length)
    if ("text" in read) return parse(read.text, name)
    const problems = new Problems()
    problems.error("", read.error)
    return { kind: { name, file: `.flows/kinds/${file}`, problems: problems.list, hash: "" } as LoadedKind, problems, def: undefined }
  })
  const names = all.map((one) => one.kind.name)
  const prefixes = new Map<string, string>()
  // A draft comes last, so that a prefix taken twice is its own mistake.
  for (const { kind, problems, def } of draft ? [...all].sort((a, b) => Number(a.kind.name === draft.name) - Number(b.kind.name === draft.name)) : all) {
    if (!def) continue
    for (const [key, spec] of Object.entries(def.fields)) {
      if (spec.type === "link" && spec.kind && !names.includes(spec.kind)) problems.error(`fields.${key}.kind`, `unknown kind "${spec.kind}"${didYouMean(spec.kind, names)}`)
    }
    const other = def.prefix ? prefixes.get(def.prefix) : undefined
    if (other) problems.error("prefix", `"${def.prefix}" is already the prefix of kind "${other}"`)
    else prefixes.set(def.prefix, kind.name)
  }
  checkShareTargets(all)
  for (const { kind, problems, def } of all) {
    problems.place()
    if (def && !problems.failed) kind.def = def
  }
  const kinds = all.map((one) => one.kind)
  if (!draft) last = { key, kinds }
  return kinds
}
