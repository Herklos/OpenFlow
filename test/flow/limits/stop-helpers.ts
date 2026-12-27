// A paid model that says what it has used while it works, and ends only when the test says so.
import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { EngineOptions } from "../../../src/flow/run/index.ts"
import type { AgentProvider, AgentRequest, AgentResult, Usage } from "../../../src/flow/types.ts"
import { project, until } from "../run/helpers.ts"

export type Call = AgentRequest & {
  signal: AbortSignal
  /** All this call has used so far. */
  use(cost: number, doing?: string): void
  end(text?: string): void
}

export class Paid implements AgentProvider {
  readonly name = "fake"
  calls: Call[] = []
  /** An agent that is slow to stop: its call ends when the test says so. */
  deaf = false

  run(request: AgentRequest, onEvent: Parameters<AgentProvider["run"]>[1], signal: AbortSignal): Promise<AgentResult> {
    const session = request.session ?? `s${this.calls.length + 1}`
    let usage: Usage | undefined
    onEvent({ kind: "status", text: "session", session })
    return new Promise((resolve, reject) => {
      if (!this.deaf) signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true })
      this.calls.push({
        ...request, signal,
        use: (cost, doing) => {
          usage = { cost_usd: cost, input_tokens: cost * 1000, output_tokens: 0 }
          if (doing) onEvent({ kind: "tool", text: doing, session })
          onEvent({ kind: "status", text: "usage", session, usage })
        },
        end: (text = "done") => (signal.aborted ? reject(new Error("stopped")) : resolve({ text, session, usage })),
      })
    })
  }
}

export function paid(flows: Record<string, string>, config = "") {
  const p = project(flows, config)
  const model = new Paid()
  const open = (more: Partial<EngineOptions> = {}) => p.engine({ providers: new Map([["fake", model]]), ...more })
  const called = async (n: number) => {
    await until(() => model.calls.length >= n)
    assert.equal(model.calls.length, n)
    return model.calls[n - 1]!
  }
  const journal = (run: string) => readFileSync(join(p.root, ".flows", "runs", run, "events.ndjson"), "utf8").trim().split("\n")
  const events = (run: string) => journal(run).map((line) => JSON.parse(line) as { type: string; data: Record<string, any> })
  /** As a host that died after writing all but the last `n` events. */
  const cut = (run: string, n: number) => writeFileSync(join(p.root, ".flows", "runs", run, "events.ndjson"), `${journal(run).slice(0, -n).join("\n")}\n`)
  return { ...p, model, open, called, events, cut }
}

export const one = (rest = "", budget = "budget: { cost_usd: 1 }") => `
version: 1
${budget}
nodes:
  work: { type: agent, provider: fake, prompt: "do it"${rest ? `, ${rest}` : ""} }
`
