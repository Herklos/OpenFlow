// A text cut in passages, by heading for Markdown, each with the anchor that names it.

/** `anchor` is empty before the first heading. `title` holds the headings above the passage. */
export type Cut = { anchor: string; title: string; text: string }

const SIZE = 1500

/** Long sections are cut between paragraphs, else between lines, else anywhere. */
function chunks(text: string): string[] {
  if (text.length <= SIZE) return [text]
  const out: string[] = []
  let rest = text
  while (rest.length > SIZE) {
    const head = rest.slice(0, SIZE)
    const at = [head.lastIndexOf("\n\n"), head.lastIndexOf("\n"), head.lastIndexOf(" ")].find((i) => i > SIZE / 3) ?? SIZE
    out.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) out.push(rest)
  return out
}

export const plain = (text: string, title = ""): Cut[] => (text.trim() ? chunks(text.trim()).map((part) => ({ anchor: "", title, text: part })) : [])

/** As GitHub does it, so that `docs/x.md#anchor` opens at the heading. */
const slug = (heading: string) => heading.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "").replace(/ /g, "-")

export function markdown(source: string): Cut[] {
  let text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
  let name = ""
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (front) {
    name = /^title:\s*["']?(.*?)["']?\s*$/m.exec(front[1]!)?.[1] ?? ""
    text = text.slice(front[0].length)
  }
  const out: Cut[] = []
  const used = new Map<string, number>()
  const above: { level: number; heading: string }[] = []
  let anchor = ""
  let lines: string[] = []
  let fence = ""
  const close = () => {
    const title = [name === above[0]?.heading ? "" : name, ...above.map((h) => h.heading)].filter(Boolean).join(" > ")
    for (const part of chunks(lines.join("\n").trim())) if (part) out.push({ anchor, title, text: part })
    lines = []
  }
  for (const line of text.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && (!fence || (mark.startsWith(fence) && line.trim() === mark))) fence = fence ? "" : mark
    const heading = fence ? null : /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line)
    if (!heading) {
      lines.push(line)
      continue
    }
    close()
    const level = heading[1]!.length
    const words = heading[2]!.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "")
    while (above.length && above.at(-1)!.level >= level) above.pop()
    above.push({ level, heading: words })
    const base = slug(words)
    const seen = used.get(base) ?? 0
    used.set(base, seen + 1)
    anchor = seen ? `${base}-${seen}` : base
  }
  close()
  return out
}
