// Carrying one run without `openflow up`: a host for as long as it moves, or a single gesture applied here.
import { join } from "node:path"
import { acquireLock, LockHeld, type Lock } from "../../lock.ts"
import { HostRunning, hostStatus, startHost, type Host } from "../host/index.ts"
import { gestureResult, sendGesture } from "../host/inbox.ts"
import { Engine, type Applied } from "../run/index.ts"
import type { FlowsConfig, Gesture } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { CliError, type Context } from "./common.ts"
import { follow, treeOf, type Outcome } from "./follow.ts"

/** Undefined when another host holds the lock. It fires no schedules. */
export async function openHost(context: Context, root: string): Promise<Host | undefined> {
  if (hostStatus(root).running) return
  try { return await startHost({ root, log: context.err, schedule: false }) } catch (e) {
    if (!(e instanceof HostRunning)) throw e
  }
}

/**
 * Applies a pause or a cancel with no host, without starting anything: only this run and its subflows are opened.
 * Undefined when a host holds the lock.
 */
export async function applyHere(root: string, config: FlowsConfig, gesture: Exclude<Gesture, { type: "start" | "record" }>): Promise<Applied | undefined> {
  let lock: Lock
  try { lock = acquireLock(join(root, ".flows")) } catch (e) {
    if (e instanceof LockHeld) return
    throw e
  }
  const engine = new Engine({ root, config: () => config, providers: new Map() })
  try {
    for (const run of treeOf(root, gesture.run)) if (!["succeeded", "failed", "cancelled"].includes(run.status)) engine["reopen"](run.id)
    return await engine.apply(gesture)
  } finally {
    await engine.close()
    lock.release()
  }
}

/** The exact command that answers a question, with the other choices after it. */
export function decideCommand(need: NeedItem): string {
  const [first, ...others] = need.request.options.map((o) => o.id)
  const index = need.index === undefined ? "" : ` --index ${need.index}`
  const fields = Object.entries(need.request.fields).filter(([, spec]) => spec.required).map(([name, spec]) => ` --field ${name}=<${spec.type}>`).join("")
  return `openflow decide ${need.run} ${need.node} ${first}${index}${fields}${others.length ? `   # or ${others.join(", ")}` : ""}`
}

function report(context: Context, id: string, outcome: Outcome, json: boolean): number {
  const { run, needs, lost } = outcome
  const status = run?.status ?? "queued"
  if (json) context.out(JSON.stringify({ run: id, flow: run?.flow, status, outputs: run?.outputs, error: run?.error, needs }))
  else {
    context.out(`${id} ${status}`)
    if (run?.outputs !== undefined) context.out(JSON.stringify(run.outputs, null, 2))
    for (const need of needs) context.out(`decide with: ${decideCommand(need)}`)
    if (status === "paused") context.out(run?.pause?.reason === "provider" ? `lift with: openflow providers resume ${run.pause.providers?.[0]}` : `resume with: openflow resume ${id}`)
    if (status === "failed") context.out(`see why with: openflow ${run?.error?.node ? `log ${id} ${run.error.node}` : `status ${id}`}`)
  }
  if (lost) {
    context.err("the host stopped; the run goes on when a host starts again")
    return 1
  }
  if (status === "succeeded") return 0
  return status === "failed" || status === "cancelled" ? 1 : 3
}

export type Carried = {
  root: string
  /** The top-level run to follow. */
  id: string
  /** Ours to apply the gesture and to close. Without it the gesture was already sent to the running host. */
  host?: Host
  gesture: Gesture
  header: string
  json?: boolean
}

/** Follows a run to its end or its next question, and answers with the exit codes of `run`. */
export async function carry(context: Context, { root, id, host, gesture, header, json = false }: Carried): Promise<number> {
  const print = json ? context.err : context.out
  const stop = new AbortController()
  const onSignal = () => stop.abort()
  process.on("SIGINT", onSignal)
  process.on("SIGTERM", onSignal)
  try {
    // Only what happens from here on is printed. A gesture already sent is the start of the run.
    const since = new Map(host ? treeOf(root, id).map((run) => [run.id, run.seq]) : [])
    if (host) {
      const result = await host.engine.apply(gesture)
      if (!result.ok) throw new CliError(result.message)
    }
    print(header)
    const tty = !json && !!process.stdin.isTTY && !!process.stdout.isTTY
    const decide = async (answer: Gesture) => {
      if (host) {
        const result = await host.engine.apply(answer)
        return result.ok ? undefined : result.message
      }
      const result = await gestureResult(root, sendGesture(root, answer).id, 15_000)
      return result ? (result.ok ? undefined : result.message) : "the host has not answered"
    }
    const outcome = await follow(context, { root, id, since, print, signal: stop.signal, alive: () => !!host || hostStatus(root).running, decide: tty ? decide : undefined })
    if (stop.signal.aborted) {
      context.err(`interrupted: ${id} goes on when a host starts again (openflow up), or openflow cancel ${id}`)
      return 130
    }
    // Closing now would cut off other runs that this host picked up.
    if (host) {
      const others = host.engine.list().filter((r) => r.id !== id && r.parent?.run !== id && (r.status === "running" || r.status === "queued"))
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
