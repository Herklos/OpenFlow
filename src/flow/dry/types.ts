// `openflow run --dry`: what the engine asks before it does something that would leave the copy it works in.
import type { Outcome } from "../run/exec/outcome.ts"
import type { Scope } from "../run/scope.ts"
import type { FlowNode, HttpNode, Json, ToolNode } from "../types.ts"

export type DryRun = {
  /** The folder of the copy, the only one that scripts can write to. */
  space: string
  /** The outcome of a node that is not run: its answer was given, or it could reach outside the copy. */
  instead: (node: FlowNode, scope: Scope, index?: number) => Outcome | undefined
  withhold: (node: HttpNode | ToolNode, index?: number) => (call: { what: string; body?: Json }) => Outcome
  /** A write an agent wanted to make. */
  noteCall: (node: FlowNode, what: string, body: Json, index?: number) => void
}

export type Withheld = { node: string; index?: number; what: string; body?: Json; /** The later steps were given an answer made up from the flow. */ stand_in?: boolean }
export type NotRun = { node: string; index?: number; why: string; stand_in?: boolean }
export type Chosen = { node: string; index?: number; choice: string; prompt: string; given: boolean; others: string[] }
export type RecordChange = { kind: string; id: string; change: "create" | "update" | "delete"; title: string; fields: Record<string, { from?: Json; to?: Json }> }
export type FileChange = { path: string; change: "create" | "update" | "delete" }

export type DryReport = {
  flow: string
  status: string
  error?: { code: string; message: string; node?: string }
  outputs?: Json
  /** Calls that would have written outside. */
  sent: Withheld[]
  not_run: NotRun[]
  waits: { node: string; until: string }[]
  chosen: Chosen[]
  records: RecordChange[]
  files: FileChange[]
  branches: FileChange[]
  /** What models cost: they were asked for real. */
  cost_usd: number
  /** The question or the pause it stopped at. */
  left?: string
}
