import { spawn, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import { createServer } from "node:net"
import { noteServer, stopLeftovers } from "./leftover.ts"
import { killGroup, stopGroup } from "./process.ts"
import { call, type Target } from "./http.ts"
import { clean } from "./errors.ts"
import { ProviderError } from "../types.ts"

export type Served = Target & { child: ChildProcess; env: NodeJS.ProcessEnv; stop(): Promise<void> }

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address()
      const port = typeof addr === "object" && addr ? addr.port : 0
      server.close((e) => e ? reject(e) : resolve(port))
    })
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** One `opencode serve` child on a free loopback port with its own password. In a project that has OpenBoard too, its runner stays off there: it would start paid work of its own. */
export async function serve(opts: { bin: string; root: string; env: NodeJS.ProcessEnv; log: (line: string) => void; timeoutMs?: number }): Promise<Served> {
  stopLeftovers(opts.root, opts.log)
  const port = await freePort()
  const password = randomBytes(18).toString("hex")
  const env: NodeJS.ProcessEnv = { ...opts.env, OPENCODE_SERVER_PASSWORD: password, OPENBOARD_RUNNER: "0" }
  delete env.OPENBOARD_PROXY_TOKEN
  const child = spawn(opts.bin, ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: opts.root, env, detached: true, stdio: ["ignore", "pipe", "pipe"],
  })
  const forget = noteServer(opts.root, child.pid, port)
  let tail = "", failed: string | undefined
  const keep = (chunk: Buffer) => { tail = (tail + chunk.toString("utf8")).slice(-2000) }
  child.stdout!.on("data", keep)
  child.stderr!.on("data", keep)
  child.once("error", (e) => { failed = e.message })
  child.once("exit", (code, sig) => { failed ??= `exited with ${sig ?? code}` })
  const onExit = () => { killGroup(child, "SIGKILL"); forget() }
  process.once("exit", onExit)
  const stop = async () => { process.removeListener("exit", onExit); await stopGroup(child); forget() }
  const target = { url: `http://127.0.0.1:${port}`, password }
  const end = Date.now() + (opts.timeoutMs ?? 120_000)
  while (!failed && Date.now() < end) {
    try {
      await call(target, "GET", "/api/info", undefined, AbortSignal.timeout(2000))
      await call(target, "GET", `/api/location?location[directory]=${encodeURIComponent(opts.root)}`, undefined, AbortSignal.timeout(60_000)).catch(() => {})
      opts.log(`opencode serve started on port ${port}`)
      return { ...target, child, env, stop }
    } catch { await sleep(200) }
  }
  await stop()
  const why = failed ?? "not ready in time"
  throw new ProviderError("opencode_start_failed", `opencode serve ${why}: ${clean(tail, [password])}`, "provider", false)
}
