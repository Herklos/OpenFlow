// `openflow test --init <flow>`: a first test file, holding what the flow does with the default answers.
import { stringify } from "yaml"
import type { FlowDef, FlowNode, Json } from "../types.ts"
import type { Case } from "./file.ts"
import { runCase } from "./run.ts"
import { defaultChoice, defaultOutput } from "./steps.ts"

function sample(flows: Map<string, FlowDef>, node: FlowNode): string | undefined {
  const flow = (value: Json) => stringify(value, { collectionStyle: "flow", lineWidth: 0 }).trim()
  if ((node.type === "wait" && !node.for) || node.type === "set") return
  if (node.type === "chat") return `${node.id}: ${flow({ says: ["..."], choice: defaultChoice(node) })}  # ${node.options.map((o) => o.id).join(" | ")}`
  if (node.type === "human") return `${node.id}: ${flow({ choice: defaultChoice(node) })}  # ${node.options.map((o) => o.id).join(" | ")}`
  return `${node.id}: ${flow({ output: defaultOutput(node, flows) })}`
}

export async function scaffold(root: string, flow: string, flows: Map<string, FlowDef>): Promise<string> {
  const def = flows.get(flow)!
  const inputs: Record<string, Json> = {}
  for (const [name, spec] of Object.entries(def.inputs)) {
    if (!spec.required || spec.default !== undefined) continue
    inputs[name] = spec.enum?.[0] ?? { string: `some ${name}`, number: 1, boolean: true, json: {}, table: [] }[spec.type]
  }
  const test: Case = { name: "the default answers", inputs, nodes: {}, expect: { status: "succeeded" } }
  const done = await runCase(root, flow, test, flows)
  const status = done.run && !done.trouble ? done.run.status : "succeeded"
  const expect: Record<string, Json> = { status }
  if (done.path.length) expect.path = [...new Set(done.path.map((p) => p.node))]
  const body = stringify({ version: 1, cases: [{ name: test.name, ...(Object.keys(inputs).length ? { inputs } : {}), expect }] }, { lineWidth: 0 })
  const error = done.run?.error
  const warning = status === "succeeded" ? [] : [
    `# With the default answers the run ends ${status}${error?.node ? ` at "${error.node}"` : ""}: ${(error?.message ?? "").replace(/\s+/g, " ")}`,
    "# If it should succeed, give the nodes steps and change the `expect` below.",
  ]
  const steps = def.nodes.flatMap((node) => sample(flows, node) ?? [])
  return [
    `# Tests of the flow "${flow}": openflow test ${flow}`,
    "# A node without a step gives these answers. To change one, add it under the case's `nodes:`,",
    "# as a step or a list of steps (one per visit): {output: ...}, {fail: message}, {choice: id}.",
    ...steps.map((line) => `#   ${line}`),
    ...warning,
    body,
  ].join("\n")
}
