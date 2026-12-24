// The six kinds of step, named by what they do.
import type { NodeType } from "../../../../../src/flow/types.ts"
import type { Raw } from "./doc.ts"

export type Kind = { type: NodeType; name: string; hint: string; id: string; content: () => Raw }

export const KINDS: Kind[] = [
  { type: "agent", name: "Ask an agent", hint: "A model reads a prompt and does the work", id: "agent", content: () => ({ type: "agent", prompt: "Describe the task for the agent." }) },
  { type: "script", name: "Run a script", hint: "A shell command or a script file", id: "script", content: () => ({ type: "script", run: "echo ok" }) },
  { type: "human", name: "Ask a person", hint: "The run waits for someone to answer", id: "ask", content: () => ({ type: "human", prompt: "Approve this?" }) },
  { type: "flow", name: "Run another flow", hint: "A whole flow as one step", id: "subflow", content: () => ({ type: "flow" }) },
  { type: "set", name: "Set values", hint: "Compute values for later steps", id: "values", content: () => ({ type: "set", values: { value: "" } }) },
  { type: "wait", name: "Wait", hint: "Pause for a set time", id: "wait", content: () => ({ type: "wait", duration: "5m" }) },
]

export const kindOf = (type: unknown): Kind | undefined => KINDS.find((kind) => kind.type === type)

export function newFlow(name: string): string {
  const title = name.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase())
  return `version: 1\ntitle: ${JSON.stringify(title)}\nnodes: {}\nedges: []\n`
}
