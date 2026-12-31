import { spawn, spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { effectiveSandboxDirs, protectedPaths, readDenies, sandboxEnv, sandboxStatus, wrapShell } from "../../sandbox.ts"
import { privatePaths } from "../connect/secrets.ts"
import { mcpConfig } from "../gateway/inject.ts"
import { ProviderError, type AgentEvent, type AgentProvider, type AgentRequest, type AgentResult, type FlowsConfig, type ProviderConfig, type Usage } from "../types.ts"
import { cancelled, clean, fromText, nodeSecrets } from "./errors.ts"
import { noteWork } from "./leftover.ts"
import { killGroup, stopGroup } from "./process.ts"

type Config = Extract<ProviderConfig, { type: "command" }>
type Options = { env: NodeJS.ProcessEnv; root: string; log: (line: string) => void; sandbox: FlowsConfig["sandbox"] }

const OUTPUT_LIMIT = 32 * 1024 * 1024
const PLACEHOLDER = /\{(model|cwd|session|prompt|mcp_config)\}/g

/** Fill the placeholders. An argument with no value is dropped, together with the separate flag before it. */
export function fillArgs(args: string[], values: Record<string, string | undefined>, files: string[] = []): string[] {
  const out: { from: string; to: string }[] = []
  for (const arg of args) {
    // One argument per file, the separate flag before it said again each time.
    if (arg.includes("{files}")) {
      const last = out.at(-1)
      const flag = !arg.startsWith("-") && last?.from.startsWith("-") && !last.from.includes("=") ? out.pop() : undefined
      for (const file of files) out.push(...(flag ? [flag] : []), { from: arg, to: arg.replace("{files}", () => file) })
      continue
    }
    const missing = [...arg.matchAll(PLACEHOLDER)].some((m) => values[m[1]!] === undefined)
    if (!missing) out.push({ from: arg, to: arg.replace(PLACEHOLDER, (_, k: string) => values[k]!) })
    else if (!arg.startsWith("-") && out.at(-1)?.from.startsWith("-") && !out.at(-1)!.from.includes("=")) out.pop()
  }
  return out.map((a) => a.to)
}

const dig = (value: unknown, path: string): unknown =>
  path.split(".").reduce<any>((v, key) => v === null || typeof v !== "object" ? undefined : v[key], value)

/** The whole output as JSON, or its last line that is one (stream formats). */
function lastJson(stdout: string): unknown {
  for (const text of [stdout, ...stdout.trim().split("\n").reverse()]) {
    try {
      const value = JSON.parse(text)
      if (value !== null && typeof value === "object") return value
    } catch { /* try the next candidate */ }
  }
}

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

export class CommandProvider implements AgentProvider {
  readonly name: string
  private config: Config
  private opts: Options
  private closed = new AbortController()
  private running = new Set<Promise<unknown>>()

  constructor(name: string, config: Config, opts: Options) {
    this.name = name
    this.config = config
    this.opts = opts
  }

  async check(): Promise<string[]> {
    const bin = this.config.command[0]
    if (!bin) return [`${this.name}: command is empty`]
    const found = bin.includes("/") ? spawnSync("/bin/sh", ["-c", `test -x ${q(bin)}`], { cwd: this.opts.root }) : spawnSync("/bin/sh", ["-c", `command -v ${q(bin)}`], { env: this.opts.env })
    const problems = found.status === 0 ? [] : [`${this.name}: ${bin} is not an executable command`]
    if (this.config.sandbox && sandboxStatus(this.opts.sandbox) === "unavailable") problems.push(`${this.name}: the sandbox is not usable on this host`)
    return problems
  }

  async close(): Promise<void> {
    this.closed.abort()
    await Promise.allSettled(this.running)
  }

  run(request: AgentRequest, onEvent: (event: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult> {
    const done = this.spawn(request, onEvent, AbortSignal.any([signal, this.closed.signal]))
    this.running.add(done)
    void done.catch(() => {}).finally(() => this.running.delete(done))
    return done
  }

  private boxed(argv: string[], request: AgentRequest, env: NodeJS.ProcessEnv): { argv: string[]; env: NodeJS.ProcessEnv } {
    const status = sandboxStatus(this.opts.sandbox)
    if (status === "unavailable") throw new ProviderError("sandbox_unavailable", "the sandbox is not usable on this host", "agent", false)
    if (status === "off") {
      this.opts.log(`${this.name}: sandbox off by OPENBOARD_UNSAFE_NO_SANDBOX`)
      return { argv, env }
    }
    const flows = join(request.root, ".flows")
    mkdirSync(flows, { recursive: true })
    const dirs = effectiveSandboxDirs([flows, ...protectedPaths(request.root, this.opts.env), ...(request.readonly ? [request.cwd] : [])])
    const reads = readDenies(this.opts.env, [...this.opts.sandbox.deny_read, ...privatePaths(request.root)], this.opts.sandbox.allow_read)
    const denied = effectiveSandboxDirs(reads.active)
    // The sandbox unsets variables it was not told about: name the ones this provider and node set.
    const sb = { network: this.opts.sandbox.network, env_allow: [...this.opts.sandbox.env_allow, ...Object.keys(this.config.env), ...Object.keys(request.env)] }
    const script = wrapShell(`exec ${argv.map(q).join(" ")}`, "/bin/sh", dirs, process.platform, denied, sb)
    return { argv: ["/bin/sh", "-c", script], env: { ...env, ...sandboxEnv(dirs, process.platform, denied, sb) } }
  }

  private async spawn(request: AgentRequest, onEvent: (event: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult> {
    if (!request.gateway) return this.execute(request, undefined, onEvent, signal)
    const tools = mcpConfig(request.root, request.gateway)
    try {
      // The tool timeout is long because a call may wait for a person.
      const env = { ...request.env, OPENFLOW_MCP_URL: request.gateway.url, OPENFLOW_MCP_TOKEN: request.gateway.token, MCP_TOOL_TIMEOUT: "86400000" }
      return await this.execute({ ...request, env }, tools.path, onEvent, signal)
    } finally {
      tools.remove()
    }
  }

  private async execute(request: AgentRequest, mcp: string | undefined, onEvent: (event: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult> {
    if (signal.aborted) throw cancelled()
    const config = this.config
    const model = request.model ?? config.model
    const prompt = request.system && !request.session ? `${request.system}\n\n${request.prompt}` : request.prompt
    const template = [...config.command, ...(request.session ? config.resume_args ?? [] : [])]
    const args = fillArgs(template, { model, cwd: request.cwd, session: request.session, prompt, mcp_config: mcp }, request.files?.map((f) => f.path))
    if (config.prompt === "arg" && !template.some((a) => a.includes("{prompt}"))) args.push(prompt)
    if (!args.length) throw new ProviderError("spawn_failed", "command is empty", "provider", false)
    const env: NodeJS.ProcessEnv = { ...this.opts.env, ...config.env, ...request.env }
    const secrets = [...Object.values(config.env), ...nodeSecrets(request.env)]
    const boxed = config.sandbox ? this.boxed(args, request, env) : { argv: args, env }
    const child = spawn(boxed.argv[0]!, boxed.argv.slice(1), { cwd: request.cwd, env: boxed.env, detached: true, stdio: ["pipe", "pipe", "pipe"] })
    this.opts.log(`${this.name}: started ${args[0]} for ${request.run}/${request.node}`)
    const forget = noteWork(request.root, child.pid)
    let stdout = "", stderr = "", overflow = false
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
      if (stdout.length + chunk.length > OUTPUT_LIMIT) { overflow = true; killGroup(child, "SIGKILL"); return }
      stdout += chunk
      onEvent(config.result === "text" ? { kind: "text", text: chunk } : { kind: "activity", text: "" })
    })
    child.stderr!.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000)
      onEvent({ kind: "activity", text: "" })
    })
    child.stdin!.on("error", () => {})
    child.stdin!.end(config.prompt === "stdin" ? prompt : undefined)
    let stopping: Promise<void> | undefined
    const onAbort = () => { stopping = stopGroup(child) }
    signal.addEventListener("abort", onAbort)
    const code = await new Promise<number | string>((resolve) => {
      let linger: NodeJS.Timeout | undefined
      child.once("error", (e) => resolve(e.message))
      // A grandchild may keep the pipes open after the command ended: do not wait for it.
      child.once("exit", () => { linger = setTimeout(() => { child.stdout!.destroy(); child.stderr!.destroy() }, 2000) })
      child.once("close", (status, sig) => { clearTimeout(linger); resolve(status ?? sig ?? 1) })
    })
    signal.removeEventListener("abort", onAbort)
    await stopping
    killGroup(child, "SIGKILL")
    forget()
    if (signal.aborted) throw cancelled()
    if (typeof code === "string" && !child.pid) throw new ProviderError("spawn_failed", clean(`cannot start ${args[0]}: ${code}`, secrets), "provider", false)
    if (overflow) throw new ProviderError("output_too_large", "the command printed more than 32 MB", "agent", false)
    const json = config.result === "json" ? lastJson(stdout) : undefined
    const failedJson = dig(json, "is_error") === true
    if (code !== 0 || failedJson) {
      const said = failedJson ? String(dig(json, config.result_path ?? "result") ?? stdout.slice(-2000)) : stderr.trim() || stdout.slice(-2000)
      const error = fromText(said, secrets, "command_failed")
      throw new ProviderError(error.code, `${args[0]} ${code === 0 ? "reported an error" : `ended with ${code}`}: ${error.message}`, error.kind, error.retryable)
    }
    return this.parse(stdout, json, request, model, secrets)
  }

  private parse(stdout: string, json: unknown, request: AgentRequest, model: string | undefined, secrets: string[]): AgentResult {
    const config = this.config
    const base = { ...(model ? { model } : {}), ...(request.session ? { session: request.session } : {}) }
    if (config.result === "text") return { ...base, text: stdout.trim() }
    if (json === undefined) throw new ProviderError("bad_result", clean(`the command printed no JSON: ${stdout.slice(-300)}`, secrets))
    const found = config.result_path ? dig(json, config.result_path) : json
    if (found === undefined) throw new ProviderError("bad_result", `no ${config.result_path} in the JSON result`)
    const session = config.session_path ? dig(json, config.session_path) : undefined
    const cost = config.cost_path ? Number(dig(json, config.cost_path) ?? NaN) : NaN
    const usage: Usage | undefined = Number.isFinite(cost) ? { cost_usd: cost } : undefined
    return {
      ...base,
      text: typeof found === "string" ? found : JSON.stringify(found),
      ...(typeof session === "string" && session ? { session } : {}),
      ...(usage ? { usage } : {}),
    }
  }
}
