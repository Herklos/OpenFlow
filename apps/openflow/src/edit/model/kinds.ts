// The kinds of step, named by what they do and grouped so they are quick to scan.
import type { NodeType } from "../../../../../src/flow/types.ts"
import type { Raw } from "./doc.ts"

export const GROUPS = ["People and AI", "Work", "Data and flow"] as const
export type Group = (typeof GROUPS)[number]
export type Kind = { type: NodeType; group: Group; name: string; hint: string; id: string; content: () => Raw }

/** In the order of the groups, which is the order the arrow keys walk. */
export const KINDS: Kind[] = [
  { type: "agent", group: "People and AI", name: "Ask an agent", hint: "A model reads a prompt and does the work", id: "agent", content: () => ({ type: "agent", prompt: "Describe the task for the agent." }) },
  { type: "human", group: "People and AI", name: "Ask a person", hint: "The run waits for someone to answer", id: "ask", content: () => ({ type: "human", prompt: "Approve this?" }) },
  { type: "chat", group: "People and AI", name: "Talk with an agent", hint: "A person and a model talk until the person ends it", id: "talk", content: () => ({ type: "chat", prompt: "Find out what is needed. Ask one question at a time." }) },
  { type: "script", group: "Work", name: "Run a script", hint: "A shell command or a script file", id: "script", content: () => ({ type: "script", run: "echo ok" }) },
  { type: "http", group: "Work", name: "Call a service", hint: "Send a web request and read the reply", id: "call", content: () => ({ type: "http", method: "GET", url: "https://example.com/" }) },
  { type: "tool", group: "Work", name: "Use a tool", hint: "One tool of a connected server", id: "tool", content: () => ({ type: "tool" }) },
  { type: "record", group: "Data and flow", name: "Work with records", hint: "Create, change or find tickets, invoices and such", id: "record", content: () => ({ type: "record", action: "find" }) },
  { type: "file", group: "Data and flow", name: "Read or write files", hint: "Text, tables and data in the project", id: "file", content: () => ({ type: "file", action: "read", path: "README.md" }) },
  { type: "search", group: "Data and flow", name: "Search knowledge", hint: "Find passages in documents, records or past runs", id: "search", content: () => ({ type: "search", in: [], query: "" }) },
  { type: "set", group: "Data and flow", name: "Set values", hint: "Compute values for later steps", id: "values", content: () => ({ type: "set", values: { value: "" } }) },
  { type: "wait", group: "Data and flow", name: "Wait", hint: "Pause for a time, until a date, or until something happens", id: "wait", content: () => ({ type: "wait", duration: "5m" }) },
  { type: "flow", group: "Data and flow", name: "Run another flow", hint: "A whole flow as one step", id: "subflow", content: () => ({ type: "flow" }) },
]

export const kindOf = (type: unknown): Kind | undefined => KINDS.find((kind) => kind.type === type)

export function newFlow(name: string): string {
  const title = name.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase())
  return `version: 1\ntitle: ${JSON.stringify(title)}\nnodes: {}\nedges: []\n`
}
