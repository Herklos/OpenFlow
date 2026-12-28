// What an agent provider is given and gives back.
import type { Json } from "./json.ts"
import type { Usage } from "./runtime.ts"

// ---- provider adapter --------------------------------------------------------------------------------------
/** A file sent with a prompt. `path` is absolute. */
export type Attachment = { path: string; name: string; type: string }
export type AgentRequest = {
  files?: Attachment[]
  run: string
  node: string
  visit: number
  attempt: number
  title: string
  cwd: string
  /** Project root; `.flows/` lives here and must stay read-only to the agent. */
  root: string
  model?: string
  agent?: string
  system?: string
  /** Final prompt: templates resolved, skills and the output contract already appended by the engine. */
  prompt: string
  session?: string
  env: Record<string, string>
  options: { [key: string]: Json }
  isolated: boolean
  /** The tools of this attempt: an MCP server on loopback and its token, which must not be written down. */
  gateway?: { url: string; token: string }
  /** The names of its tools, for a provider that has to allow each. */
  gateway_tools?: string[]
  /** `access: read`: the provider passes what it can to keep the agent from writing. */
  readonly?: boolean
  /** How long the model may think. */
  effort?: string
  /** `access: none`: all the agent needs is in its prompt, and it gets no tool. */
  toolless?: boolean
  /** `access: { files }`: the files and folders (with all below them) it may read, relative to `cwd`; `shut` are links inside them. */
  reads?: { files: string[]; folders: string[]; shut: string[] }
  /** A turn of a `chat` node: what the person said since the last reply. */
  chat?: { said: string[] }
}
export type AgentResult = { text: string; session?: string; model?: string; usage?: Usage }
/** `activity` only says the agent is alive, for `idle_timeout`. */
export type AgentEvent = { kind: "text" | "tool" | "status" | "activity"; text: string; session?: string; /** All that this call has used so far. */ usage?: Usage; /** Requests to the model that were stopped before it said what they used: a guess of their tokens, not in `usage`. */ cut?: { input: number; output: number; cached?: number } }
/** Throw ProviderError for failures. Honour `signal`: stop the work and reject. */
export interface AgentProvider {
  readonly name: string
  /** A stand-in of flow tests: the files of `attach` need not be there. */
  stub?: boolean
  run(request: AgentRequest, onEvent: (event: AgentEvent) => void, signal: AbortSignal): Promise<AgentResult>
  /** One line per problem; empty when the provider is usable. */
  check?(): Promise<string[]>
  close?(): Promise<void>
}
export class ProviderError extends Error {
  readonly code: string
  /** `provider` failures move on to the next fallback model. */
  readonly kind: "provider" | "agent"
  readonly retryable: boolean
  constructor(code: string, message: string, kind: "provider" | "agent" = "agent", retryable = true) {
    super(message)
    this.name = "ProviderError"
    this.code = code
    this.kind = kind
    this.retryable = retryable
  }
}
