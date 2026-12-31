// Subflow nodes: the definition and inputs of the child run, and what its end means for the parent.
import { checkInputs, loadFlow, renderTemplate } from "../../def/index.ts"
import type { FlowDef, FlowsConfig, Json, RunState, SubflowNode } from "../../types.ts"
import { missingRecord } from "../../records/inputs.ts"
import { peopleFields } from "../../people/may.ts"
import { textOf, type Scope } from "../scope.ts"
import { usedBy } from "../state/cost.ts"
import { loadKinds, repeatsOf } from "../../records/kinds.ts"
import { zoneOf } from "../../time/zone.ts"
import { fail, type Outcome } from "./outcome.ts"

export type Prepared = { ok: true; data: { flow: string; def: RunState["def"]; inputs: Record<string, Json>; queue?: RunState["queue"] } } | { ok: false; error: string; message: string; field?: string; /** The inputs of the flow, where one names nobody. */ persons?: FlowDef["inputs"] }

/** Replaces names from `config.models` in the def a run pins. The source and the loaded flow keep the names. */
export function namedModels(def: FlowDef, config: FlowsConfig): FlowDef {
  const models = config.models
  if (!models && !def.nodes.some((node) => node.type === "agent" && node.proposals)) return def
  const named = (name: string) => (models && Object.hasOwn(models, name) ? models[name]! : [name])
  const nodes = def.nodes.map((node) => {
    if (node.type !== "agent" && node.type !== "chat") return node
    const pinned = <T extends { model?: string; fallback_models: string[] }>(one: T): T => {
      const [model, ...rest] = one.model === undefined ? [] : named(one.model)
      const fallback_models = [...new Set([...rest, ...one.fallback_models.flatMap(named)])]
      return { ...one, ...(model === undefined ? {} : { model }), fallback_models }
    }
    if (node.type === "chat" || !node.proposals) return pinned(node)
    const { models: names, judge } = node.proposals
    const choices = names?.map((name) => pinned({ model: name, fallback_models: node.fallback_models })) as { model: string; fallback_models: string[] }[] | undefined
    return { ...pinned(node), proposals: { ...node.proposals, ...(choices ? { choices } : {}), ...(judge ? { judge: pinned(judge) } : {}) } }
  })
  return { ...def, nodes }
}

/** The definition as a run keeps it: with the models, the calendar, the zone and the repeats of the project as they are now. */
export function pinned(root: string, config: FlowsConfig, def: FlowDef, calledFrom?: string): RunState["def"] {
  // A called flow with no domain of its own keeps the zone of the run that calls it.
  const timezone = def.timezone ?? calledFrom ?? config.timezone
  const repeats = repeatsOf(loadKinds(root))
  return { ...namedModels(def, config), ...(config.calendar ? { calendar: config.calendar } : {}), ...(timezone ? { timezone } : {}), ...(Object.keys(repeats).length ? { repeats } : {}) }
}

/**
 * What a `person` input takes: `named`, somebody of `people`; `kept`, a trigger's value, which becomes an id where it names one (a refusal
 * would lose the run that holds what the trigger saw); `any`, any text, in a test case or a dry run.
 */
export type Persons = "named" | "kept" | "any"

/** Loads a flow and checks its inputs. Shared by `start` and subflow nodes. `anyRecord`: a test case may name records it does not have. */
export function prepareFlow(root: string, config: FlowsConfig, name: string, raw: Record<string, Json>, anyRecord = false, calledFrom?: string, persons: Persons = "named"): Prepared {
  const loaded = loadFlow(root, config, name)
  if (!loaded) return { ok: false, error: "unknown_flow", message: `no flow named "${name}"` }
  const errors = loaded.problems.filter((p) => p.severity === "error")
  if (!loaded.def || errors.length) return { ok: false, error: "invalid_flow", message: errors.map((p) => `${p.path}: ${p.message}`).join("; ") || "the flow does not load" }
  const checked = checkInputs(loaded.def, raw)
  if (checked.problems.length) return { ok: false, error: "invalid_inputs", message: checked.problems.map((p) => `${p.path}: ${p.message}`).join("; ") }
  const people = peopleFields(persons === "any" ? undefined : config.people, loaded.def.inputs, checked.inputs)
  if (people.problem && persons === "named") return { ok: false, error: "invalid_inputs", message: `inputs.${people.problem.name}: ${people.problem.message}`, field: people.problem.name, persons: loaded.def.inputs }
  // Null is a value that names nobody: it stays as it was given.
  const inputs = Object.fromEntries(Object.entries(checked.inputs).map(([key, value]) => [key, people.fields[key] ?? value]))
  const missing = anyRecord ? undefined : missingRecord(root, loaded.def.inputs, inputs)
  if (missing) return { ok: false, error: "unknown_record", message: `inputs.${missing.name}: ${missing.message}` }
  const one = loaded.def.one_at_a_time
  let queue: RunState["queue"]
  if (one) {
    try {
      const key = textOf(renderTemplate(one.key, { inputs })).trim()
      // Without a value there is nothing two runs could share.
      if (key) queue = { key, else: one.else }
    } catch (e) {
      return { ok: false, error: "invalid_inputs", message: `one_at_a_time: ${(e as Error).message}` }
    }
  }
  return { ok: true, data: { flow: name, def: pinned(root, config, loaded.def, calledFrom), inputs, ...(queue ? { queue } : {}) } }
}

export function prepareChild(root: string, config: FlowsConfig, node: SubflowNode, scope: Scope, anyRecord = false, persons?: Persons): Prepared {
  const raw = Object.fromEntries(Object.entries(node.inputs).map(([k, v]) => [k, renderTemplate(v, scope)]))
  return prepareFlow(root, config, node.flow, raw, anyRecord, zoneOf(scope), persons)
}

export function childOutcome(child: RunState): Outcome {
  const called = usedBy(child)
  return { ...endOf(child), ...(called ? { called } : {}) }
}

function endOf(child: RunState): Outcome {
  if (child.status === "succeeded") return { status: "succeeded", output: child.outputs ?? null }
  if (child.status === "cancelled") return fail("subflow_cancelled", `run ${child.id} was cancelled`, false)
  return fail("subflow_failed", `run ${child.id} failed: ${child.error?.message ?? child.error?.code ?? "unknown"}`)
}
