// `artifacts` globs: which are allowed, and the files of a folder they name. Links are never followed.
import { readdirSync } from "node:fs"
import { join, matchesGlob } from "node:path"

const MAGIC = /[*?[\]{}()!+@|]/
const VISITS_MAX = 100_000
/** The engine's files and git's are never anyone's artifacts. */
const PRIVATE = new Set([".flows", ".git"])

export function globProblem(glob: string): string | undefined {
  const parts = glob.replace(/\{\{.*?\}\}/g, "x").split("/")
  if (!glob.trim()) return "must not be empty"
  if (glob.startsWith("/") || glob.startsWith("~")) return "must be relative to the node's folder"
  if (glob.includes("\\")) return "use / between folders"
  if (parts.some((p) => /(^|[{,(|])\.\.($|[},)|])/.test(p))) return "must not leave the node's folder with .."
  if (parts.some((p) => PRIVATE.has(p))) return "must not name .flows or .git"
}

/** A segment below which folder names can not be judged one by one: `**`, or part of a `{a,b/c}` group. */
const open = (part: string) => part === "**" || (part.includes("{") && part.includes("**")) || part.split("{").length !== part.split("}").length

/** A template value inside a glob matches only itself. */
export const literal = (text: string) => text.replace(new RegExp(MAGIC, "g"), "[$&]")

/** Relative paths of the files and of the links that match, sorted. */
export function findFiles(folder: string, glob: string): { files: string[]; links: string[] } {
  const pattern = glob.replace(/^(\.\/)+/, "")
  const parts = pattern.split("/")
  const deep = parts.findIndex(open)
  const files: string[] = []
  const links: string[] = []
  let visits = 0
  const walk = (rel: string, depth: number) => {
    let entries
    try { entries = readdirSync(join(folder, rel), { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (++visits > VISITS_MAX) throw new Error(`"${glob}" looks through more than ${VISITS_MAX} files: name a narrower folder`)
      const path = rel ? `${rel}/${entry.name}` : entry.name
      if (PRIVATE.has(entry.name)) continue
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" && !parts.some((part) => part.includes("node_modules"))) continue
        const bounded = deep === -1 || depth < deep
        if (bounded && (depth >= parts.length - 1 || !matchesGlob(entry.name, parts[depth]!))) continue
        walk(path, depth + 1)
      } else if (matchesGlob(path, pattern)) (entry.isSymbolicLink() ? links : entry.isFile() ? files : []).push(path)
    }
  }
  walk("", 0)
  return { files: files.sort(), links: links.sort() }
}
