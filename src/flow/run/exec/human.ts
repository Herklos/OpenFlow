import { shownFiles } from "../../attach/shown.ts"
import { evaluate, renderTemplate } from "../../def/index.ts"
import { isTemplated } from "../../def/spec.ts"
import { formatProblem } from "../../def/value/look.ts"
import { limitProblem } from "../../records/limits/limits.ts"
import { checkTable } from "../../files/table/field.ts"
import { askedOption, type People } from "../../people/may.ts"
import type { HumanNode, HumanOption, HumanRequest, InputSpec, Json } from "../../types.ts"
import { textOf, type Scope } from "../scope.ts"
import { asked } from "../state/due.ts"

const DEFAULTS = [{ id: "approve", label: "Approve" }, { id: "reject", label: "Reject" }]

/** Fills in templated defaults. One that fails or does not fit its field is left out: the question still opens. */
function prefill(specs: Record<string, InputSpec>, scope: Scope): Record<string, InputSpec> {
  return Object.fromEntries(Object.entries(specs).map(([name, spec]) => {
    if (!isTemplated(spec.default)) return [name, spec]
    const { default: template, ...rest } = spec
    let value: Json = null
    try { value = renderTemplate(template!, scope) } catch { /* left out */ }
    const fits = value !== null && value !== "" && !("problem" in checkFields({ [name]: { ...rest, default: value } }, {}))
    // The person is shown the columns of the field, not whatever else the step's rows hold.
    const table = fits && rest.type === "table" ? checkTable(rest.columns!, value, true) : undefined
    return [name, fits ? { ...rest, default: table && "rows" in table ? table.rows : value } : rest]
  }))
}

/** `uncertain` as names of fields. An agent may name what the question does not ask for: that is left out. */
function doubted(node: HumanNode, scope: Scope): { uncertain?: string[] } {
  const named = (node.uncertain ?? []).flatMap((entry) => {
    try { return renderTemplate(entry, scope) as Json | Json[] } catch { return [] }
  })
  const uncertain = [...new Set(named)].filter((name): name is string => typeof name === "string" && Object.hasOwn(node.fields, name))
  return uncertain.length ? { uncertain } : {}
}

/** The fields as a check without a run sees them: a templated default counts as filled in. */
export function unrendered(specs: Record<string, InputSpec>): Record<string, InputSpec> {
  return Object.fromEntries(Object.entries(specs).map(([name, { default: value, ...rest }]) =>
    [name, isTemplated(value) ? { ...rest, required: false } : { ...rest, ...(value === undefined ? {} : { default: value }) }]))
}

/** Every option has a `when` that is false. */
export class NoOptions extends Error {}

export function offered(options: HumanOption[], scope: Scope): HumanOption[] {
  const open = options.flatMap(({ when, ...option }) => (when === undefined || evaluate(when, scope) ? [option] : []))
  if (!open.length) throw new NoOptions(`no option can be chosen: every \`when\` is false (${options.map((o) => o.id).join(", ")}). Give one option no \`when\``)
  return open
}

export function humanRequest(node: HumanNode, scope: Scope, since: string, where: { root: string; run: string }, people?: People): HumanRequest {
  const options = offered(node.options.length ? node.options : DEFAULTS, scope).map((option) => askedOption(people, option))
  const request: HumanRequest = { prompt: textOf(renderTemplate(node.prompt, scope, { text: true })), options, fields: prefill(node.fields, scope), since, kind: "human", ...doubted(node, scope), ...shownFiles({ ...where, cwd: where.root, scope }, node.show ?? []) }
  const { on_due, ...dates } = asked(node, scope, since)
  // A due date can not take an option that is not offered: the question then stays open and is shown as late.
  return { ...request, ...dates, ...(on_due && options.some((o) => o.id === on_due) ? { on_due } : {}) }
}

export function interruptedRequest(node: string, since: string, by?: "budget", cuts = 1): HumanRequest {
  return {
    prompt: `"${node}" was ${by ? "stopped by a cap after it had sent a write" : cuts > 1 ? `running each of the last ${cuts} times the host stopped` : "running when the host stopped"}. It may already have had effects. What now?`,
    options: [{ id: "rerun", label: "Run it again" }, { id: "skip", label: "Count it as done" }, { id: "fail", label: "Fail it" }],
    fields: {}, since, kind: "interrupted",
  }
}

const matches = (spec: InputSpec, value: Json) => spec.type === "json" || typeof value === spec.type

const unfilled = (value: Json | undefined) => value === undefined || value === "" || (Array.isArray(value) && !value.length)

/** The accepted fields, or why not. `option` is the one chosen: what it requires must be filled in. */
export function checkFields(specs: Record<string, InputSpec>, given: Record<string, Json>, option?: HumanOption): { fields: Record<string, Json> } | { problem: string } {
  const fields: Record<string, Json> = {}
  for (const name of Object.keys(given)) if (!Object.hasOwn(specs, name)) return { problem: `unknown field "${name}"` }
  for (const [name, spec] of Object.entries(specs)) {
    const value = Object.hasOwn(given, name) ? given[name]! : spec.default
    if (value === undefined || value === null) {
      if (spec.required) return { problem: `field "${name}" is required` }
      // A `for_each` over unanswered rows runs nothing, without a guard.
      if (spec.type === "table") fields[name] = []
      continue
    }
    if (spec.type === "table") {
      const checked = checkTable(spec.columns!, value, !Object.hasOwn(given, name))
      if ("problem" in checked) return { problem: `field "${name}": ${checked.problem}` }
      fields[name] = checked.rows
      continue
    }
    if (!matches(spec, value)) return { problem: `field "${name}" must be a ${spec.type}` }
    if (spec.enum && !spec.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) return { problem: `field "${name}" is not one of the allowed values` }
    const unfit = formatProblem(spec, value) ?? limitProblem(spec, value)
    if (unfit) return { problem: `field "${name}" ${unfit}` }
    fields[name] = value
  }
  const missing = option?.requires?.find((name) => Object.hasOwn(specs, name) && unfilled(fields[name]))
  if (missing !== undefined) return { problem: `"${option!.id}" needs the field "${missing}" filled in` }
  return { fields }
}
