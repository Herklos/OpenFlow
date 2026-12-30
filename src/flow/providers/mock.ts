import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { ProviderError, type AgentEvent, type AgentProvider, type AgentRequest, type AgentResult, type Json, type OutputSchema, type ProviderConfig } from "../types.ts"
import { cancelled } from "./errors.ts"

type Config = Extract<ProviderConfig, { type: "mock" }>
type Fail = boolean | string | { code?: string; message?: string; kind?: "provider" | "agent"; retryable?: boolean }
export type MockStep = { match?: string; reply?: Json; delay_ms?: number; fail?: Fail }

const TYPES = new Set(["object", "array", "string", "number", "boolean"])

/** The last JSON object in the text that reads as an output schema. */
export function findSchema(text: string): OutputSchema | undefined {
  // After the contract's wording any typed object is the schema; elsewhere it must look like one.
  const marker = /matches (this|the) schema/i.exec(text)?.index
  let found: OutputSchema | undefined
  for (let start = text.indexOf("{", marker ?? 0); start >= 0; start = text.indexOf("{", start + 1)) {
    let depth = 0, quoted = false
    for (let i = start; i < text.length; i++) {
      const c = text[i]
      if (quoted) { if (c === "\\") i++; else if (c === '"') quoted = false; continue }
      if (c === '"') quoted = true
      else if (c === "{") depth++
      else if (c === "}" && --depth === 0) {
        try {
          const value = JSON.parse(text.slice(start, i + 1))
          if (TYPES.has(value.type) && (marker !== undefined || value.properties || value.items || value.required || value.enum)) { found = value; start = i }
        } catch { /* not JSON */ }
        break
      }
    }
  }
  return found
}

const SAMPLES: [string, string][] = [
  ["datetime", "2026-01-01T00:00"], ["ISO 8601", "2026-01-01T00:00"], ["date", "2026-01-01"], ["YYYY-MM-DD", "2026-01-01"],
  ["email", "mock@example.com"], ["url", "https://example.com"], ["http or https URL", "https://example.com"],
]

export function minimal(schema: OutputSchema, items = 0): Json {
  if (schema.enum?.length) return schema.enum[0]!
  if (schema.type === "string") {
    // The schema read back from a prompt has no `format`, only the words that stand for it.
    const about = `${schema.format ?? ""} ${schema.description ?? ""}`
    const found = SAMPLES.find(([marker]) => about.includes(marker))
    return found ? found[1] : "mock"
  }
  if (schema.type === "number") return 0
  if (schema.type === "boolean") return false
  if (schema.type === "array") return schema.items ? Array.from({ length: Math.min(items, 100) }, () => minimal(schema.items!, items)) : []
  return Object.fromEntries((schema.required ?? []).map((key) => [key, minimal(schema.properties?.[key] ?? { type: "string" }, items)]))
}

function talk(said: string[]): string {
  if (!said.length) return "Mock question: what would you like to talk about?"
  const heard = said.join(" ").replace(/\s+/g, " ")
  return `Mock reply: you said "${heard.length > 80 ? `${heard.slice(0, 79)}…` : heard}". Say more, or end the conversation.`
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((done, reject) => {
  const onAbort = () => { clearTimeout(timer); reject(cancelled()) }
  const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); done() }, ms)
  signal.addEventListener("abort", onAbort)
})

export class MockProvider implements AgentProvider {
  readonly name: string
  private config: Config
  private root: string
  private steps?: MockStep[]
  private count = 0

  constructor(name: string, config: Config, opts: { root: string }) {
    this.name = name
    this.config = config
    this.root = opts.root
  }

  private script(): MockStep[] {
    if (this.steps) return this.steps
    if (!this.config.script) return this.steps = []
    const list: unknown = JSON.parse(readFileSync(resolve(this.root, this.config.script), "utf8"))
    if (!Array.isArray(list)) throw new Error(`${this.config.script}: the mock script must be a JSON list`)
    return this.steps = list as MockStep[]
  }

  async check(): Promise<string[]> {
    try { this.script(); return [] } catch (e) { return [`${this.name}: ${(e as Error).message}`] }
  }

  async run(request: AgentRequest, onEvent: (event: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult> {
    if (signal.aborted) throw cancelled()
    const steps = this.script()
    const at = steps.findIndex((s) => s.match === undefined || s.match === request.node || request.prompt.includes(s.match))
    const step = at >= 0 ? steps.splice(at, 1)[0]! : {}
    const usage = { input_tokens: 0, output_tokens: 0, cost_usd: this.config.cost_usd ?? 0 }
    // As a model that has said what it used so far and is still at work.
    if (step.delay_ms && usage.cost_usd) onEvent({ kind: "status", text: "usage", usage })
    if (step.delay_ms) await wait(step.delay_ms, signal)
    if (step.fail) {
      const f = typeof step.fail === "object" ? step.fail : { message: typeof step.fail === "string" ? step.fail : undefined }
      throw new ProviderError(f.code ?? "mock_failure", f.message ?? "scripted failure", f.kind ?? "agent", f.retryable ?? true)
    }
    const schema = step.reply === undefined ? findSchema(request.prompt) : undefined
    const reply = step.reply ?? (schema ? minimal(schema, this.config.items) : request.chat ? talk(request.chat.said) : `mock reply for ${request.node} (visit ${request.visit})`)
    const text = typeof reply === "string" ? reply : JSON.stringify(reply)
    const session = request.session ?? `mock-${request.run}-${request.node}-${++this.count}`
    onEvent({ kind: "text", text, session })
    const model = request.model ?? this.config.model
    return { text, session, ...(model ? { model } : {}), usage }
  }
}
