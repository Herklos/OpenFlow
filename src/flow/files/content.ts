// Between the text of a file and the value of a node, by format.
import { parse, stringify } from "yaml"
import { isObject } from "../def/expr-eval.ts"
import type { FileColumn, FileFormat, FileNode, Json } from "../types.ts"
import { readIcs, writeIcs } from "./calendar/ics.ts"
import { csvLine, stripBom } from "./csv.ts"
import { writeEml } from "./mail/write.ts"
import { FileError } from "./paths.ts"
import { convert, readTable } from "./table.ts"
import { xmlProblem } from "./xml.ts"

const bad = (message: string) => new FileError("invalid_file", message)

const FRONT = /^---\r?\n([\s\S]*?)(?:\r?\n)?---[ \t]*(?:\r?\n|$)/

function fromCsv(node: FileNode, text: string, delimiter: string | undefined): Json {
  const table = readTable(text, { delimiter, header: node.header, names: node.columns?.map((c) => c.name) })
  const wanted: FileColumn[] = node.columns ?? table.columns.map((name) => ({ name, type: "string" }))
  const absent = table.columns.length ? wanted.find((c) => !table.columns.includes(c.name)) : undefined
  if (absent) throw bad(`there is no column "${absent.name}": the first row has ${table.columns.join(", ")}`)
  return table.rows.map(({ row, cells }) => Object.fromEntries(wanted.map(({ name, type }) => {
    const read = convert(type, cells[name] ?? "", table.delimiter)
    if ("problem" in read) throw bad(`row ${row}, column "${name}": ${read.problem}`)
    return [name, read.value]
  })))
}

export function decode(node: FileNode, format: FileFormat, source: string, name: string): Json {
  const text = stripBom(source)
  try {
    if (format === "text") return text
    if (format === "ics") return readIcs(source) as unknown as Json
    if (format === "csv") return fromCsv(node, text, node.delimiter ?? (name.toLowerCase().endsWith(".tsv") ? "\t" : undefined))
    if (format === "json") return JSON.parse(text) as Json
    if (format === "yaml") return (parse(text, { maxAliasCount: 50 }) ?? null) as Json
    const front = FRONT.exec(text)
    const map: unknown = front ? parse(front[1]!, { maxAliasCount: 50 }) ?? {} : {}
    if (!isObject(map)) throw bad("the front matter is not a map")
    return { front: map, body: front ? text.slice(front[0].length).replace(/^\r?\n/, "") : text }
  } catch (error) {
    throw bad(`${name}: ${(error as Error).message.split("\n")[0]}`)
  }
}

const asText = (value: Json) => (value === null ? "" : typeof value === "string" ? value : JSON.stringify(value, null, 2))

/** The rows of `content`, and the columns they are written in. */
function rows(node: FileNode, content: Json, existing?: string[]): { names: string[]; rows: Json[][] } {
  if (content === null) content = []
  if (!Array.isArray(content) || !content.every((row) => isObject(row) || Array.isArray(row))) {
    throw bad("`content` of a CSV file must be a list of rows, each a map or a list: give the value, such as \"{{ nodes.find.output }}\"")
  }
  const keys = [...new Set(content.flatMap((row) => (isObject(row) ? Object.keys(row) : [])))]
  const names = existing ?? node.columns?.map((c) => c.name) ?? keys
  const extra = existing && keys.find((key) => !names.includes(key))
  if (extra !== undefined) throw bad(`the file has no column "${extra}": its columns are ${names.join(", ")}`)
  return { names, rows: content.map((row) => (Array.isArray(row) ? row : names.map((name) => (row as Record<string, Json>)[name] ?? null))) }
}

/** `append` to an existing CSV keeps its columns and delimiter and adds no second first row. */
export function encodeCsv(node: FileNode, content: Json, name: string, before?: string): { text: string; rows: number } {
  const table = before?.trim() ? readTable(before, { delimiter: node.delimiter, header: node.header, names: node.columns?.map((c) => c.name) }) : undefined
  const delimiter = node.delimiter ?? table?.delimiter ?? (name.toLowerCase().endsWith(".tsv") ? "\t" : ",")
  const out = rows(node, content, table?.columns)
  const header = !table && node.header !== false && out.names.length ? [csvLine(out.names, delimiter)] : []
  return { text: [...header, ...out.rows.map((row) => csvLine(row, delimiter))].map((line) => `${line}\n`).join(""), rows: out.rows.length }
}

export function encode(node: FileNode, format: FileFormat, content: Json, name: string): { text: string; rows?: number } {
  if (format === "csv") return encodeCsv(node, content, name)
  if (format === "ics") return { text: writeIcs(content) }
  if (format === "eml") return { text: writeEml(content) }
  if (format === "json") return { text: `${JSON.stringify(content, null, 2)}\n` }
  if (format === "yaml") return { text: stringify(content) }
  if (format === "markdown" && isObject(content) && typeof content.body === "string") {
    const front = isObject(content.front) && Object.keys(content.front).length ? `---\n${stringify(content.front)}---\n\n` : ""
    return { text: front + content.body }
  }
  const text = asText(content)
  const wrong = /\.xml$/i.test(name) ? xmlProblem(text) : undefined
  if (wrong) throw bad(`${name} would not be valid XML, ${wrong}`)
  return { text }
}
