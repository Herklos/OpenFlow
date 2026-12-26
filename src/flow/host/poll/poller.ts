// `type: poll` triggers. .flows/state/polls.json holds the keys seen and the runs still to be started:
// both are saved in one write before anything starts, so an item starts at most one run.
import { mask } from "../../connect/mask.ts"
import { evaluate, renderTemplate } from "../../def/index.ts"
import { truthy } from "../../def/expr-eval.ts"
import type { Applied } from "../../run/index.ts"
import type { FlowsConfig, Json, LoadedFlow, PollTrigger } from "../../types.ts"
import { hiddenKey } from "../../privacy/match.ts"
import { triggeredId } from "../flow-trigger.ts"
import { stateFile } from "../state.ts"
import { ask } from "./fetch.ts"

export const KEYS_MAX = 5000
const WAIT_MAX = 86_400_000

export type PollFiring = { flow: string; inputs: Record<string, Json>; run: string; trigger: "poll" }
export type PollStart = (firing: PollFiring) => Promise<Applied>

type Entry = { flow: string; connection: string; seen: string[]; started?: boolean; last?: string; failures?: number; failing_since?: string; error?: string }
type State = { polls: Record<string, Entry>; pending: Record<string, PollFiring> }

function watched(flows: LoadedFlow[]) {
  const out: { id: string; flow: string; trigger: PollTrigger }[] = []
  const used = new Set<string>()
  for (const flow of flows) {
    for (const trigger of flow.def?.triggers ?? []) {
      if (trigger.type !== "poll") continue
      // What is asked and what tells items apart: a change of those starts over, a change of inputs does not.
      let id = `${flow.name}:${JSON.stringify([trigger.connection, trigger.tool, trigger.get, trigger.arguments, trigger.query, trigger.items, trigger.key])}`
      while (used.has(id)) id += "+"
      used.add(id)
      out.push({ id, flow: flow.name, trigger })
    }
  }
  return out
}

/** Items by their key, the first of equal ones. */
function keyed(trigger: PollTrigger, result: Json): Map<string, Json> {
  const items = evaluate(trigger.items, { result })
  if (!Array.isArray(items)) throw new Error(`items (${trigger.items}) is not a list: the answer is ${JSON.stringify(result)?.slice(0, 200)}`)
  if (items.length > KEYS_MAX) throw new Error(`the answer holds ${items.length} items, more than ${KEYS_MAX}: ask for fewer`)
  const out = new Map<string, Json>()
  items.forEach((item, i) => {
    const key = evaluate(trigger.key, { item })
    if ((typeof key !== "string" && typeof key !== "number") || key === "") throw new Error(`item ${i + 1} has no key: ${trigger.key} gives ${JSON.stringify(key)}`)
    const name = String(key).slice(0, 500)
    if (!out.has(name)) out.set(name, item)
  })
  return out
}

/** What an answer asks for, given what was seen before: the items to start, and the keys to remember. */
function choose(trigger: PollTrigger, entry: Pick<Entry, "seen" | "started">, found: Map<string, Json>) {
  const seen = new Set(entry.seen)
  // `records forget` leaves a hash in place of a key that held a person.
  const stored = (key: string) => (seen.has(key) ? key : seen.has(hiddenKey(key)) ? hiddenKey(key) : undefined)
  const start: { key: string; inputs: Record<string, Json> }[] = []
  const taken: string[] = []
  const problems: string[] = []
  let later = 0
  if (!entry.started && !trigger.backlog) taken.push(...found.keys())
  else {
    for (const [key, item] of found) {
      if (stored(key)) continue
      try {
        if (trigger.when !== undefined && !truthy(evaluate(trigger.when, { item }))) continue
        if (start.length >= trigger.max) { later++; continue }
        start.push({ key, inputs: Object.fromEntries(Object.entries(trigger.inputs).map(([name, value]) => [name, renderTemplate(value, { item })])) })
      } catch (e) {
        problems.push(`${key.slice(0, 80)}: ${(e as Error).message}`)
      }
      taken.push(key)
    }
  }
  return { start, taken, stored, problems, later, noting: !entry.started && !trigger.backlog, seen: [...found.keys()].filter((key) => stored(key)).length }
}

