// A kind's file as its editor changes it: statuses in order, and fields that say what they hold in one choice.
import { isMap, isScalar, isSeq, parse, stringify, type Document, type YAMLMap } from "yaml"
import { setAt } from "../edit/file/ops.ts"
import { edit, isRaw, keyOf, root, type Plain, type Raw } from "../edit/model/doc.ts"
import { nameFromTitle } from "../model/new-flow.ts"
import { plainName } from "../data/format.ts"

export type Status = { id: string; title?: string; done: boolean }
export type Field = { name: string; spec: Raw }

/** `open` is short for `{ id: open }`. */
export const statusesOf = (data: Raw): Status[] =>
  (Array.isArray(data.statuses) ? data.statuses : []).map((one) => (isRaw(one) ? { id: String(one.id ?? ""), done: one.done === true, ...(typeof one.title === "string" ? { title: one.title } : {}) } : { id: String(one ?? ""), done: false }))

/** `amount: number` is short for `{ type: number }`. */
export const fieldsOf = (data: Raw): Field[] =>
  Object.entries(isRaw(data.fields) ? data.fields : {}).map(([name, spec]) => ({ name, spec: isRaw(spec) ? spec : { type: spec ?? "string" } }))

export const titleOf = (one: { id?: string; name?: string; title?: Plain; spec?: Raw }): string => {
  const title = one.spec ? one.spec.title : one.title
  return typeof title === "string" && title ? title : plainName(one.id ?? one.name ?? "")
}

/** What a field holds, as one choice instead of a type and a format. */
export const SHAPES = [
  { id: "text", name: "Text", hint: "A name or a few words", spec: { type: "string" } },
  { id: "long", name: "Long text", hint: "Several lines", spec: { type: "string", format: "multiline" } },
  { id: "choice", name: "One of a list", hint: "Picked from words you set", spec: { type: "string", enum: ["First", "Second"] } },
  { id: "number", name: "Number", hint: "With a unit if you like", spec: { type: "number" } },
  { id: "money", name: "Money", hint: "An amount in a currency", spec: { type: "number", format: "money", unit: "EUR" } },
  { id: "percent", name: "Percent", spec: { type: "number", format: "percent" } },
  { id: "date", name: "Date", hint: "It can be a deadline", spec: { type: "string", format: "date" } },
  { id: "datetime", name: "Date and time", spec: { type: "string", format: "datetime" } },
  { id: "yes", name: "Yes or no", spec: { type: "boolean" } },
  { id: "link", name: "Another record", hint: "A link to a record of any kind", spec: { type: "link", kind: "" } },
  { id: "list", name: "List of words", spec: { type: "json", format: "list" } },
  { id: "email", name: "Email address", spec: { type: "string", format: "email" } },
  { id: "url", name: "Web address", spec: { type: "string", format: "url" } },
] as const
export type ShapeId = (typeof SHAPES)[number]["id"]

/** Undefined for what only the file can say, such as a number with an enum. */
export function shapeOf(spec: Raw): ShapeId | undefined {
  if (Array.isArray(spec.enum)) return spec.type === "string" && !spec.format ? "choice" : undefined
  return SHAPES.find((s) => s.id !== "choice" && s.spec.type === spec.type && ("format" in s.spec ? s.spec.format : undefined) === spec.format)?.id
}
export const shapeName = (spec: Raw): string => SHAPES.find((s) => s.id === shapeOf(spec))?.name ?? [spec.type, spec.format].filter(Boolean).join(", ")

/** What says how a value looks. It goes when the field comes to hold something else; the title and the rest stay. */
const LOOK = ["type", "format", "unit", "enum", "items", "kind", "many", "deadline", "default", "when", "min", "max", "share_of", "unit_from"]

export function setShape(source: string, name: string, before: Raw, id: ShapeId): string {
  if (shapeOf(before) === id) return source
  const next = SHAPES.find((s) => s.id === id)!.spec as unknown as Raw
  const keeps = (key: string) => key === "deadline" && before.deadline === true && (id === "date" || id === "datetime")
  let out = setAt(source, ["fields", name, "type"], next.type)
  for (const key of LOOK) if (key !== "type" && !keeps(key)) out = setAt(out, ["fields", name, key], key in next && next[key] !== "" ? next[key] : undefined)
  return out
}

/** What `except` of a share names, also written as one word. */
export const exceptOf = (share: Raw | undefined): string[] => (Array.isArray(share?.except) ? share.except.map(String) : typeof share?.except === "string" ? [share.except] : [])

/** Any key of a status, also of one written as a word alone. A new id is followed by the shares that leave the status out. */
export function setStatus(source: string, index: number, key: "id" | "title" | "done", value: Plain | undefined): string {
  const whole = edit(source, (doc) => {
    const list = root(doc).get("statuses", true)
    if (!isSeq(list) || !isScalar(list.items[index])) return
    const map = doc.createNode({ id: list.items[index].value }) as YAMLMap
    map.flow = true
    list.items[index] = map
  })
  const was = key === "id" ? statusesOf(parse(source) as Raw)[index]?.id : undefined
  let out = setAt(whole, ["statuses", index, key], value)
  if (was === undefined || typeof value !== "string") return out
  for (const { name, spec } of fieldsOf(parse(source) as Raw)) {
    const left = exceptOf(isRaw(spec.share_of) ? spec.share_of : undefined)
    if (left.includes(was)) out = setAt(out, ["fields", name, "share_of", "except"], left.map((id) => (id === was ? value : id)))
  }
  return out
}

