// .flows/state/service.log, moved aside when it grows. It holds the address of the page with its token, so it is private.
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs"
import { dirname } from "node:path"

export const LOG_BYTES = 5 * 1024 * 1024
const KEPT = 2

export function rotatingLog(file: string, max = LOG_BYTES): (line: string) => void {
  mkdirSync(dirname(file), { recursive: true })
  return (line) => {
    let size = 0
    try { size = statSync(file).size } catch { /* not there yet */ }
    if (size >= max) for (let n = KEPT; n > 0; n--) try { renameSync(n === 1 ? file : `${file}.${n - 1}`, `${file}.${n}`) } catch { /* none that old */ }
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 })
  }
}

/** The last address of the page that the log names. */
export function pageAddress(file: string): string | undefined {
  try { return readFileSync(file, "utf8").match(/http:\/\/[^\s]+\/#t=[A-Za-z0-9_-]+/g)?.at(-1) } catch { return }
}
