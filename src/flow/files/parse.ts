// The keys of a `file` node, checked when the flow is loaded, and what such a node puts out.
import { at, type Reader } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkTemplate } from "../def/refs.ts"
import { globProblem } from "../run/artifacts/glob.ts"
import type { FileAction, FileColumn, FileFormat, FileNode, Json, NodeBase, OutputSchema } from "../types.ts"
import { DELIMITERS } from "./csv.ts"
import { pathProblem } from "./paths.ts"
import { LANG, LANG_HINT, READ_DOCS, WRITE_DOCS } from "./convert/programs.ts"
import { columns } from "./table/columns.ts"

export const FILE_KEYS = ["action", "path", "glob", "format", "content", "to", "columns", "header", "delimiter", "worktree_of", "output", "template", "required", "lang", "ocr"]
export const ACTIONS: readonly FileAction[] = ["read", "write", "append", "list", "move", "copy"]
// A format read or written by code of its own lives in a subfolder of files/ and is listed here and in EXTENSIONS.
export const FORMATS: readonly FileFormat[] = ["text", "json", "yaml", "csv", "markdown", "pdf", "docx", "xlsx", "odt", "image", "html", "eml", "ics"]
const BINARY: readonly FileFormat[] = [...READ_DOCS, "image"]
export const isReadDoc = (format: FileFormat): format is (typeof READ_DOCS)[number] | "image" => BINARY.includes(format)
export const isWriteDoc = (format: FileFormat): format is (typeof WRITE_DOCS)[number] => (WRITE_DOCS as readonly string[]).includes(format)
const USED: Record<FileAction, string[]> = {
  read: ["glob", "format", "columns", "header", "delimiter", "output", "lang", "ocr"],
  write: ["format", "content", "columns", "header", "delimiter", "template"],
  append: ["format", "content", "columns", "header", "delimiter"],
  list: ["glob"],
  move: ["glob", "to"],
  copy: ["glob", "to"],
}
const EXTENSIONS: Record<string, FileFormat> = { csv: "csv", tsv: "csv", json: "json", yaml: "yaml", yml: "yaml", md: "markdown", markdown: "markdown", pdf: "pdf", docx: "docx", xlsx: "xlsx", odt: "odt", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", eml: "eml", ics: "ics" }

export const formatOf = (name: string): FileFormat => EXTENSIONS[/\.([a-z]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ""] ?? "text"

export function parseFileNode(ctx: NodeContext, reader: Reader, base: NodeBase, item: boolean, output: OutputSchema | undefined): FileNode {
  const { path, problems } = reader
  const action = reader.oneOf("action", ACTIONS)
  if (action === undefined && reader.get("action") === undefined) problems.error(at(path, "action"), `is required: ${ACTIONS.join(", ")}`)
  const node: FileNode = { ...base, type: "file", action: action ?? "read" }
  for (const key of ["path", "glob", "to", "worktree_of", "delimiter"] as const) {
    const text = reader.string(key)
    if (text !== undefined) node[key] = text
  }
  const format = reader.oneOf("format", FORMATS)
  if (format) node.format = format
  const ocr = reader.get("ocr")
  if (ocr === "off" || ocr === false) node.ocr = "off"
  else if (ocr !== undefined && ocr !== "on" && ocr !== true) problems.error(at(path, "ocr"), "is `off`, or left out to read scans where a program can")
  const lang = reader.string("lang")
  if (lang !== undefined) {
    node.lang = lang
    if (lang.includes("{{")) checkTemplate(ctx, at(path, "lang"), lang, { item })
    else if (!LANG.test(lang)) problems.error(at(path, "lang"), LANG_HINT)
  }
  const content = reader.get("content")
  if (content !== undefined) node.content = content
  const cols = columns(reader, at(path, "columns"))
  if (cols) node.columns = cols
  if (reader.boolean("header") === false) node.header = false
  const reference = reader.string("template")
  if (reference !== undefined) node.template = reference
  if (output) node.output = output
  if (reader.boolean("required") === false) node.required = false

  if (action) {
    for (const key of FILE_KEYS) {
      if (!["action", "path", "worktree_of", "required"].includes(key) && reader.get(key) !== undefined && !USED[action].includes(key)) problems.error(at(path, key), `\`${action}\` does not use "${key}"`)
    }
    if ((action === "write" || action === "append") && !Object.hasOwn(reader.value, "content")) problems.error(at(path, "content"), `\`${action}\` needs \`content\``)
    if ((action === "move" || action === "copy") && reader.get("to") === undefined) problems.error(at(path, "to"), `\`${action}\` needs \`to\`: the new path, or a folder ending in /`)
    const both = USED[action].includes("glob")
    if (reader.get("path") === undefined && !(both && reader.get("glob") !== undefined)) problems.error(at(path, "path"), both ? `\`${action}\` needs \`path\` or \`glob\`` : `\`${action}\` needs \`path\``)
    if (reader.get("path") !== undefined && reader.get("glob") !== undefined) problems.error(at(path, "glob"), "give `path` or `glob`, not both")
  }

  const writes = action === "write" || action === "append" || action === "move"
  for (const key of ["path", "to", "glob", "template"] as const) {
    const text = node[key]
    if (text === undefined) continue
    checkTemplate(ctx, at(path, key), text, { item })
    if (text.includes("{{")) continue
    const wrong = key === "glob" ? globProblem(text) : pathProblem(text.replace(/\/+$/, "") || ".", key === "to" || (writes && key === "path"))
    if (wrong) problems.error(at(path, key), wrong)
  }
  if (content !== undefined) checkTemplate(ctx, at(path, "content"), content, { item })

  const named = node.format ?? (node.path !== undefined && !/\}\}[^.]*$/.test(node.path) ? formatOf(node.path) : undefined)
  if (named) {
    const wrong = action === "read" && named === "html" ? "html is written, not read: read it as text"
      : action === "write" && BINARY.includes(named) && !isWriteDoc(named) ? `${named} can not be written: use ${WRITE_DOCS.join(", ")}`
        : action === "append" && (isWriteDoc(named) || BINARY.includes(named)) ? `${named} cannot be appended to: write it whole` : undefined
    if (wrong) problems.error(at(path, "format"), wrong)
    if (node.template !== undefined && !isWriteDoc(named)) problems.error(at(path, "template"), `is for ${WRITE_DOCS.join(", ")}, and this is ${named}`)
  }
  if (named && named !== "csv") {
    for (const key of ["columns", "header", "delimiter"]) if (reader.get(key) !== undefined) problems.error(at(path, key), `is for CSV, and this is ${named}`)
  }
  if (action === "append" && (named === "json" || named === "yaml")) problems.error(at(path, "format"), `${named} cannot be appended to: use text, markdown or csv, or read, change and write the file`)
  if (action === "append" && (named === "eml" || named === "ics")) problems.error(at(path, "format"), `${named} cannot be appended to: write the whole file`)
  if (output && named && named !== "json" && named !== "yaml") problems.error(at(path, "output"), `describes what a json or yaml file holds; this is ${named}${named === "csv" ? ": use `columns`" : ""}`)
  if (node.delimiter !== undefined && !(DELIMITERS as readonly string[]).includes(node.delimiter)) problems.error(at(path, "delimiter"), 'must be ",", ";" or a tab ("\\t")')
  if (node.header === false && !node.columns) problems.error(at(path, "header"), "without a first row of names, give `columns`")
  return node
}

