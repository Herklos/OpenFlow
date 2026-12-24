// `openflow run`: with its own host when none is running, else through the inbox.
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { checkInputs, loadFlows } from "../def/index.ts"
import { HostRunning, hostStatus, startHost, type Host } from "../host/index.ts"
import { gestureResult, newId, sendGesture } from "../host/inbox.ts"
import type { Gesture, Json } from "../types.ts"
import { CliError, pairs, parse, projectConfig, projectRoot, QUEUED, type Command, type Context } from "./common.ts"
import { problemsOf } from "./flows.ts"
import { follow, type Outcome } from "./follow.ts"

const USAGE = "run <flow> [--input k=v]... [--input-file f] [--title t] [--detach] [--json]"

function inputsOf(context: Context, file: string | undefined, flags: string[]): Record<string, Json> {
  let base: Record<string, Json> = {}
  if (file !== undefined) {
    let value: unknown
    try { value = JSON.parse(readFileSync(resolve(context.cwd, file), "utf8")) } catch (e) { throw new CliError(`--input-file ${file}: ${(e as Error).message}`) }
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new CliError(`--input-file ${file}: needs a JSON object`)
    base = value as Record<string, Json>
  }
  return { ...base, ...pairs(flags, "--input") }
}

function report(context: Context, id: string, outcome: Outcome, json: boolean): number {
  const { run, needs, lost } = outcome
  const status = run?.status ?? "queued"
  if (json) context.out(JSON.stringify({ run: id, flow: run?.flow, status, outputs: run?.outputs, error: run?.error, needs }))
  else {
    context.out(`${id} ${status}`)
    if (run?.outputs !== undefined) context.out(JSON.stringify(run.outputs, null, 2))
    for (const need of needs) {
      const index = need.index === undefined ? "" : ` --index ${need.index}`
      context.out(`decide with: openflow decide ${need.run} ${need.node} ${need.request.options.map((o) => o.id).join("|")}${index}`)
    }
  }
  if (lost) {
    context.err("the host stopped; the run goes on when a host starts again")
    return 1
  }
  if (status === "succeeded") return 0
  return status === "failed" || status === "cancelled" ? 1 : 3
}

export const run: Command = async (context, argv) => {
  const args = parse(argv, { input: "list", "input-file": "string", title: "string", detach: "boolean", json: "boolean" }, 1, 1, USAGE)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const name = args.args[0]!
  const flow = loadFlows(root, config).find((f) => f.name === name)
  if (!flow) throw new CliError(`no flow ${name}`)
  const errors = problemsOf(flow).filter((p) => p.severity === "error")
  if (!flow.def || errors.length) throw new CliError(errors.map((p) => `${p.path}: ${p.message}`).join("\n"))
  const raw = inputsOf(context, args.text("input-file"), args.list("input"))
  const checked = checkInputs(flow.def, raw)
  if (checked.problems.length) throw new CliError(checked.problems.map((p) => `${p.path}: ${p.message}`).join("\n"))

  const id = newId()
  const title = args.text("title")
  const gesture: Gesture = { type: "start", flow: name, inputs: checked.inputs, run: id, ...(title === undefined ? {} : { title }) }
  const json = args.flag("json")
  const print = json ? context.err : context.out
  const stop = new AbortController()
  const onSignal = () => stop.abort()

  let host: Host | undefined
  if (!args.flag("detach") && !hostStatus(root).running) {
    try { host = await startHost({ root, log: context.err, schedule: false }) } catch (e) {
      if (!(e instanceof HostRunning)) throw e
    }
  }
  if (!host) {
    const running = hostStatus(root).running
    const sent = sendGesture(root, gesture)
    const result = running ? await gestureResult(root, sent.id, 15_000) : undefined
    if (result && !result.ok) throw new CliError(result.message)
    if (!running || (args.flag("detach") && !result)) {
      context.out(json ? JSON.stringify({ run: id, status: "queued" }) : id)
      context.err(running ? "queued: the host has not answered yet" : QUEUED)
      return 2
    }
    if (args.flag("detach")) {
      context.out(json ? JSON.stringify({ run: id, status: "started" }) : id)
      return 0
    }
  }

  process.on("SIGINT", onSignal)
  process.on("SIGTERM", onSignal)
  try {
    if (host) {
      const result = await host.engine.apply(gesture)
      if (!result.ok) throw new CliError(result.message)
    }
    print(`${id} ${name}`)
    const tty = !json && !!process.stdin.isTTY && !!process.stdout.isTTY
    const decide = async (answer: Gesture) => {
      if (host) {
        const result = await host.engine.apply(answer)
        return result.ok ? undefined : result.message
      }
      const result = await gestureResult(root, sendGesture(root, answer).id, 15_000)
      return result ? (result.ok ? undefined : result.message) : "the host has not answered"
    }
    const outcome = await follow(context, { root, id, print, signal: stop.signal, alive: () => !!host || hostStatus(root).running, decide: tty ? decide : undefined })
    if (stop.signal.aborted) {
      context.err(`interrupted: ${id} goes on when a host starts again (openflow up), or openflow cancel ${id}`)
      return 130
    }
    // Closing now would cut off other runs that this host picked up.
    if (host) {
      const others = host.engine.list().filter((r) => r.id !== id && (r.status === "running" || r.status === "queued"))
      if (others.length) context.err(`waiting for ${others.length} other run(s) this host picked up (Ctrl+C to leave them for later)`)
      await Promise.race([host.engine.idle(), new Promise((done) => stop.signal.addEventListener("abort", done))])
    }
    return report(context, id, outcome, json)
  } finally {
    await host?.close()
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
  }
}
