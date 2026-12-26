// The text of .flows/records/<kind>/<id>.md: YAML front matter, then the body in Markdown, which is never reformatted.
import { isMap, isScalar, parse, parseDocument, stringify, type YAMLMap } from "yaml"
import { locate } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { Json, KindDef } from "../types.ts"

/** The attempt that created a record, so that running it again finds it. */
/** `via`: in a subflow, the calls that led here, the same when the subflow is run again. */
export type Source = { run: string; node: string; index?: number; visit: number; via?: string }

export type Parts = { front: Record<string, Json>; yaml: string; body: string; eol: string }
export type Broken = { message: string; line?: number; column?: number }

const FENCE = /^---[ \t]*\r?\n([\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/
const YAML_OPTIONS = { lineWidth: 0 }

export function split(text: string): Parts | Broken {
  const match = FENCE.exec(text)
  if (!match) return { message: 'a record starts with front matter between two "---" lines', line: 1, column: 1 }
  const yaml = match[1] ?? ""
  let front: unknown
  try {
    front = parse(yaml, { maxAliasCount: 20, prettyErrors: true }) ?? {}
  } catch (error) {
    const at = (error as { linePos?: { line: number; col: number }[] }).linePos?.[0]
    // The first line of the file is the opening fence.
    return { message: `YAML: ${(error as Error).message.split("\n")[0]!.replace(/ at line \d+, column \d+:?$/, "")}`, ...(at ? { line: at.line + 1, column: at.col } : {}) }
  }
  if (!isObject(front)) return { message: "the front matter must be a map", line: 2, column: 1 }
  const eol = match[0].includes("\r\n") ? "\r\n" : "\n"
  return { front, yaml, body: text.slice(match[0].length), eol }
}

/** Where `path` (such as `fields.amount`) is written in the file. */
export function lineOf(yaml: string, path: string): { line: number; column: number } {
  const at = locate(yaml)(path)
  return { line: at.line + 1, column: at.column }
}

/** A body is stored with one newline at its end and read without it. */
export const storedBody = (body: string) => (body === "" || body.endsWith("\n") ? body : `${body}\n`)
export const readBody = (body: string) => body.replace(/\r?\n$/, "")

export type NewFile = { title: string; status: string; now: string; by: string; source?: Source; fields: Record<string, Json>; body: string }

export function newFile(file: NewFile): string {
  const front = {
    title: file.title, status: file.status, created_at: file.now, updated_at: file.now, updated_by: file.by,
    ...(file.source ? { source: Object.fromEntries(Object.entries(file.source).filter(([, v]) => v !== undefined)) } : {}),
    fields: file.fields,
  }
  return `---\n${stringify(front, YAML_OPTIONS)}---\n${storedBody(file.body)}`
}

export type Change = { title?: string; status?: string; fields: Record<string, Json>; body?: string; now: string; by: string }

/** A new field goes where the kind declares it, so two people adding fields give the same file. */
function place(map: YAMLMap, key: string, value: unknown, order: string[]) {
  const names = map.items.map((pair) => String(isScalar(pair.key) ? pair.key.value : pair.key))
  if (names.includes(key)) return void map.set(key, value)
  map.set(key, value)
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
  const before = names.findIndex((name) => rank(name) > rank(key))
  if (before >= 0) map.items.splice(before, 0, map.items.pop()!)
}

/** Edits only what changed: comments, key order, quoting and the body stay as they were written. */
export function changedFile(parts: Parts, change: Change, def: KindDef): string {
  const document = parseDocument(parts.yaml)
  if (change.title !== undefined) document.set("title", change.title)
  if (change.status !== undefined) document.set("status", change.status)
  document.set("updated_at", change.now)
  document.set("updated_by", change.by)
  const entries = Object.entries(change.fields)
  if (entries.length) {
    let map = document.get("fields") as YAMLMap | undefined
    if (!isMap(map)) document.set("fields", (map = document.createNode({}) as YAMLMap))
    map.flow = false
    for (const [key, value] of entries) {
      if (value === null) map.delete(key)
      else place(map, key, typeof value === "object" ? document.createNode(value) : value, Object.keys(def.fields))
    }
    if (!map.items.length) map.flow = true
  }
  const yaml = document.toString(YAML_OPTIONS)
  const head = `---\n${yaml}---\n`
  return (parts.eol === "\n" ? head : head.replaceAll("\n", parts.eol)) + (change.body === undefined ? parts.body : storedBody(change.body))
}

/** The file with its status changed and fields under a new name. The values, their order and the comments stay. */
export function movedFile(parts: Parts, change: { status?: string; fields: Record<string, string>; now: string; by: string }): string {
  const document = parseDocument(parts.yaml)
  if (change.status !== undefined) document.set("status", change.status)
  document.set("updated_at", change.now)
  document.set("updated_by", change.by)
  const map = document.get("fields")
  if (isMap(map)) {
    for (const pair of map.items) {
      const name = String(isScalar(pair.key) ? pair.key.value : pair.key)
      if (Object.hasOwn(change.fields, name)) pair.key = document.createNode(change.fields[name])
    }
  }
  const head = `---\n${document.toString(YAML_OPTIONS)}---\n`
  return (parts.eol === "\n" ? head : head.replaceAll("\n", parts.eol)) + parts.body
}
