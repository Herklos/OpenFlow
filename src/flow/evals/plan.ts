// What an evaluation is going to do, worked out before any model is asked: the combinations, the calls and the price.
import { cachedCatalog } from "../catalog/cache.ts"
import { makerOf } from "../catalog/families.ts"
import type { Catalog } from "../catalog/types.ts"
import { loadConfig } from "../def/index.ts"
import { readCaps } from "../limits/caps.ts"
import { kindOf } from "../limits/price.ts"
import { loadRole, roleNames, type Role } from "../roles/load.ts"
import { skillFile } from "../run/exec/agent.ts"
import { validFlows } from "../testing/index.ts"
import type { AgentNode, FlowDef, FlowsConfig } from "../types.ts"
import { resolveCommit } from "./commit/tree.ts"
import { takenFiles } from "./commit/command.ts"
import { hashOf, readEvalFile, type EvalCase, type EvalFile } from "./file.ts"
import { listResults } from "./results.ts"
import type { EvalJudge } from "./types.ts"
import { agentNodes, workspace, type Variant } from "./variant.ts"

export class EvalError extends Error {}

export type Combo = Variant & { modelLabel: string; promptLabel: string }
export type Planned = { adapter: string; model?: string; calls: number; cost?: number; unpriced: number }
export type Plan = {
  root: string
  config: FlowsConfig
  file: EvalFile
  def: FlowDef
  combos: Combo[]
  repeat: number
  /** `ref` is what is asked (none: the provider's own default); `body` the instructions of a role. */
  judges: Map<string, EvalJudge & { adapter: string; ref?: string; body?: string }>
  calls: Planned[]
  hashes: { flow: string; prompts: Record<string, string>; cases: Record<string, string> }
  total: { cases: number; calls: number; cost_usd: number; unpriced_calls: number }
  notes: string[]
}
export type PlanOptions = { models?: string[]; prompts?: string[]; repeat?: number; catalog?: Catalog }

/** Tokens nobody can know before the call: what opencode or a command adds to a prompt, and what is answered. */
const OVERHEAD = 4000
const ANSWER = 600
const VERDICT = 150

/** A name from config.yaml `models`, or `provider/model`. */
function modelRef(config: FlowsConfig, catalog: Catalog | undefined, name: string, adapter: string): string {
  const listed = config.models && Object.hasOwn(config.models, name) ? config.models[name]! : undefined
  if (listed) return listed.find((ref) => catalog?.models.some((m) => m.ref === ref)) ?? listed[0]!
  if (name.includes("/") || config.providers[adapter]?.type !== "opencode") return name
  throw new EvalError(`"${name}" is not a model name in config.yaml and not provider/model: add it under models:, or write provider/model (a judge may also be a role in .flows/roles/)`)
}

/** A judge is a model name first, then a role: its model and its instructions. */
function judgeRole(root: string, config: FlowsConfig, name: string): Role | undefined {
  if ((config.models && Object.hasOwn(config.models, name)) || !roleNames(root).includes(name)) return
  const role = loadRole(root, config, name)
  const problem = role.problems.find((p) => p.severity === "error")
  if (problem) throw new EvalError(`the role "${name}" that judges has a problem: ${problem.path ? `${problem.path}: ` : ""}${problem.message}`)
  return role
}

export function loadEval(root: string, name: string): { file: EvalFile; def: FlowDef } {
  const flows = validFlows(root)
  const read = readEvalFile(root, name, flows)
  if (!read) throw new EvalError(`no .flows/evals/${name}.yaml: openflow eval lists them, openflow eval add <run> <node> writes one`)
  if (!read.file) {
    throw new EvalError(read.problems.map((p) => `.flows/evals/${name}.yaml${p.line === undefined ? "" : `:${p.line}:${p.column}`}: ${p.path ? `${p.path}: ` : ""}${p.message}`).join("\n"))
  }
  return { file: read.file, def: flows.get(read.file.flow)! }
}

