// Which files a flow may touch: inside the folder of the run after links are resolved, and never the engine's own.
import { lstatSync, realpathSync } from "node:fs"
import { isAbsolute, join, relative, sep } from "node:path"

export class FileError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const unsafe = (message: string) => new FileError("unsafe_path", message)

/** Read and written by nothing. */
const PRIVATE = ["secrets.env", "state", "runs", "inbox", ".lock"]
/** Read by anyone, written only by their own gestures and commands: a written value must not become a command or a record. */
const OWNED = ["config.yaml", "rules.yaml", "flows", "roles", "scripts", "records", "packs.lock"]
/** opencode takes plugins and commands from these. */
const AGENT_SETUP = [".opencode", "opencode.json", "opencode.jsonc"]

/** As a case-folding disk compares names: some letters and invisible characters make another spelling of the same file. */
const folded = (name: string) => name.normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "").toUpperCase().toLowerCase()

/** Why a path relative to the run's folder is off limits, or nothing. */
function forbidden(rel: string, write: boolean): string | undefined {
  const parts = rel.split("/").map(folded).filter((p) => p && p !== ".")
  if (parts.includes(".git")) return "is inside .git"
  if (write && parts.some((p) => AGENT_SETUP.includes(p))) return "sets up opencode, which is not written by a file node"
  const at = parts.indexOf(".flows")
  if (at === -1) return
  const next = parts[at + 1]
  if (next === undefined) return "is the .flows folder itself"
  if (PRIVATE.includes(next)) return `is in .flows/${next}, which belongs to the engine`
  if (write && OWNED.includes(next)) return `is in .flows/${next}, which is not written by a file node${next === "records" ? ": use a `record` node" : ""}`
}

/** What is wrong with a path as written, before anything is looked up. */
export function pathProblem(path: string, write: boolean): string | undefined {
  if (!path.trim()) return "is empty"
  if (path.includes("\0")) return "holds a zero byte"
  if (isAbsolute(path) || path.startsWith("~")) return "must be relative to the project"
  if (path.split("/").includes("..")) return "must not use .."
  return forbidden(path, write)
}

const within = (base: string, path: string) => path === base || path.startsWith(base + sep)

/** The real file `path` names under `base`, which may not exist yet. Every link on the way has to stay inside. */
export function resolveIn(base: string, path: string, write: boolean): string {
  const wrong = pathProblem(path, write)
  if (wrong) throw unsafe(`"${path}" ${wrong}`)
  const root = realpathSync(base)
  let real = root
  let missing = false
  for (const part of path.split("/")) {
    if (!part || part === ".") continue
    const next = join(real, part)
    if (missing) { real = next; continue }
    let stat: ReturnType<typeof lstatSync>
    try { stat = lstatSync(next) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw unsafe(`"${path}" cannot be reached: ${(error as Error).message}`)
      missing = true
      real = next
      continue
    }
    if (!stat.isSymbolicLink()) { real = next; continue }
    try { real = realpathSync(next) } catch { throw unsafe(`"${path}" goes through a link that leads nowhere`) }
    if (!within(root, real)) throw unsafe(`"${path}" goes through a link that leaves the project`)
  }
  const resolved = relative(root, real).split(sep).join("/")
  const bad = resolved ? forbidden(resolved, write) : "is the project folder itself"
  if (bad) throw unsafe(`"${path}" ${bad}`)
  return real
}
