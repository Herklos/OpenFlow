// A small, safe subset of markdown for prompts and outputs: headings, bold, emphasis,
// inline code, code blocks, lists (one level of nesting), tables, quotes, rules and https links. An image is a link.
// Every pattern is bounded or cannot backtrack, so a long hostile text costs no more than its length.
// The text comes from agents and is not trusted: it only ever becomes React text and these few elements.
import { createElement as h, type ReactNode } from "react"

const INLINE = /`([^`\n]+)`|\*\*([^\n]{1,1000}?)\*\*|(!?)\[([^\][\n]{0,300})\]\((https:\/\/[^\s()]{1,2000})\)|\*(?![\s*])([^*\n]{1,500})(?<!\s)\*|(?<![\p{L}\p{N}_])_(?![\s_])([^_\n]{1,500})(?<!\s)_(?![\p{L}\p{N}_])/gu
const HEADING = /^#{1,6}\s+(.*)$/
const ITEM = /^(\s*)(?:[-*+]|(\d{1,9})[.)])\s+(.*)$/
const FENCE = /^\s*```/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const QUOTE = /^ {0,3}>[ \t]?/
const QUOTE_DEPTH = 3
const COLUMNS = 30

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let done = 0
  for (const found of text.matchAll(INLINE)) {
    const [all, code, bold, bang, words, href, star, under] = found
    // Words are needed for a link; an image without a description is named by its address.
    if (href !== undefined && !words && !bang) continue
    if (found.index > done) out.push(text.slice(done, found.index))
    const key = found.index
    if (code !== undefined) out.push(h("code", { key }, code))
    else if (bold !== undefined) out.push(h("strong", { key }, ...inline(bold)))
    else if (href !== undefined) out.push(h("a", { key, href, title: href, target: "_blank", rel: "noopener noreferrer" }, words || href))
    else out.push(h("em", { key }, ...inline(star ?? under!)))
    done = found.index + all.length
  }
  if (done < text.length) out.push(text.slice(done))
  return out
}

/** The cells of a table line. `\|` is a bar inside a cell. */
function cells(line: string): string[] {
  const parts = line.trim().split(/(?<!\\)\|/)
  if (parts[0] === "") parts.shift()
  if (parts.length && parts[parts.length - 1] === "") parts.pop()
  return parts.map((part) => part.trim().replaceAll("\\|", "|"))
}

function isDivider(line: string | undefined, columns: number): boolean {
  if (!line?.includes("-") || !line.includes("|")) return false
  const parts = cells(line)
  return parts.length === columns && parts.every((part) => /^:?-+:?$/.test(part))
}

type Entry = { words: string; ordered: boolean; start: number; nested: Entry[] }

function list(entries: Entry[], key: number): ReactNode {
  const first = entries[0]!
  return h(first.ordered ? "ol" : "ul", { key, start: first.ordered ? first.start : undefined },
    ...entries.map((entry, i) => h("li", { key: i }, ...inline(entry.words), entry.nested.length ? list(entry.nested, -1) : null)))
}

export function markdown(source: string, depth = 0): ReactNode[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n")
  const out: ReactNode[] = []
  let text: string[] = []
  const flush = () => {
    if (text.length) out.push(h("p", { key: out.length }, ...inline(text.join("\n"))))
    text = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const heading = HEADING.exec(line)
    const item = ITEM.exec(line)
    const head = line.includes("|") ? cells(line) : []
    if (FENCE.test(line)) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !FENCE.test(lines[i]!)) code.push(lines[i]!)
      out.push(h("pre", { key: out.length, className: "of-code" }, h("code", null, code.join("\n"))))
    } else if (heading) {
      flush()
      out.push(h("h4", { key: out.length }, ...inline(heading[1]!)))
    } else if (RULE.test(line)) {
      flush()
      out.push(h("hr", { key: out.length }))
    } else if (depth < QUOTE_DEPTH && QUOTE.test(line)) {
      flush()
      const quoted = [line.replace(QUOTE, "")]
      while (i + 1 < lines.length && QUOTE.test(lines[i + 1]!)) quoted.push(lines[++i]!.replace(QUOTE, ""))
      out.push(h("blockquote", { key: out.length }, ...markdown(quoted.join("\n"), depth + 1)))
    } else if (head.length && head.length <= COLUMNS && isDivider(lines[i + 1], head.length)) {
      flush()
      const rows: string[][] = []
      for (i++; i + 1 < lines.length && lines[i + 1]!.includes("|"); ) rows.push(cells(lines[++i]!))
      out.push(h("div", { key: out.length, className: "of-md-table" }, h("table", null,
        h("thead", null, h("tr", null, ...head.map((cell, c) => h("th", { key: c }, ...inline(cell))))),
        h("tbody", null, ...rows.map((row, r) => h("tr", { key: r }, ...head.map((_, c) => h("td", { key: c }, ...inline(row[c] ?? "")))))))))
    } else if (item) {
      flush()
      const ordered = item[2] !== undefined
      const indent = item[1]!.length
      const entries: Entry[] = []
      for (let next: RegExpExecArray | null = item; next; next = ITEM.exec(lines[++i] ?? "")) {
        const entry = { words: next[3]!, ordered: next[2] !== undefined, start: Number(next[2] ?? 1), nested: [] }
        const parent = entries[entries.length - 1]
        if (parent && next[1]!.length >= indent + 2) parent.nested.push(entry)
        else if (entry.ordered === ordered && !RULE.test(next[0])) entries.push(entry)
        else break
      }
      i--
      out.push(list(entries, out.length))
    } else if (!line.trim()) flush()
    else text.push(line)
  }
  flush()
  return out
}

export const Markdown = ({ text }: { text: string }): ReactNode => markdown(text)
