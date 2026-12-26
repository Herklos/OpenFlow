// Header lines, their parameters, encoded words and addresses of a mail. A part is held as a
// latin1 string, one character a byte, and turned into text only when its charset is known.
export type Headers = Map<string, string[]>
export type Address = { name: string; address: string }

const HEADERS_MAX = 2000
const VALUE_MAX = 64 * 1024
const ADDRESSES_MAX = 500

const bytesOf = (binary: string) => Buffer.from(binary, "latin1")

export function decodeBytes(bytes: Buffer, charset?: string): string {
  try {
    if (charset) return new TextDecoder(charset.trim().toLowerCase()).decode(bytes)
  } catch { /* a charset nobody knows: guess */ }
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes) } catch { return bytes.toString("latin1") }
}

/** The headers, unfolded, and what follows the first empty line. */
export function splitPart(raw: string): { headers: Headers; body: string } {
  const headers: Headers = new Map()
  let at = 0
  let name = ""
  let value = ""
  let count = 0
  const keep = () => {
    if (!name || count++ >= HEADERS_MAX) return
    const list = headers.get(name)
    if (list) list.push(value.trim())
    else headers.set(name, [value.trim()])
  }
  while (at < raw.length) {
    const end = raw.indexOf("\n", at)
    const next = end < 0 ? raw.length : end + 1
    const line = raw.slice(at, end < 0 ? raw.length : end).replace(/\r$/, "")
    at = next
    if (line === "") break
    if (line[0] === " " || line[0] === "\t") {
      if (value.length < VALUE_MAX) value += ` ${line.trim()}`
      continue
    }
    keep()
    const colon = line.indexOf(":")
    name = colon > 0 ? line.slice(0, colon).trim().toLowerCase() : ""
    value = colon > 0 ? line.slice(colon + 1, colon + 1 + VALUE_MAX) : ""
  }
  keep()
  return { headers, body: raw.slice(at) }
}

export const header = (headers: Headers, name: string): string => headers.get(name)?.[0] ?? ""

const unquote = (text: string) => (text.startsWith('"') ? text.slice(1, text.endsWith('"') && text.length > 1 ? -1 : undefined).replace(/\\(.)/g, "$1") : text)

const percent = (text: string) => text.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))

/** `text/plain; charset=utf-8`, also with the split and encoded parameters of RFC 2231. */
export function parameters(value: string): { value: string; params: Map<string, string> } {
  const pieces = value.match(/(?:"(?:\\.|[^"\\])*"?|[^;"])+/g) ?? []
  const plain = new Map<string, string>()
  const split = new Map<string, { index: number; text: string; encoded: boolean }[]>()
  for (const piece of pieces.slice(1, 101)) {
    const eq = piece.indexOf("=")
    if (eq < 0) continue
    const key = piece.slice(0, eq).trim().toLowerCase()
    const text = unquote(piece.slice(eq + 1).trim())
    const match = /^([^*]+)\*(?:(\d{1,3})(\*)?)?$/.exec(key)
    if (!match) plain.set(key, words(text))
    else {
      const list = split.get(match[1]!) ?? []
      list.push({ index: Number(match[2] ?? 0), text, encoded: match[2] === undefined || !!match[3] })
      split.set(match[1]!, list)
    }
  }
  for (const [key, list] of split) {
    list.sort((a, b) => a.index - b.index)
    const first = list[0]!.encoded ? /^([^']*)'[^']*'([\s\S]*)$/.exec(list[0]!.text) : null
    if (first) list[0] = { ...list[0]!, text: first[2]! }
    const joined = list.map((one) => (one.encoded ? percent(one.text) : one.text)).join("")
    plain.set(key, decodeBytes(bytesOf(joined), first?.[1] || undefined))
  }
  return { value: (pieces[0] ?? "").trim().toLowerCase(), params: plain }
}

export function quotedPrintable(text: string, inWord = false): Buffer {
  // Line by line: a regex for trailing blanks is quadratic on a long run of them.
  const source = inWord ? text.replace(/_/g, " ") : text.split("\n").map((line) => line.trimEnd()).join("\n").replace(/=(\n|$)/g, "")
  return bytesOf(source.replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))))
}

const WORD = /=\?([^?\s]+)\?([bqBQ])\?([^?]*)\?=/g

/** A header value as text: encoded words read, the rest taken as UTF-8 where it is. */
export function words(value: string): string {
  const out: string[] = []
  let held: { charset: string; bytes: Buffer[] } | undefined
  let at = 0
  const flush = () => {
    if (held) out.push(decodeBytes(Buffer.concat(held.bytes), held.charset))
    held = undefined
  }
  const plain = (text: string) => out.push(decodeBytes(bytesOf(text)))
  for (const match of value.matchAll(WORD)) {
    const between = value.slice(at, match.index)
    // Space between two encoded words is not part of the text.
    if (!held || between.trim()) {
      flush()
      plain(between)
    }
    const charset = match[1]!.split("*")[0]!.toLowerCase()
    const bytes = match[2]!.toLowerCase() === "b" ? Buffer.from(match[3]!, "base64") : quotedPrintable(match[3]!, true)
    if (held && held.charset !== charset) flush()
    held ??= { charset, bytes: [] }
    held.bytes.push(bytes)
    at = match.index + match[0].length
  }
  flush()
  plain(value.slice(at))
  return out.join("")
}

/** Cut at the commas outside quotes, brackets and comments; comments are dropped. */
function pieces(value: string): string[] {
  const out: string[] = []
  let current = ""
  let quoted = false
  let angle = false
  let depth = 0
  for (let i = 0; i < value.length && out.length < ADDRESSES_MAX; i++) {
    const c = value[i]!
    if (c === "\\" && (quoted || depth)) {
      if (!depth) current += c + (value[i + 1] ?? "")
      i++
      continue
    }
    if (quoted) {
      current += c
      if (c === '"') quoted = false
    } else if (c === "(") depth++
    else if (c === ")" && depth) depth--
    else if (depth) continue
    else if (c === '"') { quoted = true; current += c }
    else if (c === "<") { angle = true; current += c }
    else if (c === ">") { angle = false; current += c }
    else if ((c === "," || c === ";") && !angle) { out.push(current); current = "" }
    // `team: a@x, b@y;` names a group: only its members are kept.
    else if (c === ":" && !angle) current = ""
    else current += c
  }
  out.push(current)
  return out.map((piece) => piece.trim()).filter(Boolean)
}

export function addresses(value: string): Address[] {
  return pieces(value).map((piece) => {
    const open = piece.lastIndexOf("<")
    if (open < 0) return { name: "", address: words(piece) }
    const close = piece.indexOf(">", open)
    return { name: words(unquote(piece.slice(0, open).trim())), address: words(piece.slice(open + 1, close < 0 ? undefined : close).trim()) }
  })
}
