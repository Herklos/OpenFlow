// What a screen's expressions may refer to (run, inputs, nodes), worked out from the flows' definitions.
import type { FlowDef, FlowNode, OutputSchema } from "../../../../src/flow/types.ts"
import type { Ref } from "../edit/model/available.ts"

export type Defs = Record<string, FlowDef | undefined>

const properties = (schema: OutputSchema | undefined): string[] => Object.keys(schema?.properties ?? {})

function outputs(node: FlowNode): string[] {
  if (node.type === "human") return ["choice", "note", "by", ...Object.keys(node.fields ?? {}).map((f) => `fields.${f}`)]
  if (node.type === "set") return Object.keys(node.values ?? {})
  if (node.type === "agent") return node.output ? properties(node.output) : ["text"]
  if (node.type === "script") return node.output ? properties(node.output) : node.output_as === "json" ? [] : ["stdout", "stderr", "exit_code"]
  return []
}

/** The flows' own definitions and those of the subflows they call, however deep. */
export function reached(flows: string[], defs: Defs): FlowDef[] {
  const seen = new Set(flows)
  const out: FlowDef[] = []
  for (const name of seen) {
    const def = defs[name]
    if (!def) continue
    out.push(def)
    for (const node of def.nodes) if (node.type === "flow" && node.flow) seen.add(node.flow)
  }
  return out
}

export const subflows = (flows: string[], defs: Defs): string[] =>
  [...new Set(flows.flatMap((name) => defs[name]?.nodes.flatMap((n) => (n.type === "flow" && n.flow ? [n.flow] : [])) ?? []))]

export const steps = (flows: string[], defs: Defs): string[] => [...new Set(reached(flows, defs).flatMap((def) => def.nodes.map((n) => n.id)))]

export function screenRefs(flows: string[], defs: Defs): Ref[] {
  const found = new Map<string, string>([["run.id", "The run"], ["run.flow", "Its flow"]])
  const all = reached(flows, defs)
  for (const def of all) for (const name of Object.keys(def.inputs ?? {})) found.set(`inputs.${name}`, `Input of ${def.name}`)
  for (const def of all) {
    for (const node of def.nodes) {
      const fields = outputs(node)
      if (!fields.length) found.set(`nodes.${node.id}.output`, `Output of ${node.id}`)
      for (const field of fields) found.set(`nodes.${node.id}.output.${field}`, `From ${node.id}`)
      found.set(`nodes.${node.id}.status`, `State of ${node.id}`)
    }
  }
  return [...found].map(([value, hint]) => ({ value, hint }))
}
