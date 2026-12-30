// .flows/packs.lock: which packs are installed, from where, and the hash of each file they wrote.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { isObject } from "../def/expr-eval.ts"
import { PACK_NAME, PackError, packPath } from "./manifest.ts"
import type { Source } from "./source.ts"

export const LOCK = ".flows/packs.lock"
export type Installed = { version: string; title: string; source: Source; /** The commit the files are from, when they came from git. */ commit?: string; /** Kept so that a pack another one builds on is not removed. */ needs_packs?: string[]; files: Record<string, string> }
export type Lock = Map<string, Installed>

const broken = () => new PackError(`${LOCK} cannot be read: restore it from git, or delete it (openflow then forgets the installed packs; their files stay)`)

/** The file is in git and may come from anyone: a path outside the pack folders must never be acted on. */
export function readLock(root: string): Lock {
  const file = join(root, LOCK)
  if (!existsSync(file)) return new Map()
  let raw: unknown
  try { raw = JSON.parse(readFileSync(file, "utf8")) } catch { throw broken() }
  const packs = (raw as { packs?: unknown } | null)?.packs
  if (!isObject(packs as never)) throw broken()
  return new Map(Object.entries(packs as Record<string, Installed>).map(([name, one]) => {
    const source = one?.source
    const fine = PACK_NAME.test(name) && typeof one?.version === "string" && typeof source?.location === "string"
      && ["builtin", "folder", "git"].includes(source.type) && ["string", "undefined"].includes(typeof source.ref) && ["string", "undefined"].includes(typeof one.commit) && isObject(one.files as never)
      && (one.needs_packs === undefined || (Array.isArray(one.needs_packs) && one.needs_packs.every((needed) => typeof needed === "string" && PACK_NAME.test(needed))))
      && Object.entries(one.files).every(([path, hash]) => packPath(path) && typeof hash === "string")
    if (!fine) throw broken()
    return [name, one]
  }))
}

export function lockText(lock: Lock): string {
  const packs = Object.fromEntries([...lock].sort(([a], [b]) => a.localeCompare(b)))
  return `${JSON.stringify({ version: 1, packs }, null, 2)}\n`
}
