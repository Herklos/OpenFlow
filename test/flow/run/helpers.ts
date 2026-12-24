// A temp project, a fake provider and a clock the test moves by hand.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after } from "node:test"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { Engine } from "../../../src/flow/run/index.ts"
import type { EngineOptions } from "../../../src/flow/run/index.ts"
import type { AgentEvent, AgentProvider, AgentRequest, AgentResult, FlowsConfig, Gesture, Json, RunState } from "../../../src/flow/types.ts"

export type Reply = string | { text: string; session?: string; model?: string } | Error | "hang"

export class Fake implements AgentProvider {
  readonly name = "fake"
  calls: (AgentRequest & { signal: AbortSignal })[] = []
  held: { node: string; request: AgentRequest; resolve: (r: Reply) => void; signal: AbortSignal }[] = []
  script: (request: AgentRequest, call: number) => Reply = () => "ok"

  async run(request: AgentRequest, onEvent: (e: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult> {
    this.calls.push({ ...request, signal })
    let reply = this.script(request, this.calls.filter((c) => c.node === request.node).length)
    onEvent({ kind: "text", text: "working", session: `s-${request.node}` })
    if (reply === "hang") {
      reply = await new Promise<Reply>((resolve, reject) => {
        this.held.push({ node: request.node, request, resolve, signal })
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true })
      })
    }
    if (reply instanceof Error) throw reply
    return typeof reply === "string" ? { text: reply, session: `s-${request.node}` } : { session: `s-${request.node}`, ...reply }
  }

  release(node: string, reply: Reply = "ok") {
    const i = this.held.findIndex((h) => h.node === node && !h.signal.aborted)
    assert.ok(i >= 0, `nothing held for ${node}`)
    this.held.splice(i, 1)[0]!.resolve(reply)
  }
}

export class Clock {
  time = Date.parse("2026-01-01T00:00:00Z")
  timers = new Map<number, { at: number; fn: () => void }>()
  private next = 1
  now = () => new Date(this.time)
  set = (fn: () => void, ms: number) => {
    this.timers.set(this.next, { at: this.time + ms, fn })
    return this.next++
  }
  clear = (handle: unknown) => void this.timers.delete(handle as number)
  async advance(ms: number) {
    const end = this.time + ms
    for (;;) {
      const due = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      this.timers.delete(due[0])
      this.time = Math.max(this.time, due[1].at)
      due[1].fn()
      await tick()
    }
    this.time = end
  }
}

export const tick = () => new Promise<void>((r) => setImmediate(r))

export async function until(what: () => unknown, ms = 3000) {
  const end = Date.now() + ms
  while (!what()) {
    assert.ok(Date.now() < end, `timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

export function project(flows: Record<string, string>, config = "") {
  const base = mkdtempSync(join(tmpdir(), "openflow-"))
  const root = join(base, "repo")
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  write(".flows/config.yaml", `version: 1\nproviders: { fake: { type: mock } }\n${config}`)
  for (const [name, text] of Object.entries(flows)) write(`.flows/flows/${name}.yaml`, text)
  const engines: Engine[] = []
  after(async () => {
    for (const e of engines) await e.close()
    rmSync(base, { recursive: true, force: true })
  })
  const fake = new Fake()
  const clock = new Clock()
  const loaded = (): FlowsConfig => loadConfig(root).config
  const engine = async (options: Partial<EngineOptions> = {}) => {
    const e = new Engine({ root, config: loaded, providers: new Map([["fake", fake]]), now: clock.now, setTimer: clock.set, clearTimer: clock.clear, killGraceMs: 100, ...options })
    engines.push(e)
    await e.open()
    return e
  }
  return { root, base, write, fake, clock, engine }
}

export async function start(engine: Engine, flow: string, inputs: Record<string, Json> = {}, run?: string): Promise<string> {
  const result = await engine.apply({ type: "start", flow, inputs, run })
  assert.ok(result.ok, JSON.stringify(result))
  return result.run!
}

export async function send(engine: Engine, gesture: Gesture) {
  const result = await engine.apply(gesture)
  assert.ok(result.ok, JSON.stringify(result))
}

export async function finished(engine: Engine, id: string): Promise<RunState> {
  await engine.idle(id)
  return engine.get(id)!
}

export const statuses = (run: RunState) => Object.fromEntries(Object.values(run.nodes).map((n) => [n.id, n.status]))

export const agent = (rest = "") => `{ type: agent, provider: fake, prompt: "do it"${rest ? `, ${rest}` : ""} }`
