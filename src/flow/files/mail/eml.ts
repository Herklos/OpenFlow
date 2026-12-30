// An .eml file as a value. Bounded in depth and parts: the file may be anything a stranger sent.
import { FileError } from "../paths.ts"
import { addresses, decodeBytes, header, parameters, quotedPrintable, splitPart, words, type Address, type Headers } from "./headers.ts"

const DEPTH_MAX = 20
const PARTS_MAX = 500
const NAME_MAX = 120
const REFERENCES_MAX = 200

export type Attachment = { name: string; type: string; data: Buffer }
export type Mail = {
  from: Address | null
  to: Address[]
  cc: Address[]
  subject: string
  date: string | null
  message_id: string | null
  in_reply_to: string | null
  /** The messages before it, the first one first. */
  references: string[]
  text: string
  html?: string
  attachments: Attachment[]
}

type Found = { plain: string[]; html: string[]; attachments: Attachment[]; parts: number }

function decoded(body: string, encoding: string): Buffer {
  const how = encoding.trim().toLowerCase()
  if (how === "base64") return Buffer.from(body, "base64")
  if (how === "quoted-printable") return quotedPrintable(body)
  return Buffer.from(body, "latin1")
}

/** A file name and nothing else: no folders, no leading dot, nothing a terminal would act on. */
export function safeName(given: string, fallback: string): string {
  const last = given.split(/[\\/]/).pop()!.slice(-1000)
  const clean = last.normalize("NFC").replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, "").replace(/^[.\s]+|[.\s]+$/g, "")
  if (!clean) return fallback
  if (clean.length <= NAME_MAX) return clean
  const dot = clean.lastIndexOf(".")
  const extension = dot > 0 && clean.length - dot <= 12 ? clean.slice(dot) : ""
  return clean.slice(0, NAME_MAX - extension.length) + extension
}

/** The parts between the lines `--boundary`. A missing end line means the last part runs to the end. */
function multipart(body: string, boundary: string): string[] {
  const mark = `--${boundary}`
  const out: string[] = []
  let start = -1
  for (let at = body.indexOf(mark); at >= 0 && out.length <= PARTS_MAX; at = body.indexOf(mark, at + mark.length)) {
    if (at > 0 && body[at - 1] !== "\n") continue
    const end = body.indexOf("\n", at)
    const rest = body.slice(at + mark.length, end < 0 ? body.length : end).trim()
    if (rest !== "" && rest !== "--") continue
    if (start >= 0) out.push(body.slice(start, at).replace(/\r?\n$/, ""))
    start = rest === "--" || end < 0 ? -1 : end + 1
    if (rest === "--") break
  }
  if (start >= 0) out.push(body.slice(start))
  return out
}

function walk(headers: Headers, body: string, depth: number, found: Found, digest: boolean): void {
  if (++found.parts > PARTS_MAX) throw new FileError("invalid_file", `the message has more than ${PARTS_MAX} parts`)
  if (depth > DEPTH_MAX) throw new FileError("invalid_file", `the message nests parts more than ${DEPTH_MAX} deep`)
  const type = parameters(header(headers, "content-type") || (digest ? "message/rfc822" : "text/plain"))
  const kind = /^[^\s/]+\/[^\s/]+$/.test(type.value) ? type.value : "text/plain"
  if (kind.startsWith("multipart/")) {
    const boundary = type.params.get("boundary")
    const parts = boundary ? multipart(body, boundary) : []
    if (parts.length) {
      for (const part of parts) {
        const one = splitPart(part)
        walk(one.headers, one.body, depth + 1, found, kind === "multipart/digest")
      }
      return
    }
  }
  const disposition = parameters(header(headers, "content-disposition"))
  const named = disposition.params.get("filename") ?? type.params.get("name")
  const data = decoded(body, header(headers, "content-transfer-encoding"))
  const inline = disposition.value !== "attachment" && named === undefined
  if (inline && (kind === "text/plain" || kind === "text/html" || kind.startsWith("multipart/"))) {
    const text = decodeBytes(data, type.params.get("charset")).replace(/\r\n/g, "\n")
    ;(kind === "text/html" ? found.html : found.plain).push(text)
    return
  }
  if (!data.length && named === undefined) return
  const extension = kind === "message/rfc822" ? "eml" : kind.split("/")[1]!.replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin"
  found.attachments.push({ name: safeName(named ?? "", `attachment-${found.attachments.length + 1}.${extension}`), type: kind.slice(0, 100), data })
}

/** Without a regex that looks ahead for a closing tag: a hostile page would make it quadratic. */
export function htmlText(html: string): string {
  let out = ""
  let at = 0
  for (const open of html.matchAll(/<(script|style)\b/gi)) {
    if (open.index < at) continue
    out += html.slice(at, open.index)
    const close = new RegExp(`</${open[1]}\\s*>`, "gi")
    close.lastIndex = open.index
    at = close.exec(html) ? close.lastIndex : html.length
  }
  out += html.slice(at)
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }
  return out.replace(/[ \t\r\n]+/g, " ").replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^<>]*>/gi, "\n").replace(/<[^<>]*>/g, "")
    .replace(/&(#x?[0-9a-fA-F]{1,6}|[a-z]+);/g, (all, name: string) => {
      if (name[0] !== "#") return entities[name] ?? all
      const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all
    }).replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim()
}

const idOf = (value: string): string | null => /<([^<>\s]+)>/.exec(value)?.[1] ?? (value.trim() || null)

function dateOf(value: string): string | null {
  const at = new Date(value.replace(/\([^()]*\)/g, "").trim())
  return value.trim() && !Number.isNaN(at.getTime()) && at.getUTCFullYear() < 10_000 ? `${at.toISOString().slice(0, 19)}Z` : null
}

export function readEml(source: Buffer): Mail {
  const top = splitPart(source.toString("latin1").replace(/^\xef\xbb\xbf/, "").replace(/^From [^\n]*\n/, ""))
  const known = ["from", "to", "subject", "date", "message-id", "content-type", "received", "mime-version"]
  if (!known.some((name) => top.headers.has(name))) throw new FileError("invalid_file", "this is not a mail message: it has no From, Subject or Date header")
  const found: Found = { plain: [], html: [], attachments: [], parts: 0 }
  walk(top.headers, top.body, 0, found, false)
  const list = (name: string) => addresses((top.headers.get(name) ?? []).join(", "))
  const html = found.html.length ? found.html.join("\n") : undefined
  return {
    from: list("from")[0] ?? null,
    to: list("to"),
    cc: list("cc"),
    subject: words(header(top.headers, "subject")),
    date: dateOf(header(top.headers, "date")),
    message_id: idOf(header(top.headers, "message-id")),
    in_reply_to: idOf(header(top.headers, "in-reply-to")),
    references: [...header(top.headers, "references").matchAll(/<([^<>\s]+)>/g)].slice(0, REFERENCES_MAX).map((one) => one[1]!),
    text: found.plain.length ? found.plain.join("\n") : html === undefined ? "" : htmlText(html),
    ...(html === undefined ? {} : { html }),
    attachments: found.attachments,
  }
}
