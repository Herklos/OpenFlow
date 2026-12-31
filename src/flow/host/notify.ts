// Tells a person what happened, by command or webhook. At least once; .flows/state/notify.json keeps what was sent.
import { createHash } from "node:crypto"
import { basename, resolve } from "node:path"
import { nearCaps } from "../limits/near.ts"
import { isQuiet } from "../ops/quiet.ts"
import { hide, runNeedles } from "../privacy/fields.ts"
import { readEvents, readNeeds, readRun } from "../run/read.ts"
import { configZone, wallOf } from "../time/zone.ts"
import type { FlowEvent, FlowsConfig, HumanRequest, Notify, NotifyOn, RunState } from "../types.ts"
import type { Restart } from "../web/contract.ts"
import { damagedRuns } from "../down/broken.ts"
import { deliver } from "./send.ts"
import { hasJournal, journalScanner, stateFile } from "./state.ts"

const TRIES = 3
const PARALLEL = 4

/** No prompt, output, input, log or error text: only what names the thing and says what to do. */
export type Notification = {
  id: string
  event: NotifyOn
  at: string
  project: string
  run: string
  flow: string
  flow_title?: string
  title?: string
  node?: string
  node_title?: string
  index?: number
  status: RunState["status"]
  reason?: "owner" | "budget" | "provider" | "damaged"
  options?: { id: string; label: string }[]
  assignee?: string
  due?: string
  /** How many files the question shows. Their names stay here: a path can hold what is personal. */
  files?: number
  /** The question was already sent once. */
  reminder?: boolean
  hint: string
}

/** A daily cap close to being reached. It is about no run. */
export type LimitWarning = {
  id: string
  event: "limit_near"
  at: string
  project: string
  level: "all" | "provider" | "domain" | "flow"
  name: string
  day_cost_usd: number
  spent_usd: number
  hint: string
}

/** Nothing ran for a while. It is about no run. */
export type RestartNote = { id: string; event: "restarted"; at: string; project: string; from: string; to: string; how: Restart["how"]; steps_cut: number; waiting: number; starts_missed: number; hint: string }

const WARNING = "n-limit-"

/** The day in the zone of the caps, as part of an id. */
function dayOf(at: Date): string {
  const { y, m, d } = wallOf(at, configZone())
  return `${y}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}`
}

function payload(root: string, run: RunState, event: FlowEvent): Notification | undefined {
  const d = event.data as { node?: string; index?: number; request?: HumanRequest; status?: string; reason?: string; providers?: string[]; first?: boolean }
  const base = {
    id: `n-${run.id}-${event.seq}`, at: event.ts, project: basename(resolve(root)), run: run.id, flow: run.flow,
    flow_title: run.def.title, title: run.title && hide(runNeedles(root, run), run.title),
  }
  // A conversation is told of once, and again only for what needs attention: not at every reply.
  if (event.type === "node_waiting" && d.request?.chat && !d.request.chat.notify) return
  if ((event.type === "node_waiting" || event.type === "node_reminded") && d.request) {
    const { assignee, due } = d.request
    const files = (d.request.shown?.length ?? 0) + (d.request.shown_more ?? 0)
    const node = d.node!
    const options = d.request.options.map(({ id, label }) => ({ id, label }))
    const index = d.index === undefined ? "" : ` --index ${d.index}`
    return {
      ...base, ...(assignee ? { assignee } : {}), ...(due ? { due } : {}), ...(files ? { files } : {}), ...(event.type === "node_reminded" ? { reminder: true } : {}), event: "needs", node, node_title: run.def.nodes.find((n) => n.id === node)?.title, index: d.index, status: "waiting", options,
      hint: d.request.chat ? `openflow talk ${run.id} ${node}${index}` : `openflow decide ${run.id} ${node} ${options.map((o) => o.id).join("|")}${index}`,
    }
  }
  // A subflow's end and pause reach the owner through the run that started it.
  if (run.parent) return
  // Runs that wait for a suspended provider share one question, asked by the first of them.
  if (event.type === "run_paused" && d.reason === "provider") {
    return d.first ? { ...base, event: "needs", status: "paused", reason: "provider", hint: `openflow providers resume ${d.providers?.[0]}` } : undefined
  }
  if (event.type === "run_paused") return { ...base, event: "paused", status: "paused", reason: d.reason === "budget" ? "budget" : "owner", hint: `openflow resume ${run.id}` }
  if (event.type === "run_finished" && (d.status === "failed" || d.status === "succeeded")) {
    return { ...base, event: d.status, status: d.status, node: (event.data.error as { node?: string } | undefined)?.node, hint: `openflow status ${run.id}` }
  }
}

