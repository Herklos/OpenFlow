// Whether text is XML a program will read: a bare `&` or `<` in a name makes a bank refuse the whole file.
const NAME = /[A-Za-z_:\u0080-\uffff][\w:.\-\u0080-\uffff]*/y
const ATTRIBUTE = /\s+[A-Za-z_:\u0080-\uffff][\w:.\-\u0080-\uffff]*\s*=\s*(?:"[^"<]*"|'[^'<]*')/y
const CLOSE = /\s*(\/?)>/y
const ENTITY = /&(?:[A-Za-z_][\w.-]*|#\d{1,7}|#x[0-9a-fA-F]{1,6});/y
const HOW = "write values into XML with xml(value), or {name:xml} in lines()"

/** What is wrong, or nothing. Tags have to be closed in order; what they are called is for the reader of the file to judge. */
export function xmlProblem(text: string): string | undefined {
  const open: string[] = []
  const at = (index: number, what: string) => `line ${text.slice(0, index).split("\n").length}: ${what}; ${HOW}`
  const read = (pattern: RegExp, from: number) => { pattern.lastIndex = from; return pattern.exec(text) }
  const entities = (from: number, to: number): string | undefined => {
    // Within its own part: a search of the whole rest for each tag would take minutes on a large file.
    const part = text.slice(from, to)
    for (let i = part.indexOf("&"); i >= 0; i = part.indexOf("&", i + 1)) if (!read(ENTITY, from + i)) return at(from + i, "a bare `&`")
  }
  let i = 0
  while (i < text.length) {
    const next = text.indexOf("<", i)
    const end = next < 0 ? text.length : next
    const bad = entities(i, end)
    if (bad) return bad
    if (next < 0) break
    const skip = ([["<!--", "-->"], ["<![CDATA[", "]]>"], ["<?", "?>"], ["<!DOCTYPE", ">"]] as const).find(([start]) => text.startsWith(start, next))
    if (skip) {
      const stop = text.indexOf(skip[1], next + skip[0].length)
      if (stop < 0) return at(next, `\`${skip[0]}\` has no end`)
      i = stop + skip[1].length
      continue
    }
    const closing = text[next + 1] === "/"
    const name = read(NAME, next + (closing ? 2 : 1))?.[0]
    if (name === undefined) return at(next, "a `<` that begins no tag")
    i = next + (closing ? 2 : 1) + name.length
    if (!closing) for (let found = read(ATTRIBUTE, i); found; found = read(ATTRIBUTE, i)) {
      const wrong = entities(i, i + found[0].length)
      if (wrong) return wrong
      i += found[0].length
    }
    const close = read(CLOSE, i)
    if (!close || (closing && close[1])) return at(next, `\`<${closing ? "/" : ""}${name}\` is not a tag`)
    i += close[0].length
    if (closing) {
      const last = open.pop()
      if (last !== name) return at(next, last === undefined ? `\`</${name}>\` closes nothing` : `\`</${name}>\` where \`</${last}>\` is due`)
    } else if (!close[1]) open.push(name)
  }
  return open.length ? at(text.length, `\`<${open.at(-1)}>\` is not closed`) : undefined
}
