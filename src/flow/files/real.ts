// Where a path of a file tool really leads: through links, also to a file that is not there yet.
import { readlinkSync, realpathSync } from "node:fs"
import { basename, dirname, join, resolve, sep } from "node:path"

function real(path: string, left = 40): string {
  try { return realpathSync.native(path) } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT" || !left) throw e
  }
  const parent = dirname(path)
  if (parent === path) return path
  const at = join(real(parent, left - 1), basename(path))
  let to: string
  // A link to nothing: writing through it makes the file it names.
  try { to = readlinkSync(at) } catch { return at }
  return real(resolve(dirname(at), to), left - 1)
}

/** Whether `path` is one of `dirs` or in one. A path that cannot be followed counts as inside. */
export function leadsInto(path: string, dirs: string[]): boolean {
  let at: string
  try { at = real(path) } catch { return true }
  return dirs.some((dir) => {
    let own = resolve(dir)
    // One we may not look at is compared as written.
    try { own = real(dir) } catch { /* as written */ }
    return at === own || at.startsWith(own + sep)
  })
}
