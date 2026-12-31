// Files that must survive a power cut: whole or as they were before, and on the disk once the call returns.
import { closeSync, fsyncSync, linkSync, mkdirSync, openSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { randomBytes } from "node:crypto"
import { spawnSync } from "node:child_process"
import { basename, dirname, join } from "node:path"

export type WriteOptions = {
  mode?: number
  /** False: a file that is there already is left alone, and the answer is false. */
  replace?: boolean
}

let together = 0

/** For what is added to a file that is open already. */
export function settle(fd: number) {
  if (!together) fsyncSync(fd)
}

/** The names in a folder are on the disk only when the folder is. Not every file system can say so. */
function syncFolder(path: string) {
  try {
    const fd = openSync(path, "r")
    try { fsyncSync(fd) } finally { closeSync(fd) }
  } catch { /* the file itself is safe */ }
}

/** Written beside the target first, forced to the disk, then named: a reader never sees half a file. */
export function writeSafely(path: string, data: string | Buffer, { mode, replace = true }: WriteOptions = {}): boolean {
  const folder = dirname(path)
  mkdirSync(folder, { recursive: true })
  // A leading dot and `.tmp`: what lists the folder passes it over, also when a crash leaves it there.
  const temp = join(folder, `.${basename(path).slice(0, 80)}.${randomBytes(6).toString("hex")}.tmp`)
  try {
    const fd = openSync(temp, "wx", mode)
    try {
      writeFileSync(fd, data)
      settle(fd)
    } finally { closeSync(fd) }
    if (replace) renameSync(temp, path)
    else {
      try { linkSync(temp, path) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false
        throw error
      }
    }
  } finally { rmSync(temp, { force: true }) }
  if (!together) syncFolder(folder)
  return true
}

/** Thousands of files in one go, such as an import: forced to the disk once at the end, not one by one. */
export function writeTogether<T>(work: () => T): T {
  together++
  try { return work() } finally {
    if (--together === 0) spawnSync("sync", { stdio: "ignore", timeout: 30_000 })
  }
}
