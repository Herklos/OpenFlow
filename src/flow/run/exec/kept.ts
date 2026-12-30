// Files that a service sent back, kept where `artifacts` keeps its files, so they are listed, served and copied like them.
import { mkdirSync, writeFileSync } from "node:fs"
import { extname, join } from "node:path"
import { maskBytes } from "../../connect/mask.ts"
import { isObject } from "../../def/expr-eval.ts"
import type { Artifact, Json } from "../../types.ts"
import { extensionOf, mimeOf } from "../artifacts/types.ts"
import { runDir } from "../journal.ts"

type Place = { root: string; run: string; node: { id: string }; visit: number; index?: number }
export type Kept = { value: { name: string; path: string; size: number; type: string }; artifact: Artifact }

export const safeName = (name: string) => name.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(-100)

/** The name a `content-disposition` gives: `filename*` is the one that can hold any letter. */
export function namedFile(disposition: string | null): string | undefined {
  const long = /filename\*\s*=\s*utf-8'[^']*'([^;\s]+)/i.exec(disposition ?? "")?.[1]
  if (long) try { return decodeURIComponent(long) } catch { /* the short one, then */ }
  return /filename\s*=\s*"?([^";]+)"?/i.exec(disposition ?? "")?.[1]
}

export function keepFile(at: Place, name: string, type: string, bytes: Buffer): Kept {
  const folder = `files/${at.node.id}/${at.index === undefined ? at.visit : `${at.visit}.${at.index}`}`
  const path = `${folder}/${name}`
  mkdirSync(join(runDir(at.root, at.run), folder), { recursive: true })
  const content = maskBytes(bytes)
  writeFileSync(join(runDir(at.root, at.run), path), content)
  const known = mimeOf(name)
  const artifact: Artifact = { name, path, size: content.length, type: known === "application/octet-stream" ? type : known, visit: at.visit, ...(at.index === undefined ? {} : { index: at.index }) }
  return { value: { name, path, size: content.length, type }, artifact }
}

type Part = Record<string, Json>
const text = (value: Json | undefined) => (typeof value === "string" ? value : undefined)

/** A picture, a sound or a file inside the answer of a tool. A link names a file and does not carry it. */
function fileOf(part: Part, n: number): { name: string; type: string; bytes: Buffer } | undefined {
  const inside = part.type === "resource" && isObject(part.resource) ? part.resource as Part : part
  const type = text(inside.mimeType) ?? (text(inside.text) === undefined ? "application/octet-stream" : "text/plain")
  const data = text(inside.blob) ?? text(inside.data)
  const written = part.type === "resource" ? text(inside.text) : undefined
  if (data === undefined && written === undefined) return
  const last = text(inside.uri)?.split(/[?#]/)[0]!.split("/").filter(Boolean).at(-1) ?? ""
  let plain = last
  try { plain = decodeURIComponent(last) } catch { /* as it is written */ }
  const name = safeName(plain) || `${text(part.type) ?? "file"}-${n}`
  return { name: extname(name) ? name : `${name}${extensionOf(type)}`, type, bytes: data === undefined ? Buffer.from(written!) : Buffer.from(data, "base64") }
}

export function keepParts(at: Place, content: Json | undefined): { files: Kept[]; links: { name: string; uri: string }[] } {
  const files: Kept[] = []
  const links: { name: string; uri: string }[] = []
  for (const [i, part] of (Array.isArray(content) ? content : []).entries()) {
    if (!isObject(part) || part.type === "text") continue
    const uri = text((part as Part).uri)
    if (part.type === "resource_link" && uri) { links.push({ name: text((part as Part).name) ?? uri, uri }); continue }
    const found = fileOf(part as Part, i + 1)
    if (!found) continue
    const taken = new Set(files.map((file) => file.value.name))
    files.push(keepFile(at, taken.has(found.name) ? `${i + 1}-${found.name}` : found.name, found.type, found.bytes))
  }
  return { files, links }
}
