// How the steps of a case stand in for models, scripts and services: what they are given is rendered as in a run.
import { renderTemplate } from "../def/index.ts"
import { standInSecrets } from "../connect/secrets.ts"
import { renderSecret } from "../connect/template.ts"
import { renderFile } from "../files/run.ts"
import { prepareChild } from "../run/exec/flow.ts"
import { renderValues } from "../run/exec/record.ts"
import { fail, messageOf, type Outcome } from "../run/exec/outcome.ts"
import { prepare } from "../run/exec/http.ts"
import { toolArguments } from "../run/exec/tool.ts"
import { textOf, type Scope } from "../run/scope.ts"
import { ProviderError, type AgentProvider, type AgentRequest, type FlowDef, type FlowNode, type FlowsConfig, type HttpNode, type ScriptNode, type ToolNode } from "../types.ts"
import { JUDGE_HEADING } from "../run/proposals/judge.ts"
import type { Case, Step } from "./file.ts"
import { defaultOutput, pick } from "./steps.ts"

/** `key` is the name a step is given under, `steps` those of the run the node belongs to. */
export type Look = (run: string, node: string) => { key: string; node: FlowNode; steps: Case["nodes"] } | undefined

function renderScript(config: FlowsConfig, node: ScriptNode, scope: Scope) {
  const render = (value: string) => textOf(renderTemplate(value, scope))
  if (node.run !== undefined) renderTemplate(node.run, scope, { shell: true })
  renderSecret(node.env, scope, standInSecrets(config))
  for (const value of [...node.args, node.stdin ?? "", node.cwd ?? ""]) render(value)
}

function renderCall(root: string, config: FlowsConfig, node: HttpNode | ToolNode, scope: Scope) {
  if (node.type === "tool") return void toolArguments(node, scope)
  prepare({ root, config, node, scope }, standInSecrets(config))
}

export function scripted(look: Look, live: boolean, flows: Map<string, FlowDef>, starts: () => void, root: string, config: () => FlowsConfig) {
  return (node: FlowNode, visit: number, scope: Scope): Outcome | undefined => {
    starts()
    const found = look((scope.run as { id: string }).id, node.id)
    const step = pick(found?.steps[found.key], visit)
    if (node.type === "agent" || node.type === "chat" || node.type === "human" || (node.type === "wait" && !node.for)) return
    try {
      if (node.type === "script") {
        if (node.worktree_of !== undefined && !(scope.nodes as Record<string, { worktree: unknown }>)[node.worktree_of]?.worktree) {
          return fail("no_worktree", `"${node.worktree_of}" has no worktree yet`, false)
        }
        if (step?.kind === "run") return
        renderScript(config(), node, scope)
      } else if (node.type === "http" || node.type === "tool") {
        // Nothing is sent and no secret is needed: only what would be sent is rendered.
        renderCall(root, config(), node, scope)
      } else if (node.type === "record") {
        // For real it reads and writes the records of the scratch copy, never those of the project.
        if (step ? step.kind === "run" : live) return
        renderValues(node, scope)
      } else if (node.type === "search") {
        // For real it searches the copy of the project that `{run: true}` makes.
        if (step?.kind === "run") return
        renderTemplate(node.query, scope)
      } else if (node.type === "file") {
        // For real it works in the copy of the project that `{run: true}` makes.
        if (step?.kind === "run") return
        // The format, and so the default answer, goes by the name as rendered.
        const { path, to } = renderFile(node, scope)
        return stubbed({ ...node, path, to }, step, flows)
      } else if (node.type === "flow") {
        // The inputs of a subflow are checked even when the child does not run.
        const prepared = prepareChild(root, config(), node, scope, !live, "any")
        if (!prepared.ok) return fail(prepared.error, prepared.message, false)
      }
    } catch (e) {
      return fail("script_setup", messageOf(e), false)
    }
    if (node.type === "set" && !step) return
    if (node.type === "flow" && step?.kind === "run") return
    return stubbed(node, step, flows)
  }
}

function stubbed(node: FlowNode, step: Step | undefined, flows: Map<string, FlowDef>): Outcome {
  if (step?.kind === "fail") {
    const exit = typeof step.code === "number" ? step.code : 1
    if (node.type !== "script") return fail(String(step.code ?? "fakefailure"), step.message)
    const code = typeof step.code === "string" ? step.code : "exit_code"
    const output = { stdout: "", stderr: step.message, exit_code: exit }
    return { ...fail(code, step.message ? `exit code ${exit}: ${step.message}` : `exit code ${exit}`), output, exit_code: exit }
  }
  let output = step?.kind === "output" ? step.output : defaultOutput(node, flows)
  if (node.type === "http") output = { ...(defaultOutput(node, flows) as object), ...(output as object) }
  const text = node.type === "script" && node.output_as !== "json"
  if (text) output = { stdout: "", stderr: "", exit_code: 0, ...(output as object) }
  const cost = step?.kind === "output" && step.cost_usd !== undefined ? { called: { cost_usd: step.cost_usd } } : {}
  return { status: "succeeded", output, ...(node.type === "script" ? { exit_code: 0 } : {}), ...cost }
}

export function testProvider(name: string, look: Look, flows: Map<string, FlowDef>): AgentProvider {
  return {
    name,
    stub: true,
    async run(request: AgentRequest) {
      const { key, node, steps } = look(request.run, request.node)!
      const step = pick(steps[key], request.visit)
      if (step?.kind === "fail") throw new ProviderError(String(step.code ?? "fakefailure"), step.message)
      // A conversation: a reply is words; only the request for the result carries the output contract.
      if (node.type === "chat" && !(node.output && request.prompt.includes("## Output"))) {
        return { text: `test reply of ${node.id}`, session: `s-${request.node}`, model: request.model }
      }
      // The judge of proposals takes the first it is shown.
      const first = node.type === "agent" && node.proposals && request.prompt.includes(JUDGE_HEADING) ? /### Proposal ([A-H])/.exec(request.prompt)?.[1] : undefined
      if (first) return { text: JSON.stringify({ pick: first, why: "picked by the test" }), session: `s-${request.node}`, model: request.model }
      const given = step?.kind === "output" || (step?.kind === "chat" && step.output !== undefined) ? step.output : undefined
      const output = given ?? defaultOutput(node, flows)
      const reply = node.type === "agent" && !node.output ? (output as { text: string }).text : JSON.stringify(output)
      return { text: reply, session: `s-${request.node}`, model: request.model, ...(step?.kind === "output" && step.cost_usd !== undefined ? { usage: { cost_usd: step.cost_usd } } : {}) }
    },
  }
}
