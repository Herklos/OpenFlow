// A draft as an .eml file, for a person or a program to send. Nothing is sent from here.
import { isObject } from "../../def/expr-eval.ts"
import type { Outgoing } from "../../attach/send.ts"
import type { Json } from "../../types.ts"
import { FileError } from "../paths.ts"

const KEYS = ["from", "to", "cc", "subject", "text", "html", "date", "message_id", "in_reply_to", "attachments"]
const bad = (message: string) => new FileError("invalid_file", message)

/** A line break in a header would let a value add headers of its own. */
function line(name: string, value: Json): string {
  if (typeof value !== "string") throw bad(`\`${name}\` of a mail must be text`)
  if (/[\r\n\0]/.test(value)) throw bad(`\`${name}\` of a mail cannot hold a line break`)
  return value
}

function encoded(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text) && !text.includes("=?")) return text
  const chunks: string[] = []
  let chunk = ""
  for (const char of text) {
    if (Buffer.byteLength(chunk + char) > 42) {
      chunks.push(chunk)
      chunk = ""
    }
    chunk += char
  }
  chunks.push(chunk)
  return chunks.map((one) => `=?utf-8?B?${Buffer.from(one).toString("base64")}?=`).join("\r\n ")
}

function address(name: string, value: Json): string {
  if (isObject(value)) {
    const label = line(name, value.name ?? "")
    const at = line(name, value.address ?? "")
    if (!at) throw bad(`\`${name}\` of a mail needs an \`address\``)
    if (!label) return at
    return `${/^[\x20-\x7e]*$/.test(label) ? `"${label.replace(/[\\"]/g, "\\$&")}"` : encoded(label)} <${at}>`
  }
  const text = line(name, value)
  const match = /^([^<]*)<([^<>]*)>\s*$/.exec(text)
  return match ? address(name, { name: match[1]!.trim().replace(/^"|"$/g, ""), address: match[2]!.trim() }) : encoded(text.trim())
}

const list = (name: string, value: Json): string => (Array.isArray(value) ? value : [value]).map((one) => address(name, one)).join(",\r\n ")

function part(type: string, text: string): string {
  const body = text.replace(/\r?\n/g, "\r\n")
  const plain = /^[\x00-\x7f]*$/.test(body) && body.split("\r\n").every((one) => one.length <= 900)
  const content = plain ? body : Buffer.from(body).toString("base64").replace(/.{76}/g, "$&\r\n")
  return `Content-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: ${plain ? "7bit" : "base64"}\r\n\r\n${content}`
}

const id = (name: string, value: Json) => `<${line(name, value).replace(/^<|>$/g, "")}>`

/** The name in ASCII for old programs, and whole for the others. */
function attached({ name, type, data }: Outgoing): string {
  const plain = name.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "_") || "file"
  const whole = plain === name ? "" : `; filename*=utf-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`
  return `Content-Type: ${type}\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${plain}"${whole}\r\n\r\n${data.toString("base64").replace(/.{76}/g, "$&\r\n")}`
}

/** `files`: what `attachments` names, read by the caller. */
export function writeEml(content: Json, now = new Date(), files: Outgoing[] = []): string {
  if (!isObject(content)) throw bad("`content` of an .eml file must be a map such as {to, subject, text}")
  const extra = Object.keys(content).find((key) => !KEYS.includes(key))
  if (extra !== undefined) throw bad(`a mail has no "${extra}": give ${KEYS.join(", ")}`)
  const given = (name: string) => content[name] !== undefined && content[name] !== null && content[name] !== ""
  if (!given("to")) throw bad("a mail needs `to`")
  const at = given("date") ? new Date(line("date", content.date!)) : now
  if (Number.isNaN(at.getTime())) throw bad("`date` of a mail is not a date")
  const headers: string[] = []
  if (given("from")) headers.push(`From: ${address("from", content.from!)}`)
  headers.push(`To: ${list("to", content.to!)}`)
  if (given("cc") && !(Array.isArray(content.cc) && !content.cc.length)) headers.push(`Cc: ${list("cc", content.cc!)}`)
  headers.push(`Subject: ${encoded(line("subject", content.subject ?? ""))}`, `Date: ${at.toUTCString().replace("GMT", "+0000")}`)
  if (given("message_id")) headers.push(`Message-ID: ${id("message_id", content.message_id!)}`)
  if (given("in_reply_to")) headers.push(`In-Reply-To: ${id("in_reply_to", content.in_reply_to!)}`, `References: ${id("in_reply_to", content.in_reply_to!)}`)
  headers.push("MIME-Version: 1.0")
  const text = typeof content.text === "string" ? content.text : content.text === undefined || content.text === null ? "" : JSON.stringify(content.text, null, 2)
  const whole = (type: string, body: string) => {
    if (!files.length) return `${headers.join("\r\n")}\r\n${type}${body}\r\n`
    // Neither text nor base64 holds this by chance: `=_` is not in the one, and the other is asked.
    const boundary = `=_openflow_${Buffer.byteLength(text).toString(36)}_mix`
    if (body.includes(boundary)) throw bad("the mail holds its own part separator")
    const parts = [`${type}${body}`, ...files.map(attached)].map((one) => `--${boundary}\r\n${one}\r\n`)
    return `${headers.join("\r\n")}\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n${parts.join("")}--${boundary}--\r\n`
  }
  if (!given("html")) return whole("", part("text/plain", text))
  const html = typeof content.html === "string" ? content.html : JSON.stringify(content.html)
  // `=_` cannot occur in base64 or in plain ASCII that a person writes by chance.
  const boundary = `=_openflow_${Buffer.from(text + html).length.toString(36)}_alt`
  if (text.includes(boundary) || html.includes(boundary)) throw bad("the mail holds its own part separator")
  return whole(`Content-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n`, `--${boundary}\r\n${part("text/plain", text)}\r\n--${boundary}\r\n${part("text/html", html)}\r\n--${boundary}--`)
}
