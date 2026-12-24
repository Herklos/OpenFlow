import { renderTemplate } from "../../def/index.ts"
import { formatProblem } from "../../def/value/look.ts"
import type { HumanNode, HumanRequest, InputSpec, Json } from "../../types.ts"
import { textOf, type Scope } from "../scope.ts"
import { asked } from "../state/due.ts"

const DEFAULTS = [{ id: "approve", label: "Approve" }, { id: "reject", label: "Reject" }]

export function humanRequest(node: HumanNode, scope: Scope, since: string): HumanRequest {
  const request: HumanRequest = { prompt: textOf(renderTemplate(node.prompt, scope, { text: true })), options: node.options.length ? node.options : DEFAULTS, fields: node.fields, since, kind: "human" }
  return { ...request, ...asked(node, scope, since) }
}

export function interruptedRequest(node: string, since: string): HumanRequest {
  return {
    prompt: `"${node}" was running when the host stopped. It may already have had effects. What now?`,
    options: [{ id: "rerun", label: "Run it again" }, { id: "skip", label: "Count it as done" }, { id: "fail", label: "Fail it" }],
    fields: {}, since, kind: "interrupted",
  }
}

const matches = (spec: InputSpec, value: Json) => spec.type === "json" || typeof value === spec.type

/** The accepted fields, or why not. */
export function checkFields(specs: Record<string, InputSpec>, given: Record<string, Json>): { fields: Record<string, Json> } | { problem: string } {
  const fields: Record<string, Json> = {}
  for (const name of Object.keys(given)) if (!Object.hasOwn(specs, name)) return { problem: `unknown field "${name}"` }
  for (const [name, spec] of Object.entries(specs)) {
    const value = Object.hasOwn(given, name) ? given[name]! : spec.default
    if (value === undefined || value === null) {
      if (spec.required) return { problem: `field "${name}" is required` }
      continue
    }
    if (!matches(spec, value)) return { problem: `field "${name}" must be a ${spec.type}` }
    if (spec.enum && !spec.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) return { problem: `field "${name}" is not one of the allowed values` }
    const unfit = formatProblem(spec, value)
    if (unfit) return { problem: `field "${name}" ${unfit}` }
    fields[name] = value
  }
  return { fields }
}
