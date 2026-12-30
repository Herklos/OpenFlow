// Files that go out: in a web request, or in a mail draft.
import { readFileSync, statSync } from "node:fs"
import { basename } from "node:path"
import { FileError } from "../files/paths.ts"
import { mimeOf } from "../run/artifacts/types.ts"
import type { Json } from "../types.ts"
import { MAX_FILES, namedFiles, type AttachJob } from "./resolve.ts"

export type Outgoing = { name: string; type: string; data: Buffer }

/** The files `value` names, a path, a kept file or a list of them, read whole. `key` names it in errors. */
export function filesToSend(job: AttachJob, value: Json, key: string, max: number): Outgoing[] {
  const named = namedFiles(job, value, key, true)
  if (named.length > MAX_FILES) throw new FileError("too_large", `\`${key}\` names ${named.length} files: at most ${MAX_FILES}`)
  let total = 0
  return named.map(({ path, name, real, error }) => {
    if (error) throw error
    let size: number
    try {
      const stat = statSync(real!)
      if (!stat.isFile()) throw new FileError("not_a_file", `"${path}" is not a file`)
      size = stat.size
    } catch (e) {
      if (e instanceof FileError) throw e
      throw new FileError("not_found", `there is no file "${path}" to send`)
    }
    total += size
    if (total > max) throw new FileError("too_large", `the files of \`${key}\` are over ${max / 1024 / 1024} MB with "${path}"`)
    return { name: basename(name), type: mimeOf(name), data: readFileSync(real!) }
  })
}
