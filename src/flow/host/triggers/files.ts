// `type: files` triggers: which files of the project are new or changed, once their size holds still.
import { readdirSync, realpathSync, statSync } from "node:fs"
import { basename, join, matchesGlob, sep } from "node:path"

export const STABLE_MS = 2000
const MAX_FILES = 10_000

/** `signature` changes with the content. */
export type Found = { path: string; signature: string }
export type Settling = Map<string, { signature: string; since: number }>

const isDot = (part: string) => part.startsWith(".")

/** The part of a glob that names folders as written. */
function prefix(glob: string): string {
  const parts = glob.split("/")
  const wild = parts.findIndex((part) => /[*?[{]/.test(part))
  return parts.slice(0, wild < 0 ? -1 : wild).join("/")
}

/** Matching files, without dot files and without links that lead out of the project. */
export function listFiles(root: string, globs: string[]): Found[] {
  const found = new Map<string, string>()
  const home = realpathSync(root) + sep
  const walk = (dir: string, glob: string) => {
    let entries
    try { entries = readdirSync(join(root, dir), { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (isDot(entry.name) || found.size >= MAX_FILES) continue
      const path = dir ? `${dir}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(path, glob)
      else if (matchesGlob(path, glob)) {
        try {
          if (!realpathSync(join(root, path)).startsWith(home)) continue
          const stat = statSync(join(root, path))
          if (stat.isFile()) found.set(path, `${stat.size}:${stat.mtimeMs}`)
        } catch { /* gone, or a link to nothing */ }
      }
    }
  }
  for (const glob of globs) walk(prefix(glob), glob)
  return [...found].map(([path, signature]) => ({ path, signature })).sort((a, b) => (a.path < b.path ? -1 : 1))
}

/**
 * The files to start a run for, and `seen` brought up to date. A file is taken once it has looked
 * the same for STABLE_MS. One that was deleted counts as new when it comes back.
 */
export function settled(root: string, globs: string[], changes: boolean, seen: Record<string, string>, settling: Settling, now: number) {
  const files = listFiles(root, globs)
  const present = new Set(files.map((file) => file.path))
  const ready: (Found & { name: string })[] = []
  let changed = false
  for (const path of Object.keys(seen)) {
    if (present.has(path)) continue
    delete seen[path]
    changed = true
  }
  for (const path of settling.keys()) if (!present.has(path)) settling.delete(path)
  for (const { path, signature } of files) {
    const known = Object.hasOwn(seen, path) ? seen[path] : undefined
    if (known === signature) {
      settling.delete(path)
      continue
    }
    const held = settling.get(path)
    if (held?.signature !== signature) {
      settling.set(path, { signature, since: now })
      continue
    }
    if (now - held.since < STABLE_MS) continue
    settling.delete(path)
    seen[path] = signature
    changed = true
    if (known === undefined || changes) ready.push({ path, signature, name: basename(path) })
  }
  return { ready, changed }
}