/** What a poll of a flow would start now. Nothing is started and nothing is remembered. */
export async function previewPoll(root: string, config: FlowsConfig, flow: LoadedFlow, signal: AbortSignal) {
  const { polls } = stateFile<State>(root, "polls.json", { polls: {}, pending: {} }).data
  return Promise.all(watched([flow]).map(async ({ id, trigger }) => {
    const found = keyed(trigger, await ask(root, config, trigger, signal))
    const { start, problems, later, noting, seen } = choose(trigger, polls[id] ?? { seen: [] }, found)
    return { connection: trigger.connection, items: found.size, start, problems, later, noting, seen }
  }))
}

export function createPoller(root: string, log: (line: string) => void, config: () => FlowsConfig) {
  const state = stateFile<State>(root, "polls.json", { polls: {}, pending: {} })
  const { polls, pending } = state.data
  const running = new Map<string, Promise<void>>()
  const stop = new AbortController()
  let starting: Promise<void> | undefined

  async function start(run: PollStart) {
    for (const [id, firing] of Object.entries(pending)) {
      let result: Applied
      try { result = await run(firing) } catch (e) { result = { ok: false, error: "engine_error", message: (e as Error).message } }
      if (!result.ok && result.error === "closed") return
      if (!result.ok) log(`poll of ${firing.flow}: ${result.message}`)
      delete pending[id]
      state.save()
    }
  }

  const drain = (run: PollStart) => starting ??= start(run).finally(() => { starting = undefined })

  /** The runs the answer asks for go into `pending`, their keys into `seen`, in one save by the caller. */
  function take(id: string, trigger: PollTrigger, entry: Entry, found: Map<string, Json>, now: Date) {
    const { start: due, taken, stored, problems } = choose(trigger, entry, found)
    for (const problem of problems) log(`poll of ${entry.flow}, item ${problem}`)
    for (const { key, inputs } of due) {
      const run = triggeredId(now.toISOString(), id, key)
      pending[run] = { flow: entry.flow, inputs, run, trigger: "poll" }
    }
    // Keys still in the answer move to the end, so that the oldest dropped are those that are gone.
    const present = [...found.keys()].flatMap((key) => stored(key) ?? [])
    const moved = new Set([...present, ...taken])
    entry.seen = [...entry.seen.filter((key) => !moved.has(key)), ...present, ...taken].slice(-KEYS_MAX)
    entry.started = true
  }

  async function poll(id: string, trigger: PollTrigger, entry: Entry, now: Date, run: PollStart) {
    try {
      const found = keyed(trigger, await ask(root, config(), trigger, stop.signal))
      if (stop.signal.aborted || polls[id] !== entry) return
      take(id, trigger, entry, found, now)
      delete entry.failures
      delete entry.failing_since
      delete entry.error
    } catch (e) {
      if (stop.signal.aborted) return
      entry.failures = (entry.failures ?? 0) + 1
      entry.failing_since ??= now.toISOString()
      entry.error = mask((e as Error).message).slice(0, 500)
      log(`poll of ${entry.flow} (${trigger.connection}), failure ${entry.failures}: ${entry.error}`)
    }
    state.save()
    await drain(run)
  }

  const wait = (trigger: PollTrigger, failures = 0) => Math.max(trigger.every_ms, Math.min(trigger.every_ms * 2 ** Math.min(failures, 20), WAIT_MAX))

  /** Starts what is due and returns at once: a slow server does not hold up the host. */
  function tick(flows: LoadedFlow[], now: Date, run: PollStart): void {
    const found = watched(flows)
    let changed = false
    // A flow that does not load keeps its entries: it is probably being edited.
    const valid = new Set(flows.filter((f) => f.def).map((f) => f.name))
    for (const [id, entry] of Object.entries(polls)) {
      if (!valid.has(entry.flow) || found.some((w) => w.id === id)) continue
      delete polls[id]
      changed = true
    }
    if (changed) state.save()
    if (Object.keys(pending).length) void drain(run)
    for (const { id, flow, trigger } of found) {
      if (running.has(id)) continue
      const entry = polls[id] ??= { flow, connection: trigger.connection, seen: [] }
      const since = entry.last === undefined ? Infinity : now.getTime() - Date.parse(entry.last)
      if (since >= 0 && since < wait(trigger, entry.failures)) continue
      entry.last = now.toISOString()
      state.save()
      running.set(id, poll(id, trigger, entry, now, run).catch((e) => log(`poll of ${flow}: ${(e as Error).message}`)).finally(() => running.delete(id)))
    }
  }

  const idle = async () => { await Promise.all([...running.values(), starting]) }

  return {
    tick,
    idle,
    async close() {
      stop.abort()
      await idle()
    },
  }
}
