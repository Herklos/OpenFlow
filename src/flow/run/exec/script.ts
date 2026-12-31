// Script nodes: a process group of its own, output to log.txt, bounded capture, killed as a group.
import { spawn } from "node:child_process"
import { accessSync, constants, createWriteStream, mkdirSync, writeFileSync } from "node:fs"
import { basename, join, resolve, sep } from "node:path"
import { gitEnv } from "../../../root.ts"
import { readDenies, sandboxEnv, sandboxUsable, wrapShell } from "../../../sandbox.ts"
import { renderTemplate, validateOutput } from "../../def/index.ts"
import { noteWork } from "../../providers/leftover.ts"
import type { FlowsConfig, Json, ScriptNode } from "../../types.ts"
import { nodeDir } from "../journal.ts"
import { freeMergeLock } from "../merge-lock.ts"
import { parseAnswer } from "../../connect/answer.ts"
import { byteMask, mask, maskCut } from "../../connect/mask.ts"
import { privatePaths, secretStates, standInSecrets } from "../../connect/secrets.ts"
import { renderSecret } from "../../connect/template.ts"
import { textOf, type Scope } from "../scope.ts"
import { idleGuard } from "./idle.ts"
import { fail, messageOf, type Outcome } from "./outcome.ts"

const CAPTURE = 8 * 1024 * 1024

export type ScriptJob = {
  root: string
  config: FlowsConfig
  node: ScriptNode
  run: string
  visit: number
  index?: number
  scope: Scope
  inputs: Record<string, Json>
  /** A worktree path, when the node runs in one. */
  tree?: string
  killGraceMs: number
  /** In a dry run: no network, and nothing outside this folder is written. */
  only_write?: string
  /** In a dry run and under `openflow test`: secrets are made up. */
  stand_in?: boolean
}

const probed = new Map<string, boolean>()

function usable(network: "allow" | "deny"): boolean {
  const known = probed.get(network)
  if (known !== undefined) return known
  const ok = sandboxUsable(process.platform, { network })
  probed.set(network, ok)
  return ok
}

/** What to do about a sandbox that cannot be used here. */
export const sandboxAdvice = (platform = process.platform) => platform === "linux"
  ? "install bubblewrap (apt install bubblewrap) and allow user namespaces"
  : platform === "darwin" ? "sandbox-exec (Seatbelt) must work" : `there is no sandbox for ${platform}`

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

const isShell = (bin: string) => /^(?:ba|da|z|k|a)?sh$/.test(basename(bin))
/** How an interpreter takes a program as an argument. */
const evalFlag = (bin: string) => /^(?:node|bun|ruby|perl)$/.test(basename(bin)) ? "-e" : "-c"

class Tail {
  private parts: Buffer[] = []
  private size = 0
  dropped = false

  add(chunk: Buffer) {
    this.parts.push(chunk)
    this.size += chunk.length
    while (this.size > CAPTURE && this.parts.length) {
      const over = this.size - CAPTURE
      const head = this.parts[0]!
      this.dropped = true
      if (head.length <= over) this.parts.shift()
      else this.parts[0] = head.subarray(over)
      this.size -= Math.min(head.length, over)
    }
  }

  /** Masked before anyone cuts it: a cut through a value would leave half of it. */
  text() {
    const whole = Buffer.concat(this.parts).toString("utf8")
    return this.dropped ? maskCut(whole) : mask(whole)
  }
}

function executable(path: string): boolean {
  try { accessSync(path, constants.X_OK); return true } catch { return false }
}

/** `argv` inside the sandbox of scripts, adding to `env` what it needs; undefined when there is none here. */
export function sandboxed(root: string, config: FlowsConfig, argv: string[], env: NodeJS.ProcessEnv, own: string[], only?: string): string[] | undefined {
  const sb = only === undefined ? config.sandbox : { ...config.sandbox, network: "deny" as const }
  if (!usable(sb.network)) return
  const protectedDirs = [join(root, ".flows")]
  const deny = readDenies(env, [...sb.deny_read, ...privatePaths(root)], sb.allow_read).active
  const opts = { network: sb.network, env_allow: [...sb.env_allow, "OPENFLOW_*", ...own], ...(only === undefined ? {} : { only_write: only }) }
  Object.assign(env, sandboxEnv(protectedDirs, process.platform, deny, opts))
  return ["/bin/sh", "-c", wrapShell(`exec ${argv.map(quote).join(" ")}`, "/bin/sh", protectedDirs, process.platform, deny, opts)]
}

