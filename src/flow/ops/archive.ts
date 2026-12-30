// The file `backup` writes: gzipped lines of JSON, one per file of .flows/, with a hash each and an end mark.
import { createHash } from "node:crypto"
import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { join, resolve, sep } from "node:path"
import { gunzipSync, gzipSync } from "node:zlib"
import { EventLog } from "../../events.ts"

export type Entry = { path: string; mode: number; data: Buffer }
export type Archive = { project: string; created_at: string; entries: Entry[]; /** Runs whose journal was already damaged. */ broken: string[] }

const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex")

/** Secrets, paired phones, the lock, caches that are built again, and gestures not yet applied. `path` is under .flows/. */
export const leftOut = (path: string): boolean =>
  /(^|\/)(secrets\.env[^/]*|[^/]*\.env)$/.test(path) || /\.tmp$/.test(path) || path === ".lock"
  || /^(inbox|state\/knowledge|state\/phone|worktrees)(\/|$)/.test(path) || /^state\/(catalog\.json$|service\.log)/.test(path)

export const journalOf = (path: string): string | undefined => /^\.flows\/runs\/([^/]+)\/events\.ndjson$/.exec(path)?.[1]

export function journalBroken(data: Buffer, scratch: (data: Buffer) => string): string | undefined {
  const found = EventLog.verify(scratch(data))
  return found.ok ? undefined : `line ${found.line}: ${found.reason}`
}

/** The files to keep, and what was left out that a person should hear about. */
export function collect(root: string, skip: string[] = []): { entries: Entry[]; secrets: boolean; links: string[]; broken: string[] } {
  const out = { entries: [] as Entry[], secrets: false, links: [] as string[], broken: [] as string[] }
  const skipped = skip.map((path) => resolve(path))
  const walk = (rel: string) => {
    for (const name of readdirSync(join(root, ".flows", rel)).sort()) {
      const under = rel ? `${rel}/${name}` : name
      const path = join(root, ".flows", under)
      const stat = lstatSync(path)
      if (name.startsWith("secrets.env")) out.secrets = true
      if (leftOut(under) || skipped.some((s) => path === s || path.startsWith(`${s}${sep}`))) continue
      if (stat.isDirectory()) walk(under)
      else if (stat.isFile()) {
        const entry = { path: `.flows/${under}`, mode: stat.mode & 0o777, data: readFileSync(path) }
        const run = journalOf(entry.path)
        if (run && !EventLog.verify(path).ok) out.broken.push(run)
        out.entries.push(entry)
      } else out.links.push(`.flows/${under}`)
    }
  }
  walk("")
  return out
}

export function pack(archive: Archive): Buffer {
  const lines = [
    JSON.stringify({ openflow_backup: 1, project: archive.project, created_at: archive.created_at }),
    ...archive.entries.map((e) => JSON.stringify({ path: e.path, mode: e.mode, sha256: sha(e.data), data: e.data.toString("base64") })),
    JSON.stringify({ end: archive.entries.length, broken: archive.broken }),
  ]
  return gzipSync(Buffer.concat(lines.map((line) => Buffer.from(`${line}\n`))))
}

const damaged = (why: string) => new Error(`this is not a whole openflow backup (${why}): take another copy of the file`)

/** Refuses a cut or changed file, and any path outside .flows/. */
export function unpack(bytes: Buffer): Archive {
  let text: Buffer
  try { text = gunzipSync(bytes) } catch { throw damaged("it does not unpack") }
  const lines: any[] = []
  for (let from = 0; from < text.length; ) {
    const to = text.indexOf(10, from)
    const end = to === -1 ? text.length : to
    try { lines.push(JSON.parse(text.toString("utf8", from, end))) } catch { throw damaged("a line is not JSON") }
    from = end + 1
  }
  const head = lines.shift()
  const tail = lines.pop()
  if (head?.openflow_backup !== 1) throw damaged("no header of version 1")
  if (tail?.end !== lines.length) throw damaged("its end is missing")
  const entries = lines.map((line): Entry => {
    const path = String(line.path)
    const parts = path.split("/")
    if (parts[0] !== ".flows" || parts.length < 2 || parts.some((p) => p === "" || p === "." || p === "..") || path.includes("\\") || path.includes("\0") || leftOut(parts.slice(1).join("/"))) {
      throw damaged(`it holds the path ${JSON.stringify(path.slice(0, 100))}`)
    }
    const data = Buffer.from(String(line.data), "base64")
    if (sha(data) !== line.sha256) throw damaged(`${path} does not match its hash`)
    return { path, mode: Number(line.mode) & 0o777, data }
  })
  return { project: String(head.project), created_at: String(head.created_at), entries, broken: Array.isArray(tail.broken) ? tail.broken.map(String) : [] }
}