const questionOf = (e: FlowEvent) => `${e.data.node}/${e.data.visit}/${e.data.index ?? ""}`

type Sent = { sent?: string; tries?: number; gave_up?: string }
type State = { targets: Record<string, string>; sent: Record<string, Sent & { run: string }> }
type Queued = { key: string; target: Notify; body: Notification | LimitWarning | RestartNote; due: number }

const targetKey = (target: Notify) => createHash("sha256").update(JSON.stringify(target)).digest("hex").slice(0, 12)

export type NotifierOptions = { root: string; targets: () => Notify[]; /** Left out: no `limit_near`. */ config?: () => FlowsConfig; quiet?: () => string | undefined; log: (line: string) => void; now: () => Date; retryMs?: number; /** The last time nothing ran. */ restart?: () => Restart | undefined }

export function createNotifier(options: NotifierOptions) {
  const { root, log, now } = options
  const retryMs = options.retryMs ?? 2000
  const state = stateFile<State>(root, "notify.json", { targets: {}, sent: {} })
  const { targets: since, sent } = state.data
  const scanner = journalScanner(root, log)
  const queue = new Map<string, Queued>()
  const flying = new Map<string, Promise<void>>()
  const reported = new Set<string>()
  let known = ""

  for (const [key, entry] of Object.entries(sent)) if (entry.run && !hasJournal(root, entry.run)) delete sent[key]

  const once = (line: string) => {
    if (!reported.has(line)) log(line)
    reported.add(line)
  }

  /** A target seen for the first time hears only what happens from now on. */
  function see(): Map<string, Notify> {
    const current = new Map(options.targets().map((target) => [targetKey(target), target]))
    let changed = false
    for (const key of current.keys()) {
      if (since[key]) continue
      since[key] = now().toISOString()
      changed = true
    }
    if (changed) state.save()
    const next = [...current.keys()].join()
    if (next !== known) {
      scanner.forget()
      for (const [key, item] of queue) if (!current.has(targetKey(item.target))) queue.delete(key)
    }
    known = next
    return current
  }

  function collect(current: Map<string, Notify>) {
    if (!current.size) return
    scanner.scan((id) => {
      const run = readRun(root, id)
      if (!run) return
      const root_flow = run.parent ? readRun(root, run.parent.run)?.flow : undefined
      const events = readEvents(root, id)
      // A question a rule answered asks nobody.
      const ruled = new Set(events.flatMap((e) => (e.type === "node_decided" && e.data.rule ? [questionOf(e)] : [])))
      for (const event of events) {
        if (event.type === "node_waiting" && ruled.has(questionOf(event))) continue
        const body = payload(root, run, event)
        if (!body) continue
        for (const [hash, target] of current) {
          const key = `${body.id}@${hash}`
          if (event.ts < since[hash]! || !target.on.includes(body.event) || sent[key]?.sent || sent[key]?.gave_up || queue.has(key)) continue
          if (target.flows && !target.flows.includes(run.flow) && !(root_flow && target.flows.includes(root_flow))) continue
          queue.set(key, { key, target, body, due: 0 })
        }
      }
    })
  }

  /** A stop of the host, and runs that it can not carry on. */
  function stops(current: Map<string, Notify>) {
    const project = basename(resolve(root))
    const found = options.restart?.()
    const bodies: (Notification | RestartNote)[] = found ? [{
      id: `n-restart-${found.to}`, event: "restarted", at: found.to, project, from: found.from, to: found.to, how: found.how, steps_cut: found.cut.length, waiting: found.cut.filter((one) => one.asks).length,
      starts_missed: found.missed.reduce((sum, one) => sum + one.times, 0), hint: "openflow status",
    }] : []
    for (const { run, flow } of damagedRuns(root)) bodies.push({ id: `n-damaged-${run}`, event: "needs", at: now().toISOString(), project, run, flow: flow ?? "", status: "paused", reason: "damaged", hint: `openflow repair ${run}` })
    for (const body of bodies) {
      for (const [hash, target] of current) {
        const key = `${body.id}@${hash}`
        if (body.at < since[hash]! || !target.on.includes(body.event) || sent[key]?.sent || sent[key]?.gave_up || queue.has(key)) continue
        if (body.event !== "restarted" && target.flows && !target.flows.includes(body.flow)) continue
        queue.set(key, { key, target, body, due: 0 })
      }
    }
  }

  /** Once a day for each level and target; `sent` keeps it over a restart. */
  function warn(current: Map<string, Notify>) {
    const config = options.config?.()
    const hearing = [...current].filter(([, target]) => target.on.includes("limit_near"))
    if (!config || !hearing.length) return
    const at = now()
    const today = `${WARNING}${dayOf(at)}-`
    for (const key of Object.keys(sent)) if (key.startsWith(WARNING) && !key.startsWith(today)) delete sent[key]
    try {
      const near = nearCaps(root, config, at)
      for (const [hash, target] of hearing) {
        for (const { key: level, ...found } of near(target.flows)) {
          const id = `${today}${level.replace(":", "-")}`
          const key = `${id}@${hash}`
          if (sent[key]?.sent || sent[key]?.gave_up || queue.has(key)) continue
          queue.set(key, { key, target, due: 0, body: { id, event: "limit_near", at: at.toISOString(), project: basename(resolve(root)), ...found, hint: "openflow limits" } })
        }
      }
    } catch (e) {
      once(`notify: the daily caps can not be read: ${(e as Error).message}`)
    }
  }

  const runOf = (body: Queued["body"]) => (body.event === "limit_near" || body.event === "restarted" ? "" : body.run)

  async function attempt(item: Queued) {
    const problem = await deliver(root, item.target, item.body)
    const entry = sent[item.key] ??= { run: runOf(item.body) }
    if (problem === undefined) {
      entry.sent = now().toISOString()
      queue.delete(item.key)
    } else {
      entry.tries = (entry.tries ?? 0) + 1
      log(`notify: ${item.body.id} try ${entry.tries} of ${TRIES} failed: ${problem}`)
      if (entry.tries >= TRIES) {
        entry.gave_up = now().toISOString()
        queue.delete(item.key)
      } else item.due = Date.now() + retryMs * entry.tries
    }
    state.save()
  }

  /** A question held over quiet hours and answered meanwhile is not worth a message in the morning. */
  function settled({ body }: Queued, quiet: string | undefined): boolean {
    // Held over night, a warning is about a day that is over.
    if (body.event === "limit_near") return !body.id.startsWith(`${WARNING}${dayOf(now())}-`)
    if (body.event === "restarted") return false
    if (body.event !== "needs" || body.node === undefined || !isQuiet(quiet, new Date(body.at))) return false
    return !readNeeds(root).some((n) => n.run === body.run && n.node === body.node && n.index === body.index)
  }

  function launch() {
    const quiet = options.quiet?.()
    if (isQuiet(quiet, now())) return
    for (const item of queue.values()) {
      if (flying.size >= PARALLEL) return
      if (flying.has(item.key) || item.due > Date.now()) continue
      if (settled(item, quiet)) {
        sent[item.key] = { run: runOf(item.body), gave_up: now().toISOString() }
        queue.delete(item.key)
        state.save()
        continue
      }
      const secret = "url" in item.target ? item.target.secret_env : undefined
      if (secret && !process.env[secret]) {
        once(`notify: ${secret} is not set, nothing is sent to the address that needs it`)
        continue
      }
      const running: Promise<void> = attempt(item)
        .catch((e) => log(`notify: ${(e as Error).message}`))
        .finally(() => { flying.delete(item.key) })
      flying.set(item.key, running)
    }
  }

  return {
    see: () => void see(),
    /** Never waits for a delivery. */
    tick() {
      const current = see()
      collect(current)
      warn(current)
      stops(current)
      launch()
    },
    /** Before the host closes: each delivery not yet tried gets one try; retries are left to the next host. */
    async flush() {
      const current = see()
      collect(current)
      warn(current)
      stops(current)
      for (const item of queue.values()) if (sent[item.key]?.tries) item.due = Infinity
      for (;;) {
        launch()
        if (!flying.size) return
        await Promise.race(flying.values())
        for (const item of queue.values()) if (sent[item.key]?.tries) item.due = Infinity
      }
    },
  }
}
