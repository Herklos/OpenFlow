import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { TestContext } from "node:test"
import type { AgentProvider, AgentRequest, FlowsConfig } from "../../../src/flow/types.ts"

export const CONFIG = `version: 1
default_provider: fake
providers:
  fake: { type: mock }
models:
  writer: acme/small
  big: acme/large
  reviewer: openai/gpt-x
`

export const FLOW = `version: 1
inputs:
  message: { type: string, required: true }
nodes:
  sort:
    type: agent
    model: writer
    prompt_file: sort.md
    output: { type: object, required: [category], properties: { category: { type: string, enum: [bill, bug] } } }
  fix:
    type: human
    prompt: "Right?"
    options: [ { id: ok, label: OK } ]
    fields:
      category: { type: string, default: "{{ nodes.sort.output.category }}" }
edges:
  - sort -> fix
`

export const EVAL = `version: 1
flow: triage
node: sort
models: [writer, big]
cases:
  - name: money
    inputs: { message: "I was charged twice" }
    checks: ["output.category == 'bill'"]
  - name: crash
    inputs: { message: "It crashes" }
    checks: ["output.category == 'bug'"]
`

export function project(t: TestContext, extra: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "openflow-eval-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const files = { ".flows/config.yaml": CONFIG, ".flows/flows/triage.yaml": FLOW, ".flows/prompts/sort.md": "Sort: {{ inputs.message }}", ".flows/prompts/short.md": "{{ inputs.message }}?", ".flows/evals/triage.yaml": EVAL, ...extra }
  for (const [path, text] of Object.entries(files)) write(path, text)
  return { root, write }
}

export const catalog = (price?: { input: number; output: number }) => JSON.stringify({
  at: new Date().toISOString(), bin: "opencode", source: "server", providers: [],
  models: ["acme/small", "acme/large", "openai/gpt-x"].map((ref) => ({ ref, provider: ref.split("/")[0], name: ref, tools: true, ...(price ? { price } : {}) })),
})

/** Says "bill" always; the judge says yes. `cost` is what each call reports. */
export function scripted(seen: AgentRequest[], cost?: number, fail?: (request: AgentRequest) => Error | undefined) {
  return (config: FlowsConfig) => new Map(Object.keys(config.providers).map((name): [string, AgentProvider] => [name, {
    name,
    async run(request) {
      seen.push(request)
      const error = fail?.(request)
      if (error) throw error
      const reply = request.node === "eval-judge" ? { pass: true, why: "fine" } : { category: "bill" }
      return { text: JSON.stringify(reply), model: request.model, usage: { input_tokens: 100, output_tokens: 10, ...(cost === undefined ? {} : { cost_usd: cost }) } }
    },
  }]))
}