/** Every commit a case names, as its full name: an unknown one, or files that are not there, stop the plan. */
function pinned(root: string, file: EvalFile): EvalFile {
  const cases = file.cases.map((test) => {
    try {
      const checks = test.checks.map((check) => {
        if (typeof check === "string" || !("run" in check) || check.from === undefined) return check
        const made = { ...check, from: resolveCommit(root, check.from) }
        if (!takenFiles(root, made).length) throw new Error(`no file at ${check.from} matches ${check.files!.join(", ")}`)
        return made
      })
      return { ...test, checks, ...(test.at === undefined ? {} : { at: resolveCommit(root, test.at) }) }
    } catch (e) {
      throw new EvalError(`the case "${test.name}": ${(e as Error).message}`)
    }
  })
  return { ...file, cases }
}

/** A tag or a branch that moved makes another case. */
function caseHash(written: EvalCase, made: EvalCase): string {
  const commits = (c: EvalCase) => [c.at, ...c.checks.map((k) => (typeof k !== "string" && "from" in k ? k.from : undefined))]
  return commits(made).every((ref) => ref === undefined) ? written.hash : hashOf([written.hash, commits(made)])
}

function promptTokens(root: string, node: AgentNode, test: EvalCase): number {
  const text = [node.prompt, node.system ?? "", JSON.stringify(test.inputs), JSON.stringify(node.output ?? ""), ...node.skills.map((s) => skillFile(root, s) ?? "")]
  return Math.ceil(text.join("").length / 4)
}

