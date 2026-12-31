// Carrying one run without `openflow up`: a host for as long as it moves, or a single gesture applied here.
import { shownLines } from "./artifacts/shown.ts"
import { join } from "node:path"
import { signed } from "../people/me.ts"
import { acquireLock, LockHeld, type Lock } from "../../lock.ts"
import { HostRunning, hostStatus, startHost, type Host } from "../host/index.ts"
import { isObject } from "../def/expr-eval.ts"
import { gestureResult, sendGesture } from "../host/inbox.ts"
import { stopLeftovers } from "../providers/leftover.ts"
import { Engine, type Applied } from "../run/index.ts"
import { itemLabel } from "../run/items/label.ts"
import { readFold } from "../run/read.ts"
import type { FlowsConfig, Gesture, Json, RunState } from "../types.ts"
import type { NeedItem } from "../web/contract.ts"
import { clean, CliError, oneLine, questionLines, type Context, projectRoot } from "./common.ts"
import { follow, treeOf, type Outcome } from "./follow.ts"
import { namesOf } from "./items/progress.ts"
import { failedItems, itemCount, logOf } from "./items/words.ts"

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
export async function applyHere(root: string, config: FlowsConfig, gesture: Extract<Gesture, { run: string; type: "cancel" | "pause" | "resume" | "retry" | "decide" | "say" }>): Promise<Applied | undefined> {
  let lock: Lock
  try { lock = acquireLock(join(root, ".flows")) } catch (e) {
    if (e instanceof LockHeld) return
    throw e
  }
  if (gesture.type === "cancel") stopLeftovers(root, () => {})
  const engine = new Engine({ root, config: () => config, providers: new Map() })
  try {
    for (const run of treeOf(root, gesture.run)) if (!["succeeded", "failed", "cancelled"].includes(run.status)) {
      const live = engine["reopen"](run.id)
      // What it had used when its host died is written down before it ends.
      if (live && gesture.type === "cancel") engine["interrupt"](live)
    }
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
  if (need.request.chat) return `${need.request.chat.error ? `openflow retry ${need.run}   # or: ` : ""}openflow talk ${need.run} ${need.node}${index}${need.request.chat.error ? ", " : "   # or: "}openflow say ${need.run} ${need.node} "..."${index}, openflow decide ${need.run} ${need.node} ${[first, ...others].join("|")}${index}`
  const fields = Object.entries(need.request.fields).filter(([name, spec]) => spec.required || need.request.options[0]?.requires?.includes(name)).map(([name, spec]) => ` --field ${name}=${spec.type === "table" ? "@rows.csv" : `<${spec.type}>`}`).join("")
  const rows = Object.entries(need.request.fields).find(([name, spec]) => spec.type === "table" && !fields.includes(` ${name}=`))?.[0]
  const notes = [others.length ? `or ${others.join(", ")}` : "", rows ? `--field ${rows}=@rows.csv replaces the rows` : ""].filter(Boolean).join("; ")
  return `openflow decide ${need.run} ${need.node} ${first}${index}${fields}${notes ? `   # ${notes}` : ""}`
}

/** The result of a run whose flow names no outputs: what its last node made, in a few lines. */
const MAX_LINES = 5

const recordLine = (value: Json) => (isObject(value) && typeof value.id === "string" && typeof value.title === "string" ? `${value.id}  ${oneLine(value.title)}` : undefined)

function short(value: Json): string[] {
  if (value === null || value === "") return []
  if (typeof value === "string") return [oneLine(value)]
  const record = recordLine(value)
  if (record) return [record]
  if (Array.isArray(value)) {
    if (!value.length) return ["nothing"]
    const lines = value.slice(0, MAX_LINES).map((item) => recordLine(item) ?? oneLine(JSON.stringify(item)))
    return value.length > MAX_LINES ? [...lines, `and ${value.length - MAX_LINES} more`] : lines
  }
  if (isObject(value)) {
    // A script gives {stdout, ...} and an agent without a schema {text}: the words say more than the shape.
    const words = typeof value.stdout === "string" ? value.stdout : typeof value.text === "string" && Object.keys(value).length === 1 ? value.text : undefined
    if (words !== undefined) return words.trim() ? [oneLine(words)] : []
    if (!Object.keys(value).length) return []
  }
  return [oneLine(JSON.stringify(value))]
}

/** A line such as `# pass 12`, of the block of counts a test runner ends with. */
const COUNT = /^(?:#|ℹ) ([a-z_]+) ([\d.]+)$/

/** The last line with a word or a number in it; for the counts of a test runner, those that are not zero. */
function lastLine(text: string): string {
  const lines = text.split(/[\r\n]+/).map((line) => clean(line).trim()).filter((line) => /[\p{L}\p{N}]/u.test(line))
  const counts = lines.slice(lines.findLastIndex((line) => !COUNT.test(line)) + 1).map((line) => COUNT.exec(line)!)
  const said = counts.length > 1 ? counts.filter(([, , n]) => Number(n)).map(([, name, n]) => `${name} ${n}`).join(", ") : ""
  return oneLine(said || (lines.at(-1) ?? ""))
}

/** What one item gave, in one line. */
function itemWords(value: Json): string {
  if (isObject(value) && typeof value.stdout === "string") return lastLine(value.stdout) || lastLine(typeof value.stderr === "string" ? value.stderr : "")
  return Array.isArray(value) ? oneLine(JSON.stringify(value)) : short(value)[0] ?? ""
}

/** A list step that ended: its count, the items that failed (`status` has named them), and a few that passed. Undefined for any other step. */
function listEnding(root: string, run: RunState, id: string, failures: boolean): string[] | undefined {
  const node = run.def.nodes.find((n) => n.id === id)
  const state = run.nodes[id]
  if (!node?.for_each || !state?.items?.total || !Array.isArray(state.output)) return
  const fold = readFold(root, run.id)
  if (!fold) return
  const { output } = state
  const passed = Object.values(fold.nodes[id]!.units).filter((u) => u.state === "done").map((u) => u.index!).sort((a, b) => a - b)
  const name = namesOf(fold, node)
  const lines = passed.slice(0, MAX_LINES).map((i) => [itemLabel(i, name(i)), itemWords(output[i] ?? null)].filter(Boolean).join(": "))
  if (passed.length > MAX_LINES) lines.push(`and ${passed.length - MAX_LINES} more passed`)
  return [`${id}: ${itemCount(state.items)}`, ...[...(failures ? failedItems(run.id, state) : []), ...lines].map((line) => `  ${line}`)]
}

/** Without `outputs:` a run gives what its end nodes made, under their names. */
export function ending(root: string, run: RunState, failures = false): string[] {
  if (run.def.outputs) return run.outputs === undefined ? [] : [JSON.stringify(run.outputs, null, 2)]
  return Object.entries((run.outputs ?? {}) as Record<string, Json>).flatMap(([node, output]) => {
    const list = listEnding(root, run, node, failures)
    if (list) return list
    const lines = output === null ? [] : short(output)
    return lines.length === 1 ? [`${node}: ${lines[0]}`] : lines.length ? [`${node}:`, ...lines.map((line) => `  ${line}`)] : []
  })
}

function report(context: Context, id: string, outcome: Outcome, json: boolean): number {
  const { run, needs, lost, until, awaits } = outcome
  const status = run?.status ?? "queued"
  if (json) context.out(JSON.stringify({ run: id, flow: run?.flow, status, outputs: run?.outputs, error: run?.error, needs, until, awaits }))
  else {
    context.out(`${id} ${status}`)
    const root = projectRoot(context.cwd)
    const broken = status === "failed" ? run?.error?.node : undefined
    for (const line of run ? (broken && listEnding(root, run, broken, true)) || ending(root, run, true) : []) context.out(line)
    if (run?.waits_for) context.out(`it waits for ${run.waits_for}, which has the same value (one_at_a_time): see openflow status ${run.waits_for}`)
    for (const need of needs) {
      // What an agent said in a conversation was printed as it came.
      if (!need.request.chat) for (const line of [`${need.node}${need.index === undefined || need.request.picking ? "" : `[${need.index}]`} asks:`, ...questionLines(need.request.prompt)]) context.out(line)
      for (const line of shownLines(root, need.run, need.request)) context.out(`  ${line}`)
      context.out(`${need.request.chat ? "go on" : "decide"} with: ${decideCommand(need)}`)
    }
    if (awaits) context.out(`it waits for ${awaits}: \`openflow up\` carries it on`)
    else if (until) context.out(`it waits until ${new Date(until).toLocaleString("sv-SE").slice(0, 16)}: \`openflow up\` carries it on`)
    if (status === "paused") context.out(run?.pause?.reason === "provider" ? `lift with: openflow providers resume ${run.pause.providers?.[0]}` : `resume with: openflow resume ${id}`)
    if (status === "failed") context.out(`see why with: ${broken ? logOf(id, broken, run?.nodes[broken]?.failed?.[0]?.index) : `openflow status ${id}`}`)
  }
  if (lost) {
    context.err("the host stopped; the run goes on when a host starts again")
    return 1
  }
  if (status === "succeeded") return 0
  if (status === "queued") return 2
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

const RESTART_MS = 3000

/** Follows a run to its end or its next question, and answers with the exit codes of `run`. */
export async function carry(context: Context, { root, id, host: own, gesture, header, json = false }: Carried): Promise<number> {
  const print = json ? context.err : context.out
  let host = own
  const stop = new AbortController()
  const onSignal = () => stop.abort()
  process.on("SIGINT", onSignal)
  process.on("SIGTERM", onSignal)
  try {
    // Only what happens from here on is printed. A gesture already sent is the start of the run.
    let since: ReadonlyMap<string, number> = new Map(host ? treeOf(root, id).map((run) => [run.id, run.seq]) : [])
    if (host) {
      const result = await host.engine.apply(gesture)
      if (!result.ok) throw new CliError(result.message)
    }
    print(header)
    const tty = !json && !!process.stdin.isTTY && !!process.stdout.isTTY
    const decide = async (given: Gesture) => {
      const answer = signed(root, given)
      if (host) {
        const result = await host.engine.apply(answer)
        return result.ok ? undefined : result.message
      }
      const result = await gestureResult(root, sendGesture(root, answer).id, 15_000)
      return result ? (result.ok ? undefined : result.message) : "the host has not answered"
    }
    let outcome: Outcome
    for (;;) {
      outcome = await follow(context, { root, id, since, print, signal: stop.signal, alive: () => !!host || hostStatus(root).running, decide: tty ? decide : undefined, holds: host ? decideCommand : undefined, lists: !json })
      if (!outcome.lost || stop.signal.aborted) break
      // The host this run was given to has stopped. One that is only being restarted comes back first.
      const until = Date.now() + RESTART_MS
      while (!hostStatus(root).running && Date.now() < until && !stop.signal.aborted) await new Promise((done) => setTimeout(done, 100))
      if (stop.signal.aborted) break
      if (!hostStatus(root).running) {
        host = await openHost(context, root)
        if (host) print("the host stopped: this command carries the run on")
      }
      since = outcome.seen!
    }
    if (stop.signal.aborted) {
      context.err(`interrupted: ${id} goes on when a host starts again (openflow up), or openflow cancel ${id}`)
      return 130
    }
    // Closing now would cut off other runs that this host picked up.
    const mine = host
    if (mine) {
      const others = mine.engine.list().filter((r) => r.id !== id && r.parent?.run !== id && (r.status === "running" || r.status === "queued"))
      if (others.length) context.err(`waiting for ${others.length} other run(s) this host picked up (Ctrl+C to leave them for later)`)
      // Not `idle()` of all: a run waiting for a date is never idle.
      await Promise.race([Promise.all(others.map((r) => mine.engine.idle(r.id))), new Promise((done) => stop.signal.addEventListener("abort", done))])
    }
    return report(context, id, outcome, json)
  } finally {
    await host?.close()
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
  }
}
