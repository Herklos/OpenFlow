// Server-sent events: say what changed, the page refetches it. fs.watch wakes a scan; a poll covers what it misses.
import { readdirSync, statSync, watch, type FSWatcher } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { join } from "node:path"
import { listProgress, progressDir } from "../evals/progress.ts"
import { hostStatus } from "../host/index.ts"
import { runDir, runsDir } from "../run/journal.ts"
import type { StreamEvent } from "./contract.ts"
import { HttpError, SECURITY } from "./http.ts"
import type { RunIndex } from "./runs.ts"

export const MAX_STREAMS = 20
const PING_MS = 20_000
const POLL_MS = 1000
const DEBOUNCE_MS = 100
const WATCHED_RUNS = 32
const BUFFER_MAX = 1024 * 1024
const DONE = new Set(["succeeded", "failed", "cancelled"])

function signature(path: string): string {
  try {
    const stat = statSync(path)
    if (!stat.isDirectory()) return `${stat.size}:${stat.mtimeMs}`
    return readdirSync(path).filter((name) => !name.endsWith(".tmp")).sort().map((name) => `${name}=${signature(join(path, name))}`).join(",")
  } catch { return "" }
}

export function createStream(options: { root: string; runs: RunIndex; pingMs?: number }) {
  const { root, runs } = options
  const flowsDir = join(root, ".flows")
  const clients = new Set<ServerResponse>()
  const watchers = new Map<string, FSWatcher>()
  let timers: ReturnType<typeof setInterval>[] = []
  let debounce: ReturnType<typeof setTimeout> | undefined
  let seen = new Map<string, number>()
  let flows = ""
  let records = ""
  let evals = new Map<string, string>()
  let host = false
  let scanning: Promise<void> | undefined

  const frame = (event: StreamEvent) => {
    const { type, ...data } = event
    return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`
  }
  const write = (res: ServerResponse, text: string) => {
    if (res.writableLength > BUFFER_MAX) res.destroy()
    else res.write(text)
  }
  const broadcast = (event: StreamEvent) => { for (const res of clients) write(res, frame(event)) }

  const follow = (dirs: Set<string>) => {
    for (const [dir, watcher] of watchers) if (!dirs.has(dir)) { watcher.close(); watchers.delete(dir) }
    for (const dir of dirs) {
      if (watchers.has(dir)) continue
      try {
        const watcher = watch(dir, schedule)
        watcher.on("error", () => { watcher.close(); watchers.delete(dir) })
        watchers.set(dir, watcher)
      } catch { /* not there yet; the poll sees it */ }
    }
  }

  const look = async (announce: boolean) => {
    const dirs = new Set([flowsDir, join(flowsDir, "flows"), join(flowsDir, "domains"), runsDir(root), progressDir(root)])
    const next = new Map<string, number>()
    for (const { seq, summary } of runs.scan()) {
      next.set(summary.id, seq)
      if (!DONE.has(summary.status) && dirs.size < WATCHED_RUNS) dirs.add(runDir(root, summary.id))
      if (announce && seen.get(summary.id) !== seq) broadcast({ type: "run", id: summary.id, seq, status: summary.status })
    }
    const removed = [...seen.keys()].some((id) => !next.has(id))
    seen = next
    const files = `${signature(join(flowsDir, "flows"))}|${signature(join(flowsDir, "domains"))}|${signature(join(flowsDir, "config.yaml"))}|${signature(join(flowsDir, "packs.lock"))}|${signature(join(flowsDir, "state", "suspended.json"))}`
    if (announce && (files !== flows || removed)) broadcast({ type: "flows" })
    flows = files
    const kept = `${signature(join(flowsDir, "kinds"))}|${signature(join(flowsDir, "records"))}`
    if (announce && kept !== records) broadcast({ type: "records" })
    records = kept
    const rows = new Map(listProgress(root).map((p) => [p.name, p]))
    for (const [name, p] of rows) {
      if (!announce || evals.get(name) === JSON.stringify(p)) continue
      broadcast({ type: "eval", name, running: p.running, done: p.done, total: p.total, spent_usd: p.spent_usd, ...(p.stopped ? { stopped: p.stopped } : {}) })
    }
    evals = new Map([...rows].map(([name, p]) => [name, JSON.stringify(p)]))
    const { running } = await hostStatus(root)
    if (announce && running !== host) broadcast({ type: "host", running })
    host = running
    if (clients.size) follow(dirs)
  }

  const scan = (announce = true) => (scanning ??= look(announce).catch(() => {}).finally(() => { scanning = undefined }))

  function schedule() {
    debounce ??= setTimeout(() => { debounce = undefined; void scan() }, DEBOUNCE_MS)
  }

  const stop = () => {
    for (const timer of timers) clearInterval(timer)
    timers = []
    clearTimeout(debounce)
    debounce = undefined
    follow(new Set())
  }

  const add = async (req: IncomingMessage, res: ServerResponse) => {
    if (clients.size >= MAX_STREAMS) throw new HttpError(503, "too_many_streams", "Too many open pages. Close one and reload.")
    const first = !clients.size
    clients.add(res)
    req.on("close", () => {
      clients.delete(res)
      if (!clients.size) stop()
    })
    res.writeHead(200, { ...SECURITY, "Content-Type": "text/event-stream; charset=utf-8", Connection: "keep-alive" })
    res.flushHeaders()
    // The baseline is taken before hello, so whatever changes after hello is announced.
    if (first) await scan(false)
    if (!clients.has(res)) return
    write(res, frame({ type: "hello" }))
    if (!timers.length) {
      timers = [setInterval(() => { void scan() }, POLL_MS), setInterval(() => { for (const client of clients) write(client, ": ping\n\n") }, options.pingMs ?? PING_MS)]
    }
  }

  const close = () => {
    stop()
    for (const res of clients) res.end()
    clients.clear()
  }

  return { add, close }
}