export function planEval(root: string, name: string, options: PlanOptions = {}): Plan {
  const { file: written, def } = loadEval(root, name)
  const file = pinned(root, written)
  const config = loadConfig(root).config
  const catalog = options.catalog ?? cachedCatalog(root)
  const nodes = agentNodes(def, file.node)
  const adapter = nodes[0]!.provider
  const notes: string[] = []
  const ownModel = (n: AgentNode) => n.model ?? config.providers[n.provider]?.model

  for (const n of nodes) if (n.proposals) notes.push(`proposals of ${n.id} are left out: an evaluation judges one attempt per case`)
  const stubbed = file.node === undefined ? [] : file.cases.filter((c) => c.nodes[file.node!])
  if (stubbed.length) throw new EvalError(`the case "${stubbed[0]!.name}" gives an answer for "${file.node}" under nodes: that is the node being evaluated, remove it`)
  const prompts = options.prompts ?? file.prompts
  if (prompts && file.node === undefined) throw new EvalError("--prompts needs an evaluation with `node`: a prompt belongs to one node")

  // With one node and no list, its own model is the one evaluated; a whole flow keeps each node's.
  const listed = options.models ?? file.models ?? (file.node !== undefined && ownModel(nodes[0]!) !== undefined ? [ownModel(nodes[0]!)!] : undefined)
  const models = listed?.map((m) => modelRef(config, catalog, m, adapter))
  listed?.forEach((m, i) => { if (m !== models![i]) notes.push(`${m} is ${models![i]}`) })
  const combos: Combo[] = (models ?? [undefined]).flatMap((model) => (prompts ?? [undefined]).map((prompt) => ({
    model, prompt,
    modelLabel: model ?? (file.node === undefined ? "as the flow says" : "the default model"),
    promptLabel: prompt ?? "current",
  })))

  const judges: Plan["judges"] = new Map()
  const judgeAdapter = config.default_provider ?? adapter
  for (const check of file.cases.flatMap((c) => c.checks)) {
    if (typeof check === "string" || !("judge" in check) || judges.has(check.judge)) continue
    const role = judgeRole(root, config, check.judge)
    const named = role ? (role.settings.model as string | undefined) ?? config.providers[judgeAdapter]?.model : check.judge
    const ref = named === undefined ? undefined : modelRef(config, catalog, named, judgeAdapter)
    const family = ref === undefined ? undefined : makerOf(ref, config)
    judges.set(check.judge, { name: check.judge, model: ref ?? "the default model", ref, body: role?.body, family, adapter: judgeAdapter })
  }

  const judged = [...new Set(combos.flatMap((c) => (c.model ? [c.model] : nodes.flatMap((n) => ownModel(n) ?? []))))]
  for (const judge of judges.values()) {
    for (const ref of judged) {
      const model = modelRef(config, catalog, ref, adapter)
      const family = makerOf(model, config)
      if (family && family === judge.family) notes.push(`the judge ${judge.model} and ${model} are both ${family}: a model tends to favour its own kind`)
      else if (!family || !judge.family) notes.push(`cannot tell whether the judge ${judge.model} and ${model} are of the same family`)
    }
  }

  const repeat = options.repeat ?? file.repeat
  const space = workspace(root, config, file, def)
  const hashes: Plan["hashes"] = { flow: "", prompts: {}, cases: Object.fromEntries(file.cases.map((c, i) => [c.name, caseHash(written.cases[i]!, c)])) }
  const prompted = new Map<string, AgentNode[]>()
  try {
    for (const combo of combos) {
      if (prompted.has(combo.promptLabel)) continue
      try {
        const made = space.hashes(combo)
        hashes.prompts[combo.promptLabel] = made.prompt
        hashes.flow = made.flow
        const opened = space.open(combo, false, false)
        prompted.set(combo.promptLabel, agentNodes(opened.def, file.node))
        opened.remove()
      } catch (e) {
        throw new EvalError(combo.prompt ? `with the prompt ${combo.prompt}: ${(e as Error).message}` : (e as Error).message)
      }
    }
  } finally {
    space.close()
  }

  const calls = new Map<string, Planned>()
  const past = listResults(root, name).at(-1)
  const add = (adapter: string, model: string | undefined, input: number, output: number, known?: number) => {
    const key = `${adapter} ${model}`
    const entry = calls.get(key) ?? { adapter, model, calls: 0, unpriced: 0 }
    calls.set(key, entry)
    entry.calls++
    const kind = kindOf(config, adapter, model, catalog)
    const price = catalog?.models.find((m) => m.ref === (model ?? catalog.default))?.price
    const tokens = input + (config.providers[adapter]?.type === "mock" ? 0 : OVERHEAD)
    const provider = config.providers[adapter]
    const fixed = provider?.type === "mock" ? provider.cost_usd : undefined
    const cost = kind === "free" ? 0 : fixed ?? known ?? (price && kind === "priced" ? (tokens * price.input + output * price.output) / 1e6 : undefined)
    if (cost === undefined) entry.unpriced++
    else entry.cost = (entry.cost ?? 0) + cost
  }
  for (const combo of combos) {
    // What the same model and prompt cost a call last time says more than any guess.
    const before = past?.attempts.filter((a) => a.model === combo.modelLabel && a.prompt === combo.promptLabel && a.calls && !a.unpriced_calls && a.cost_usd > 0) ?? []
    const known = before.length ? before.reduce((s, a) => s + a.cost_usd, 0) / before.reduce((s, a) => s + a.calls, 0) : undefined
    for (const test of file.cases) {
      for (let n = 0; n < repeat; n++) {
        for (const node of prompted.get(combo.promptLabel)!) {
          if (file.node === undefined && test.nodes[node.id]) continue
          add(node.provider, combo.model ?? (ownModel(node) && modelRef(config, catalog, ownModel(node)!, node.provider)), promptTokens(root, node, test), ANSWER, known)
        }
        for (const check of test.checks) {
          if (typeof check === "string" || !("judge" in check)) continue
          const judge = judges.get(check.judge)!
          add(judge.adapter, judge.ref, Math.ceil(((judge.body?.length ?? 0) + check.ask.length + JSON.stringify(test.inputs).length) / 4) + ANSWER, VERDICT)
        }
      }
    }
  }
  const list = [...calls.values()]
  const total = {
    cases: file.cases.length,
    calls: list.reduce((s, c) => s + c.calls, 0),
    cost_usd: list.reduce((s, c) => s + (c.cost ?? 0), 0),
    unpriced_calls: list.reduce((s, c) => s + c.unpriced, 0),
  }
  if (nodes.some((n) => n.connections?.some((g) => g.write !== "refuse"))) notes.push("tools that write are refused during an evaluation")
  if (file.node === undefined) notes.push("a whole flow can ask more often than planned (loops, retries)")
  const caps = readCaps(root)
  if (total.unpriced_calls && caps.unpriced === "ask" && [caps.day, ...Object.values(caps.providers), caps.flows[file.flow], ...caps.domains.map((d) => d.cap)].some((c) => c !== undefined)) {
    notes.push("there is a daily cap and some calls have no price: starting by hand allows them today; with --yes they stop (or set limits.unpriced: allow)")
  }
  return { root, config, file, def, combos, repeat, judges, calls: list, hashes, total, notes: [...new Set(notes)] }
}
