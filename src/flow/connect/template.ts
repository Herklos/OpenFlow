// Templates that may read secrets, and the address of an http request.
import { evaluate, renderTemplate } from "../def/index.ts"
import { references } from "../def/expr-parse.ts"
import { segments } from "../def/template.ts"
import type { Json } from "../types.ts"
import { ConnectError } from "./error.ts"
import type { SecretState } from "./secrets.ts"

/** `${{ secret.x }}` is written as in other tools; the `$` is not part of the value. */
const dollar = (text: string) => text.replace(/\$(?=\{\{\s*secret\.[A-Za-z0-9_-]+\s*\}\})/g, "")

export function secretNames(value: Json): string[] {
  if (Array.isArray(value)) return value.flatMap(secretNames)
  if (value && typeof value === "object") return Object.values(value).flatMap(secretNames)
  if (typeof value !== "string" || !value.includes("{{")) return []
  return segments(value).flatMap((part) => ("expr" in part ? references(part.expr) : []))
    .flatMap((ref) => (ref.startsWith("secret.") ? [ref.split(".")[1]!] : []))
}

/** The values `value` reads, or why one cannot be had. */
export function secretScope(value: Json, states: SecretState[]): Record<string, string> {
  return Object.fromEntries(secretNames(value).map((name) => {
    const state = states.find((s) => s.name === name)
    if (!state) throw new ConnectError("secret_missing", `secret "${name}" is not declared under \`secrets:\` in .flows/config.yaml`, false)
    if ("problem" in state) throw new ConnectError("secret_missing", `secret "${name}" ${state.problem}`, false)
    return [name, state.value]
  }))
}

export function renderSecret(value: Json, scope: Record<string, unknown>, states: SecretState[]): Json {
  const strip = (item: Json): Json => {
    if (typeof item === "string") return dollar(item)
    if (Array.isArray(item)) return item.map(strip)
    if (!item || typeof item !== "object") return item
    return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, strip(child)]))
  }
  return renderTemplate(strip(value), { ...scope, secret: secretScope(value, states) })
}

/**
 * A value put into an address after some text is percent-encoded, so it cannot add a path, a query or a host.
 * One that starts the address is taken as written, and `raw()` opts out.
 */
export function renderUrl(template: string, scope: Record<string, unknown>): string {
  let out = ""
  for (const part of segments(template)) {
    if ("text" in part) {
      out += part.text
      continue
    }
    const value = evaluate(part.expr, scope)
    const text = value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value)
    if (text === "") throw new ConnectError("bad_url", `{{ ${part.expr} }} in the url is empty`, false)
    out += part.start === 0 || /^raw\s*\(/.test(part.expr) ? text : encodeURIComponent(text)
  }
  return out
}

const refuse = (why: string): never => { throw new ConnectError("bad_url", `the url ${why}`, false) }

const dots = (segment: string) => /^(\.|%2e){1,2}$/i.test(segment)

/** The final address. With a base, it stays on the base's origin, and a relative path stays under it. */
export function buildUrl(url: string, base?: string): URL {
  if (/[\u0000-\u0020\u007F\\]/.test(url)) refuse("holds a space, a backslash or a control character")
  if (url.split(/[?#]/)[0]!.split("/").some(dots)) refuse('must not hold "." or ".." segments')
  const absolute = /^[A-Za-z][A-Za-z0-9+.-]*:/.test(url)
  if (!absolute) {
    if (base === undefined) refuse("must be absolute (https://...) without a connection")
    if (!url.startsWith("/") || url.startsWith("//")) refuse('under a connection must start with a single "/", such as /tickets')
  }
  const root = base === undefined ? undefined : new URL(base)
  let out: URL
  try { out = new URL(absolute ? url : root!.origin + root!.pathname.replace(/\/+$/, "") + url) } catch { return refuse("is not a valid address") }
  if (out.protocol !== "http:" && out.protocol !== "https:") refuse("must be http or https")
  if (out.username || out.password) refuse("must not hold a user or password: send them as a header from a secret")
  if (root && out.origin !== root.origin) refuse(`leaves the connection: only ${root.origin} is allowed`)
  out.hash = ""
  return out
}

export function addQuery(url: URL, query: Record<string, Json>): void {
  for (const [name, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item === null) continue
      url.searchParams.append(name, typeof item === "object" ? JSON.stringify(item) : String(item))
    }
  }
}