function prepare(job: ScriptJob) {
  const { node, scope, root } = job
  const render = (value: string) => textOf(renderTemplate(value, scope))
  const dir = nodeDir(root, job.run, node.id, job.visit, job.index)
  mkdirSync(dir, { recursive: true })
  const inputs = join(dir, "inputs.json")
  writeFileSync(inputs, JSON.stringify(job.inputs))
  const secrets = job.stand_in ? standInSecrets(job.config) : secretStates(root, job.config)
  const own = Object.fromEntries(Object.entries(renderSecret(node.env, scope, secrets) as Record<string, Json>).map(([k, v]) => [k, textOf(v)]))
  const env: NodeJS.ProcessEnv = { ...gitEnv(), ...own, OPENFLOW_RUN: job.run, OPENFLOW_NODE: node.id, OPENFLOW_ROOT: root, OPENFLOW_INPUTS: inputs, ...(job.only_write === undefined ? {} : { TMPDIR: job.only_write }) }
  const base = job.tree ?? root
  const cwd = node.cwd ? resolve(base, render(node.cwd)) : base
  const args = node.args.map(render)
  let argv: string[]
  if (node.run !== undefined) {
    const script = textOf(renderTemplate(node.run, scope, { shell: true }))
    argv = evalFlag(node.shell) === "-e" ? [node.shell, "-e", script, ...args] : [node.shell, "-c", script, ...(isShell(node.shell) ? [node.shell] : []), ...args]
  } else {
    const scripts = join(root, ".flows", "scripts")
    const file = resolve(scripts, node.file!)
    if (!file.startsWith(scripts + sep)) throw new Error("file must stay under .flows/scripts/")
    argv = executable(file) ? [file, ...args] : [node.shell, file, ...args]
  }
  if (node.sandbox) {
    const wrapped = sandboxed(root, job.config, argv, env, Object.keys(own), job.only_write)
    if (!wrapped) return { refused: true as const }
    argv = wrapped
  }
  return { refused: false as const, argv, cwd, env, dir, stdin: node.stdin === undefined ? undefined : render(node.stdin) }
}

export function runScript(job: ScriptJob, signal: AbortSignal): Promise<Outcome> {
  let ready: ReturnType<typeof prepare>
  try { ready = prepare(job) } catch (e) { return Promise.resolve(fail("script_setup", messageOf(e))) }
  if (ready.refused) return Promise.resolve(fail("sandbox_unavailable", `no usable sandbox: ${sandboxAdvice()}, or set "sandbox: false" on the node to opt out`, false))
  if (signal.aborted) return Promise.resolve(fail("aborted", "stopped before it started"))
  const { argv, cwd, env, dir, stdin } = ready
  return new Promise((done) => {
    const guard = idleGuard(job.node.idle_timeout_ms, signal)
    const log = createWriteStream(join(dir, "log.txt"), { flags: "a" })
    const stdout = new Tail()
    const stderr = new Tail()
    const child = spawn(argv[0]!, argv.slice(1), { cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] })
    const forget = noteWork(job.root, child.pid)
    let hard: NodeJS.Timeout | undefined
    let linger: NodeJS.Timeout | undefined
    let finished = false
    const kill = (sig: NodeJS.Signals) => {
      if (child.pid === undefined) return
      try { process.kill(-child.pid, sig) } catch { /* the group is gone */ }
    }
    const stop = () => {
      kill("SIGTERM")
      hard = setTimeout(() => kill("SIGKILL"), job.killGraceMs)
    }
    const end = (outcome: Outcome, cut = false) => {
      if (finished) return
      finished = true
      clearTimeout(linger)
      clearTimeout(hard)
      forget()
      guard.done()
      if (guard.signal.aborted) kill("SIGKILL")
      if (guard.signal.aborted || cut) freeMergeLock(cwd, job.run, job.node.id)
      guard.signal.removeEventListener("abort", stop)
      for (const one of [out, err]) log.write(one.flush())
      log.end(() => done(guard.failed(outcome)))
    }
    guard.signal.addEventListener("abort", stop, { once: true })
    const out = byteMask()
    const err = byteMask()
    child.stdout.on("data", (c: Buffer) => { guard.touch(); stdout.add(c); if (!finished) log.write(out.push(c)) })
    child.stderr.on("data", (c: Buffer) => { guard.touch(); stderr.add(c); if (!finished) log.write(err.push(c)) })
    child.stdin.on("error", () => { /* the script closed stdin early */ })
    child.stdin.end(stdin ?? "")
    child.on("error", (e) => end(fail("spawn_failed", e.message)))
    // A background child that keeps the pipes open would hold the node for ever.
    child.on("exit", () => {
      guard.done()
      linger = setTimeout(() => {
        kill("SIGKILL")
        child.stdout.destroy()
        child.stderr.destroy()
      }, job.killGraceMs)
    })
    child.on("close", (code, sig) => end(judge(job.node, code, sig, stdout, stderr), code === null))
  })
}

function judge(node: ScriptNode, code: number | null, sig: string | null, stdout: Tail, stderr: Tail): Outcome {
  const exit_code = code ?? undefined
  const text: Json = { stdout: stdout.text(), stderr: stderr.text(), exit_code: code }
  if (code === null) return { ...fail("signal", `killed by ${sig}`), output: text }
  // Many tools, tsc and test runners among them, explain a failure on stdout.
  const why = (stderr.text().trim() || stdout.text().trim()).slice(-500)
  if (!node.ok_codes.includes(code)) return { ...fail("exit_code", why ? `exit code ${code}: ${why}` : `exit code ${code}`), output: text, exit_code }
  if (node.output_as !== "json") return { status: "succeeded", output: text, exit_code }
  if (stdout.dropped) return { ...fail("output_too_large", "stdout is too large to parse as JSON"), exit_code }
  let value: Json
  try { value = parseAnswer(stdout.text().trim()) } catch { return { ...fail("invalid_output", "stdout is not JSON"), exit_code } }
  const problems = node.output ? validateOutput(node.output, value) : []
  if (problems.length) return { ...fail("invalid_output", problems.join("; ")), output: value, exit_code }
  return { status: "succeeded", output: value, exit_code }
}
