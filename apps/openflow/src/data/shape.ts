// What a value is when no schema says: the guesses `Value` draws by.
import type { Json } from "../../../../src/flow/types.ts"

export type Obj = { [key: string]: Json }
export const isObj = (value: Json | undefined): value is Obj => value !== null && typeof value === "object" && !Array.isArray(value)

export const isHttps = (text: string): boolean => /^https:\/\/[^\s<>"']{1,2000}$/.test(text)

export function isDiff(text: string): boolean {
  if (/^diff --git /.test(text)) return true
  return /^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/m.test(text) || /^--- [^\n]*\n\+\+\+ /m.test(text)
}

export type DiffLine = { kind: "add" | "remove" | "hunk" | "file" | "same"; text: string }

/** Signs are read by where they stand: `---` names a file only before the first hunk of that file. */
export function diffLines(text: string): DiffLine[] {
  let inHunk = false
  return text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map((line): DiffLine => {
    if (line.startsWith("diff --git ")) {
      inHunk = false
      return { kind: "file", text: line }
    }
    if (line.startsWith("@@")) {
      inHunk = true
      return { kind: "hunk", text: line }
    }
    if (!inHunk && (line.startsWith("--- ") || line.startsWith("+++ "))) return { kind: "file", text: line }
    return { kind: line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : "same", text: line }
  })
}

const MARKS = /^ {0,3}(#{1,6} |[-*+] |\d{1,9}[.)] |> |```)|\*\*[^\s*][^\n]{0,200}?\*\*|\[[^\][\n]{1,300}\]\(https:\/\/|^\|.*\|[ \t]*$/m

/** Text of several lines that carries markdown marks. */
export const looksMarkdown = (text: string): boolean => text.includes("\n") && MARKS.test(text)

/** A list of objects that mostly share their keys reads as a table. */
export function alikeObjects(list: Json[]): list is Obj[] {
  if (!list.length || !list.every(isObj)) return false
  const seen = new Map<string, number>()
  let cells = 0
  for (const item of list as Obj[]) {
    for (const key of Object.keys(item)) {
      seen.set(key, (seen.get(key) ?? 0) + 1)
      cells++
    }
  }
  return seen.size > 0 && seen.size <= 20 && cells >= (seen.size * list.length) / 2
}
