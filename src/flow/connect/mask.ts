// Every value of a secret this process has read, and its removal from whatever is written down.
// It is process-wide on purpose: the journal and the logs are written far from where a secret is used.

export const MASK = "***"
export const MIN_SECRET = 6

const values = new Set<string>()
let cached: string[] | undefined

const escaped = (text: string) => JSON.stringify(text).slice(1, -1)
const unicode = (text: string) => escaped(text).replace(/[\u007F-\uFFFF]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)

/** The forms a value takes inside base64, also when other bytes come before it, as in `user:token`. */
function base64Forms(value: string): string[] {
  const bytes = Buffer.from(value, "utf8")
  const out: string[] = []
  for (const encoding of ["base64", "base64url"] as const) {
    const whole = bytes.toString(encoding)
    out.push(whole, whole.replace(/=+$/, ""))
    for (let shift = 0; shift < 3; shift++) {
      const text = Buffer.concat([Buffer.alloc(shift), bytes]).toString(encoding)
      // Only the characters that the value alone decides.
      const core = text.slice(Math.ceil((shift * 8) / 6), Math.floor(((shift + bytes.length) * 8) / 6))
      if (core.length >= MIN_SECRET) out.push(core)
    }
  }
  return out
}

function forms(value: string): string[] {
  const percent = encodeURIComponent(value)
  return [
    value, escaped(value), escaped(escaped(value)), unicode(value),
    percent, percent.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase()), new URLSearchParams({ k: value }).toString().slice(2),
    ...base64Forms(value),
  ]
}

export function register(value: string): void {
  if (value.length < MIN_SECRET || values.has(value)) return
  values.add(value)
  cached = undefined
}

/** Longest first, so a whole encoding is replaced before a part of it. */
const patterns = (): string[] => cached ??= [...new Set([...values].flatMap(forms))].sort((a, b) => b.length - a.length)

export function mask(text: string): string {
  if (!values.size) return text
  let out = text
  for (const pattern of patterns()) if (out.includes(pattern)) out = out.split(pattern).join(MASK)
  return out
}

/** A copy of plain JSON data with every string, key and telling number masked. */
export function maskData<T>(value: T, keep: ReadonlySet<string> = new Set()): T {
  if (!values.size) return value
  const walk = (item: unknown): unknown => {
    if (typeof item === "string") return mask(item)
    if (typeof item === "number") return mask(String(item)) === String(item) ? item : MASK
    if (Array.isArray(item)) return item.map(walk)
    if (!item || typeof item !== "object") return item
    return Object.fromEntries(Object.entries(item).map(([key, child]) => [mask(key), walk(child)]))
  }
  if (!keep.size || !value || typeof value !== "object" || Array.isArray(value)) return walk(value) as T
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, keep.has(key) ? child : walk(child)])) as T
}

export function maskBytes(bytes: Buffer): Buffer {
  if (!values.size) return bytes
  // latin1 maps every byte to one character and back, so binary content survives.
  let text = bytes.toString("latin1")
  for (const pattern of patterns()) {
    const needle = Buffer.from(pattern, "utf8").toString("latin1")
    if (text.includes(needle)) text = text.split(needle).join(MASK)
  }
  return Buffer.from(text, "latin1")
}

/** How much of the end of `text` could be the start of a value that the next chunk completes. */
function unfinished(text: string): number {
  let most = 0
  for (const pattern of patterns()) {
    for (let at = text.indexOf(pattern[0]!, Math.max(0, text.length - pattern.length + 1)); at >= 0; at = text.indexOf(pattern[0]!, at + 1)) {
      if (text.length - at <= most) break
      if (pattern.startsWith(text.slice(at))) {
        most = text.length - at
        break
      }
    }
  }
  return most
}

/** Masks a stream: a value split over two chunks is found. `flush` gives what was held back. */
export function streamMask(): { push(chunk: string): string; flush(): string } {
  let held = ""
  return {
    push(chunk) {
      if (!values.size) return chunk
      const text = mask(held + chunk)
      const keep = unfinished(text)
      held = text.slice(text.length - keep)
      return text.slice(0, text.length - keep)
    },
    flush() {
      const rest = mask(held)
      held = ""
      return rest
    },
  }
}

/** For a text whose start was cut off: a value could have been cut in two there. */
export function maskCut(text: string): string {
  if (!values.size) return text
  const longest = patterns()[0]!.length
  return mask(text).slice(longest - 1)
}
