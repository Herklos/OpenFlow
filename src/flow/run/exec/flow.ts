// Subflow nodes: the definition and inputs of the child run, and what its end means for the parent.
import { checkInputs, loadFlow, renderTemplate } from "../../def/index.ts"
import type { FlowDef, FlowsConfig, Json, RunState, SubflowNode } from "../../types.ts"
import { missingRecord } from "../../records/inputs.ts"
import type { Scope } from "../scope.ts"
import { fail, type Outcome } from "./outcome.ts"

export type Prepared = { ok: true; data: { flow: string; def: RunState["def"]; inputs: Record<string, Json> } } | { ok: false; error: string; message: string }

/** Replaces names from `config.models` in the def a run pins. The source and the loaded flow keep the names. */
export function namedModels(def: FlowDef, config: FlowsConfig): FlowDef {
  const models = config.models
  if (!models) return def
  const named = (name: string) => (Object.hasOwn(models, name) ? models[name]! : [name])
  const nodes = def.nodes.map((node) => {
    if (node.type !== "agent" && node.type !== "chat") return node
    const [model, ...rest] = node.model === undefined ? [] : named(node.model)
    const fallback_models = [...new Set([...rest, ...node.fallback_models.flatMap(named)])]
    return { ...node, ...(model === undefined ? {} : { model }), fallback_models }
  })
  return { ...def, nodes }
}

/** Loads a flow and checks its inputs. Shared by `start` and subflow nodes. `anyRecord`: a test case may name records it does not have. */
export function prepareFlow(root: string, config: FlowsConfig, name: string, raw: Record<string, Json>, anyRecord = false): Prepared {
  const loaded = loadFlow(root, config, name)
  if (!loaded) return { ok: false, error: "unknown_flow", message: `no flow named "${name}"` }
  const errors = loaded.problems.filter((p) => p.severity === "error")
  if (!loaded.def || errors.length) return { ok: false, error: "invalid_flow", message: errors.map((p) => `${p.path}: ${p.message}`).join("; ") || "the flow does not load" }
  const checked = checkInputs(loaded.def, raw)
  if (checked.problems.length) return { ok: false, error: "invalid_inputs", message: checked.problems.map((p) => `${p.path}: ${p.message}`).join("; ") }
  const missing = anyRecord ? undefined : missingRecord(root, loaded.def.inputs, checked.inputs)
  if (missing) return { ok: false, error: "unknown_record", message: `inputs.${missing.name}: ${missing.message}` }
  return { ok: true, data: { flow: name, def: namedModels(loaded.def, config), inputs: checked.inputs } }
}

export function prepareChild(root: string, config: FlowsConfig, node: SubflowNode, scope: Scope, anyRecord = false): Prepared {
  const raw = Object.fromEntries(Object.entries(node.inputs).map(([k, v]) => [k, renderTemplate(v, scope)]))
  return prepareFlow(root, config, node.flow, raw, anyRecord)
}

export function childOutcome(child: RunState): Outcome {
  if (child.status === "succeeded") return { status: "succeeded", output: child.outputs ?? null }
  if (child.status === "cancelled") return fail("subflow_cancelled", `run ${child.id} was cancelled`, false)
  return fail("subflow_failed", `run ${child.id} failed: ${child.error?.message ?? child.error?.code ?? "unknown"}`)
}