type Shape = { type?: string; properties?: Record<string, Shape>; required?: string[]; items?: Shape }

const object = (...names: string[]): Shape => ({ type: "object", properties: Object.fromEntries(names.map((name) => [name, {}])) })

function contentShape(node: FileNode, format: FileFormat | undefined): Shape {
  if (format === "csv") {
    const properties = node.columns && Object.fromEntries(node.columns.map((c) => [c.name, { type: c.type === "number" || c.type === "boolean" ? c.type : c.type === "json" ? undefined : "string" }]))
    return { type: "array", items: properties ? { type: "object", properties } : {} }
  }
  if (format === "markdown") return { type: "object", properties: { front: {}, body: { type: "string" } } }
  if (format === "text") return { type: "string" }
  if (format === "xlsx") return { type: "object", properties: { sheets: { type: "array", items: { type: "object", properties: { name: { type: "string" }, columns: { type: "array" }, rows: { type: "array" } } } }, text: { type: "string" }, scanned: { type: "boolean" }, reason: { type: "string" } } }
  if (format === "image") return object("path", "name", "size", "type", "width", "height", "text", "scanned", "ocr", "reason")
  if (format && BINARY.includes(format)) return { type: "object", properties: { text: { type: "string" }, scanned: { type: "boolean" }, ocr: { type: "boolean" }, reason: { type: "string" } } }
  if (format === "eml") return object("from", "to", "cc", "subject", "date", "message_id", "in_reply_to", "references", "text", "html", "attachments")
  if (format === "ics") return { type: "array", items: object("id", "title", "start", "end", "all_day", "zone", "location", "description", "status", "repeats") }
  return node.output ?? {}
}

/** What the node is known to output, for the check of later expressions. */
export function fileShape(node: FileNode): Shape {
  const templated = (node.path ?? node.glob ?? "").includes("{{")
  const format = node.format ?? (templated ? undefined : formatOf((node.path ?? node.glob)!))
  if (node.action === "read") return node.glob === undefined ? contentShape(node, format) : { type: "array", items: { type: "object", properties: { path: { type: "string" }, name: { type: "string" }, content: contentShape(node, format) } } }
  if (node.action === "list") return { type: "array", items: object("path", "name", "size", "modified") }
  // A path made of a value may name several.
  if (node.action === "copy" && templated) return {}
  if (node.action === "move" || node.action === "copy") return node.glob === undefined ? object("from", "path") : { type: "array", items: object("from", "path") }
  return object("path", "bytes", "rows")
}

/** What a flow test puts out for a node it gives no step. */
export function fileDefault(node: FileNode): Json {
  if (node.action === "list" || node.glob !== undefined) return []
  const path = node.path ?? ""
  if (node.action === "move" || node.action === "copy") return { from: path, path: node.to ?? "" }
  if (node.action !== "read") return { path, bytes: 0, rows: 0 }
  const format = node.format ?? formatOf(path)
  if (format === "xlsx") return { sheets: [] }
  if (isReadDoc(format)) return { text: "", scanned: false }
  if (format === "eml") return { from: null, to: [], cc: [], subject: "", date: null, message_id: null, in_reply_to: null, references: [], text: "", attachments: [] }
  return format === "csv" || format === "ics" ? [] : format === "markdown" ? { front: {}, body: "" } : format === "text" ? "" : null
}
