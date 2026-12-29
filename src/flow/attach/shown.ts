// The files of `show`: listed with their hash when the question is asked, and looked at again when one is read.
import { createHash } from "node:crypto"
import { closeSync, constants, fstatSync, openSync, readFileSync, statSync } from "node:fs"
import { basename, extname } from "node:path"
import { isUtf8 } from "node:buffer"
import { renderTemplate } from "../def/index.ts"
import { sniffImage } from "../files/convert/image.ts"
import { FileError, resolveIn } from "../files/paths.ts"
import { keptFile, type Kept } from "../run/artifacts/read.ts"
import { mimeOf } from "../run/artifacts/types.ts"
import type { ShownFile } from "../types.ts"
import { namedFiles, type AttachJob, type Named } from "./resolve.ts"

export const SHOWN_MAX_BYTES = 25 * 1024 * 1024
const SHOWN_MAX_FILES = 50

const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex")

export type Look = { size: number; /** Left out above the limit. */ data?: Buffer }

/** Never waits on a pipe and never follows a link put there after the path was checked. */
export function look(real: string): Look | undefined {
  let fd: number
  try { fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) } catch { return }
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile()) return
    if (stat.size > SHOWN_MAX_BYTES) return { size: stat.size }
    const data = readFileSync(fd)
    return data.length > SHOWN_MAX_BYTES ? { size: data.length } : { size: data.length, data }
  } catch { return } finally { closeSync(fd) }
}

/** By what the bytes are where that matters. SVG and HTML stay what they are, so they are only ever downloaded. */
export function shownType(name: string, data: Buffer | undefined): string {
  const known = mimeOf(name)
  const ext = extname(name).toLowerCase()
  if (!data) return known
  if (known === "application/pdf" || data.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf"
  const picture = sniffImage(data)?.type
  if (picture) return picture
  if ([".svg", ".html", ".htm", ".xhtml", ".xml"].includes(ext) || data.includes(0) || !isUtf8(data)) return known.startsWith("image/") && known !== "image/svg+xml" ? "application/octet-stream" : known
  return "text/plain"
}

function entry(file: Named): ShownFile {
  const base = { name: file.kept || file.name !== file.path ? file.name : basename(file.path), path: file.path, ...(file.kept ? { kept: true as const } : {}) }
  if (file.error) return { ...base, missing: true, ...(file.error.code === "not_found" ? {} : { why: file.error.message }) }
  const seen = look(file.real!)
  if (!seen) return { ...base, missing: true }
  return { ...base, type: shownType(base.name.includes(".") ? base.name : file.path, seen.data), size: seen.size, ...(seen.data ? { sha256: hash(seen.data) } : {}) }
}

export function shownFiles(job: AttachJob, entries: string[]): { shown?: ShownFile[]; shown_more?: number } {
  if (!entries.length) return {}
  const found = entries.flatMap((one) => namedFiles(job, renderTemplate(one, job.scope), "show"))
  const more = found.length - SHOWN_MAX_FILES
  return { shown: found.slice(0, SHOWN_MAX_FILES).map(entry), ...(more > 0 ? { shown_more: more } : {}) }
}

/** Where a listed file is now, under the same rules as when it was asked. */
export function shownPath(root: string, run: string, nodes: Kept, file: ShownFile): string | undefined {
  try {
    return file.kept ? keptFile(root, run, nodes, file.path)?.real : resolveIn(root, file.path, false)
  } catch (error) {
    if (error instanceof FileError) return
    throw error
  }
}

export const changedFrom = (file: ShownFile, seen: Look) => (file.missing ? true : file.sha256 ? !seen.data || hash(seen.data) !== file.sha256 : seen.size !== file.size)

// Lists are read again and again: a file is hashed once for as long as its size and times stay.
const hashed = new Map<string, { stamp: string; sha256?: string }>()

/** The entries with `changed` set on those that are no longer what was asked about, gone ones too. */
export function markChanged(root: string, run: string, nodes: Kept, shown: ShownFile[]): ShownFile[] {
  return shown.map((file) => {
    const now = lookNow(shownPath(root, run, nodes, file))
    if (!now) return file.missing ? file : { ...file, changed: true }
    if (file.missing) return { ...file, changed: true }
    const changed = file.sha256 ? now.sha256 !== file.sha256 : now.size !== file.size
    return changed ? { ...file, changed: true } : file
  })
}

/** What each file is now: its hash, or its size and times when it is too large for one, or nothing. */
export const shownNow = (root: string, run: string, nodes: Kept, shown: ShownFile[]): (string | null)[] =>
  shown.map((file) => {
    const now = lookNow(shownPath(root, run, nodes, file))
    return now ? now.sha256 ?? now.stamp : null
  })

function lookNow(real: string | undefined): { stamp: string; size: number; sha256?: string } | undefined {
  const stat = real === undefined ? undefined : statOf(real)
  if (!stat) return
  let known = hashed.get(real!)
  if (known?.stamp !== stat.stamp) {
    const seen = look(real!)
    known = { stamp: stat.stamp, sha256: seen?.data && hash(seen.data) }
    if (hashed.size > 500) hashed.clear()
    hashed.set(real!, known)
  }
  return { ...known, size: stat.size }
}

function statOf(real: string): { stamp: string; size: number } | undefined {
  try {
    const stat = statSync(real)
    return stat.isFile() ? { stamp: `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`, size: stat.size } : undefined
  } catch { return }
}
