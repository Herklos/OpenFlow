// One run of a converter: in the sandbox without network, the project read-only, with a time and size limit.
import { spawn } from "node:child_process"
import { join } from "node:path"
import { readDenies, sandboxEnv, sandboxStatus, wrapShell } from "../../../sandbox.ts"
import { privatePaths } from "../../connect/secrets.ts"
import { killGroup } from "../../providers/process.ts"
import { sandboxAdvice } from "../../run/exec/script.ts"
import type { FlowsConfig } from "../../types.ts"
import { FileError } from "../paths.ts"

export const OUTPUT_MAX = 20 * 1024 * 1024
const TIMEOUT_MS = 90_000

export type Box = { root: string; config: FlowsConfig; scratch: string; signal: AbortSignal; timeoutMs?: number }

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

/** What the program printed. */
export async function runProgram(argv: string[], box: Box): Promise<Buffer> {
  const program = argv[0]!.split("/").at(-1)!
  const sb = box.config.sandbox
  const status = sandboxStatus({ network: "deny" })
  if (status === "unavailable") throw new FileError("sandbox_unavailable", `converters run in the sandbox, which is not usable here: ${sandboxAdvice()}`)
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: box.scratch, TMPDIR: box.scratch, LANG: "C.UTF-8", ...(process.env.TESSDATA_PREFIX ? { TESSDATA_PREFIX: process.env.TESSDATA_PREFIX } : {}) }
  // A file larger than the limit (512-byte blocks) stops the program that writes it.
  let script = `ulimit -f ${OUTPUT_MAX / 512}; exec ${argv.map(q).join(" ")}`
  if (status === "on") {
    const dirs = [box.root, join(box.root, ".flows")]
    const deny = readDenies(process.env, [...sb.deny_read, ...privatePaths(box.root)], sb.allow_read).active
    const opts = { network: "deny" as const, env_allow: sb.env_allow }
    script = wrapShell(script, "/bin/sh", dirs, process.platform, deny, opts)
    Object.assign(env, sandboxEnv(dirs, process.platform, deny, opts))
  }
  const child = spawn("/bin/sh", ["-c", script], { cwd: box.scratch, env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
  const out: Buffer[] = []
  let size = 0, stderr = "", stopped = ""
  const stop = (why: string) => { stopped ||= why; killGroup(child, "SIGKILL") }
  child.stdout!.on("data", (chunk: Buffer) => {
    size += chunk.length
    if (size > OUTPUT_MAX) stop(`gave more than ${OUTPUT_MAX / 1024 / 1024} MB`)
    else out.push(chunk)
  })
  child.stderr!.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString("utf8")).slice(-4000) })
  const limit = box.timeoutMs ?? TIMEOUT_MS
  const timer = setTimeout(() => stop(`did not finish in ${limit / 1000} s`), limit)
  const abort = () => stop("was stopped")
  box.signal.addEventListener("abort", abort)
  if (box.signal.aborted) abort()
  const code = await new Promise<number | string>((done) => {
    child.once("error", (e) => done(e.message))
    child.once("close", (status, signal) => done(status ?? signal ?? 1))
  })
  clearTimeout(timer)
  box.signal.removeEventListener("abort", abort)
  killGroup(child, "SIGKILL")
  const first = stderr.split("\n").map((l) => l.trim()).find(Boolean)
  if (stopped) throw new FileError("converter_failed", `${program} ${stopped}`)
  if (code !== 0) throw new FileError("converter_failed", `${program} failed: ${first?.slice(0, 300) ?? (code === "SIGXFSZ" ? "it wrote too much" : `ended with ${code}`)}`)
  return Buffer.concat(out)
}