const fieldMap = (doc: Document): YAMLMap | undefined => { const map = root(doc).get("fields", true); return isMap(map) ? map : undefined }

export const moveField = (source: string, from: number, to: number): string => edit(source, (doc) => {
  const items = fieldMap(doc)?.items
  if (items && from !== to && from >= 0 && to >= 0 && from < items.length && to < items.length) items.splice(to, 0, ...items.splice(from, 1))
})

export const removeField = (source: string, name: string): string => {
  const out = edit(source, (doc) => { fieldMap(doc)?.delete(name) })
  return edit(out, (doc) => {
    if (root(doc).get("title_field") === name) root(doc).delete("title_field")
    for (const other of fieldMap(doc)?.items ?? []) if (isMap(other.value) && other.value.get("unit_from") === name) other.value.delete("unit_from")
  })
}

/** The name in files, not the title. The field that gives records their title is followed. */
export const renameField = (source: string, from: string, to: string): string => edit(source, (doc) => {
  const map = fieldMap(doc)
  const pair = map?.items.find((one) => keyOf(one) === from)
  if (!pair || map!.items.some((one) => keyOf(one) === to)) return
  pair.key = doc.createNode(to)
  if (root(doc).get("title_field") === from) root(doc).set("title_field", to)
  if (root(doc).get("after") === from) root(doc).set("after", to)
  const repeat = root(doc).get("repeat", true)
  if (isMap(repeat)) for (const key of ["from", "every", "until"]) if (repeat.get(key) === from) repeat.set(key, to)
  for (const other of map!.items) {
    const share = isMap(other.value) ? other.value.get("share_of", true) : undefined
    if (isMap(share) && share.get("link") === from) share.set("link", to)
    if (isMap(other.value) && other.value.get("unit_from") === from) other.value.set("unit_from", to)
  }
})

const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/
/** Names every record has already. */
const RESERVED = ["id", "kind", "title", "status", "body", "created_at", "updated_at", "updated_by", "fields", "hash"]

/** What a title is called in files: "Due on" is due_on. */
export const nameOf = (title: string, taken: string[], join = "_"): string => {
  const plain = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, join).replace(/^[^a-z]+/, "").replace(/[_-]+$/, "").slice(0, 40) || "field"
  const used = [...taken, ...RESERVED]
  let name = plain
  for (let n = 2; used.includes(name); n++) name = `${plain}${join}${n}`
  return name
}

export function fieldNameProblem(name: string, others: string[]): string {
  if (!NAME.test(name)) return "Use letters, digits, - and _, starting with a letter."
  if (RESERVED.includes(name)) return `Every record has “${name}” already.`
  return others.includes(name) ? "Another field has this name." : ""
}

/** A title is written only when the name does not say it already. */
const titled = (title: string, name: string): Raw => (plainName(name) === title ? {} : { title })

export function addField(source: string, title: string, shape: ShapeId): { source: string; name: string } {
  const name = nameOf(title, fieldNames(source))
  const spec = { ...titled(title, name), ...(SHAPES.find((s) => s.id === shape)!.spec as unknown as Raw) }
  const out = edit(source, (doc) => {
    const map = fieldMap(doc)
    const node = doc.createNode(spec) as YAMLMap
    node.flow = true
    if (map) { if (!map.items.length) map.flow = false; map.set(doc.createNode(name), node) }
    else { const made = doc.createNode({}) as YAMLMap; made.flow = false; made.set(doc.createNode(name), node); root(doc).set(doc.createNode("fields"), made) }
  })
  return { source: out, name }
}

function fieldNames(source: string): string[] {
  const names: string[] = []
  edit(source, (doc) => { names.push(...(fieldMap(doc)?.items.map(keyOf) ?? [])) })
  return names
}

export const newStatus = (title: string, taken: string[]): Raw => { const id = nameOf(title, taken, "-"); return { id, ...titled(title, id) } }

/** One record of the kind, as buttons say it: "Field trips" is field-trip. */
export const kindNameOf = (title: string): string => {
  const name = nameFromTitle(title)
  if (/[^aeiou]ies$/.test(name)) return `${name.slice(0, -3)}y`
  if (/(ch|sh|ss|x)es$/.test(name)) return name.slice(0, -2)
  return /[^sui]s$/.test(name) ? name.slice(0, -1) : name
}

/** Capitals of the title that no other kind has: "Field trips" is FT, or FT2. */
export function freePrefix(title: string, taken: string[]): string {
  const words = title.normalize("NFKD").toUpperCase().replace(/[^A-Z0-9 ]/g, "").split(/\s+/).filter((w) => /^[A-Z]/.test(w))
  const letters = words.join("")
  for (let n = 3; n <= Math.min(6, letters.length); n++) if (!taken.includes(letters.slice(0, n))) return letters.slice(0, n)
  const short = letters.slice(0, 3) || "REC"
  for (let n = 2; ; n++) if (!taken.includes(`${short}${n}`) && (n > 2 || letters.length >= 3 || taken.includes(short))) return `${short}${n}`; else if (!taken.includes(short)) return short
}

export const newKind = (title: string, prefix: string): string =>
  `${stringify({ version: 1, title, prefix }, { lineWidth: 0 })}statuses:\n  - { id: open }\n  - { id: done, done: true }\nfields:\n  owner: { type: string }\n  due: { type: string, format: date, deadline: true }\n`
