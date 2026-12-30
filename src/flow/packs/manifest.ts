// Reading a pack folder: pack.yaml and the files it would put under .flows/.
import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { at, knownKeys, Problems, Reader, readYaml } from "../def/check.ts"

export class PackError extends Error {}

export const PACK_NAME = /^[a-z][a-z0-9_-]{0,39}$/
export const PACK_DIRS = ["flows", "domains", "kinds", "prompts", "skills", "roles", "scripts", "tests", "evals", "knowledge"]
export const MAX_FILES = 500
export const MAX_BYTES = 10 * 1024 * 1024
const NEEDS = ["connections", "secrets", "scripts", "models"] as const
const PART = /^[A-Za-z0-9_][A-Za-z0-9._ -]*$/

export type Needs = Record<(typeof NEEDS)[number], string[]>
export type Manifest = { name: string; version: string; title: string; description: string; field: string; needs: Needs; /** Built-in kinds (templates/kinds/) its files link to. */ needs_kinds: string[]; /** Built-in packs whose kinds, flows or screens its files use. */ needs_packs: string[] }
/** `files` is keyed by the path under .flows/. */
export type Pack = { manifest: Manifest; files: Map<string, Buffer>; ignored: string[]; /** What was fetched, when it came from git. */ commit?: string }

/** Whether a path, from a pack or from packs.lock, stays inside one of the folders a pack may write. */
export function packPath(path: string): boolean {
  const parts = path.split("/")
  return parts.length > 1 && PACK_DIRS.includes(parts[0]!) && parts.every((part) => PART.test(part))
}

export function parseManifest(source: string): Manifest {
  const problems = new Problems()
  const raw = readYaml(problems, source) ?? {}
  const top = new Reader(problems, "", raw)
  knownKeys(problems, "", raw, ["name", "version", "title", "description", "field", "needs", "needs_kinds", "needs_packs"])
  const text = (key: string) => {
    const value = top.string(key)
    if (!value?.trim()) problems.error(key, "is required, a line of text")
    return value ?? ""
  }
  const [name, version, title, description, field] = ["name", "version", "title", "description", "field"].map(text) as [string, string, string, string, string]
  if (name && !PACK_NAME.test(name)) problems.error("name", "use lowercase letters, digits, - and _, at most 40")
  const map = top.object("needs") ?? {}
  knownKeys(problems, "needs", map, NEEDS)
  const reader = new Reader(problems, "needs", map)
  const needs = Object.fromEntries(NEEDS.map((key) => [key, reader.strings(key) ?? []])) as Needs
  for (const key of NEEDS) {
    needs[key].forEach((item, i) => { if (!/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(item)) problems.error(at(`needs.${key}`, i), "must be a plain name") })
  }
  const needs_kinds = top.strings("needs_kinds") ?? []
  needs_kinds.forEach((item, i) => { if (!PACK_NAME.test(item)) problems.error(at("needs_kinds", i), "must be the name of a built-in kind, such as contact") })
  const needs_packs = top.strings("needs_packs") ?? []
  needs_packs.forEach((item, i) => { if (!PACK_NAME.test(item)) problems.error(at("needs_packs", i), "must be the name of a built-in pack, such as finance") })
  problems.place()
  const errors = problems.list.filter((p) => p.severity === "error")
  if (errors.length) throw new PackError(errors.map((p) => `pack.yaml${p.line === undefined ? "" : `:${p.line}:${p.column}`}: ${p.path ? `${p.path}: ` : ""}${p.message}`).join("\n"))
  return { name, version, title, description, field, needs, needs_kinds, needs_packs }
}

export function readPack(dir: string): Pack {
  const found: string[] = []
  let total = 0
  const walk = (under: string) => {
    for (const entry of readdirSync(join(dir, under), { withFileTypes: true })) {
      const path = under ? `${under}/${entry.name}` : entry.name
      if (path === ".git") continue
      const stat = lstatSync(join(dir, path))
      const shown = JSON.stringify(path)
      if (stat.isSymbolicLink()) throw new PackError(`the pack holds a link, ${shown}: packs cannot hold links; replace it with the file`)
      if (stat.isDirectory()) walk(path)
      else if (!stat.isFile()) throw new PackError(`${shown} in the pack is not a plain file`)
      else {
        total += stat.size
        found.push(path)
        if (found.length > MAX_FILES) throw new PackError(`the pack has more than ${MAX_FILES} files: is this the right folder?`)
        if (total > MAX_BYTES) throw new PackError("the pack is larger than 10 MB: is this the right folder?")
      }
    }
  }
  walk("")
  if (!found.includes("pack.yaml")) throw new PackError("no pack.yaml: a pack is a folder with a pack.yaml, see docs/PACKS.md")
  const manifest = parseManifest(readFileSync(join(dir, "pack.yaml"), "utf8"))
  const files = new Map<string, Buffer>()
  const ignored: string[] = []
  for (const path of found.sort()) {
    if (path === "pack.yaml") continue
    const [head = "", ...rest] = path.split("/")
    if (!PACK_DIRS.includes(head) || !rest.length || path.split("/").some((part) => part.startsWith("."))) ignored.push(path)
    else if (!packPath(path)) throw new PackError(`the pack has a file name that is not allowed, ${JSON.stringify(path)}: use letters, digits, space, . _ -`)
    else files.set(path, readFileSync(join(dir, path)))
  }
  if (!files.size) throw new PackError(`the pack has no file in ${PACK_DIRS.map((d) => `${d}/`).join(", ")}`)
  return { manifest, files, ignored }
}
