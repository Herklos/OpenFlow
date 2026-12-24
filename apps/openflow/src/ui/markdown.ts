// A small, safe subset of markdown for prompts: headings, bold, inline code, code blocks, lists and https links.
// The text comes from agents and is not trusted: it only ever becomes React text and these few elements.
import { createElement as h, type ReactNode } from "react"

const INLINE = /`([^`\n]+)`|\*\*([^\n]{1,1000}?)\*\*|\[([^\][\n]{1,300})\]\((https:\/\/[^\s()]{1,2000})\)/g
const HEADING = /^#{1,6}\s+(.*)$/
const ITEM = /^\s*(?:[-*+]|(\d{1,9})[.)])\s+(.*)$/
const FENCE = /^\s*```/

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let done = 0
  for (const found of text.matchAll(INLINE)) {
    const [all, code, bold, words, href] = found
    if (found.index > done) out.push(text.slice(done, found.index))
    const key = found.index
    if (code !== undefined) out.push(h("code", { key }, code))
    else if (bold !== undefined) out.push(h("strong", { key }, ...inline(bold)))
    else out.push(h("a", { key, href, title: href, target: "_blank", rel: "noopener noreferrer" }, words))
    done = found.index + all.length
  }
  if (done < text.length) out.push(text.slice(done))
  return out
}

export function markdown(source: string): ReactNode[] {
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
    if (FENCE.test(line)) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !FENCE.test(lines[i]!)) code.push(lines[i]!)
      out.push(h("pre", { key: out.length, className: "of-code" }, h("code", null, code.join("\n"))))
    } else if (heading) {
      flush()
      out.push(h("h4", { key: out.length }, ...inline(heading[1]!)))
    } else if (item) {
      flush()
      const ordered = item[1] !== undefined
      const items: ReactNode[] = []
      for (let next: RegExpExecArray | null = item; next && (next[1] !== undefined) === ordered; next = ITEM.exec(lines[++i] ?? "")) {
        items.push(h("li", { key: items.length }, ...inline(next[2]!)))
      }
      i--
      out.push(h(ordered ? "ol" : "ul", { key: out.length, start: ordered ? Number(item[1]) : undefined }, ...items))
    } else if (!line.trim()) flush()
    else text.push(line)
  }
  flush()
  return out
}

export const Markdown = ({ text }: { text: string }): ReactNode => markdown(text)
