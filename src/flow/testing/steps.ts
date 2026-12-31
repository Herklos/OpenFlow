// What a node answers in a test: reading a step, picking it for a visit, and the answer when there is none.
import { at, knownKeys, type Problems, Reader } from "../def/check.ts"
import { amount } from "../def/config.ts"
import { isObject } from "../def/expr-eval.ts"
import { validateOutput } from "../def/index.ts"
import { fileDefault } from "../files/parse.ts"
import { minimal } from "../providers/mock.ts"
import { isTemplated } from "../def/spec.ts"
import { checkFields, unrendered } from "../run/exec/human.ts"
import type { ChatNode, FlowDef, FlowNode, HumanNode, Json } from "../types.ts"
import { kindOf, SEEN } from "../waits/parse.ts"
import type { Step } from "./file.ts"

const KINDS = ["output", "fail", "choice", "run", "due"] as const
const CHAT_STEP = ["says", "choice", "note", "output", "times"]
const ALLOWED: Record<FlowNode["type"], readonly string[]> = {
  agent: ["output", "fail"],
  script: ["output", "fail", "run"],
  flow: ["output", "fail", "run"],
  set: ["output", "fail"],
  human: ["choice", "due"],
  wait: [],
  http: ["output", "fail"],
  tool: ["output", "fail"],
  record: ["output", "fail", "run"],
  file: ["output", "fail", "run"],
  search: ["output", "fail", "run"],
  chat: [],
}
const SCRIPT_TEXT = ["stdout", "stderr", "exit_code"]

/** The names a subflow's output can have: its `outputs`, else its end nodes. */
function childOutputs(child: FlowDef): string[] {
  if (child.outputs) return Object.keys(child.outputs)
  return child.nodes.filter((n) => !child.edges.some((e) => e.from === n.id && !e.loop)).map((n) => n.id)
}

const textScript = (node: FlowNode) => node.type === "script" && node.output_as !== "json"

function checkOutput(problems: Problems, path: string, node: FlowNode, flows: Map<string, FlowDef>, value: Json) {
  if (node.type === "agent" && !node.output) {
    if (!isObject(value) || typeof value.text !== "string") problems.error(path, `"${node.id}" has no output schema, so its output is {text: ...}`)
  } else if (textScript(node)) {
    if (!isObject(value)) problems.error(path, "a script with text output gives {stdout, stderr, exit_code}")
    else knownKeys(problems, path, value, SCRIPT_TEXT)
  } else if ((node.type === "agent" || node.type === "script") && node.output) {
    for (const problem of validateOutput(node.output, value, { formats: node.type === "agent" })) problems.error(path, `does not fit the output schema of "${node.id}": ${problem}`)
  } else if (node.type === "tool" || (node.type === "file" && node.output && node.action === "read" && node.glob === undefined)) {
    for (const problem of node.output ? validateOutput(node.output, value) : []) problems.error(path, `does not fit the output schema of "${node.id}": ${problem}`)
  } else if (node.type === "http") {
    if (!isObject(value)) return void problems.error(path, "an http node gives {status, headers, body}: write the parts the flow reads, such as {body: ...}")
    knownKeys(problems, path, value, ["status", "headers", "body"])
    if (node.output && value.body !== undefined) for (const problem of validateOutput(node.output, value.body)) problems.error(at(path, "body"), `does not fit the output schema of "${node.id}": ${problem}`)
  } else if (node.type === "flow") {
    const child = flows.get(node.flow)
    if (!isObject(value)) problems.error(path, "a subflow's output is a map of its outputs")
    else if (child) knownKeys(problems, path, value, childOutputs(child))
  } else if (node.type === "wait" && node.for) {
    if (!isObject(value) || typeof value.arrived !== "boolean") problems.error(path, `a wait for something gives {arrived: true or false, ${SEEN[kindOf(node.for)]}: ...}`)
    else knownKeys(problems, path, value, ["arrived", SEEN[kindOf(node.for)]])
  } else if (node.type === "set" && !isObject(value)) problems.error(path, "a set node's output is a map")
}

function checkChoice(problems: Problems, path: string, node: HumanNode, choice: string, fields: Record<string, Json>) {
  if (!node.options.some((o) => o.id === choice)) {
    problems.error(at(path, "choice"), `"${node.id}" has no option "${choice}": choose one of ${node.options.map((o) => o.id).join(", ")}`)
  }
  const option = node.options.find((o) => o.id === choice)
  // A templated default may fill in what the option requires: only the run can tell.
  const requires = option?.requires?.filter((name) => !isTemplated(node.fields[name]?.default))
  const checked = checkFields(unrendered(node.fields), fields, option && { ...option, requires })
  if ("problem" in checked) problems.error(at(path, "fields"), checked.problem)
}

export function checkStep(problems: Problems, path: string, node: FlowNode, flows: Map<string, FlowDef>, raw: Json): Step | undefined {
  if (!isObject(raw)) return void problems.error(path, "must be a map such as {output: ...}")
  if (node.type === "chat") return chatStep(problems, path, node, raw)
  knownKeys(problems, path, raw, [...KINDS, "times", "code", "note", "fields", "cost_usd"])
  const reader = new Reader(problems, path, raw)
  const allowed = node.type === "wait" && node.for ? ["output", "fail"] : ALLOWED[node.type]
  const given = KINDS.filter((key) => Object.hasOwn(raw, key))
  if (given.length !== 1) return void problems.error(path, `needs exactly one of ${KINDS.join(", ")}`)
  const kind = given[0]!
  if (!allowed.includes(kind)) {
    const can = allowed.join(", ") || "nothing: waits take no time in a test"
    return void problems.error(at(path, kind), `a ${node.type} node cannot take "${kind}" (it takes ${can})`)
  }
  for (const [key, of] of [["code", "fail"], ["note", "choice"], ["fields", "choice"], ["cost_usd", "output"]] as const) {
    if (Object.hasOwn(raw, key) && kind !== of) problems.error(at(path, key), `goes with "${of}"`)
  }
  const times = reader.int("times", 1)
  if (kind === "output") {
    checkOutput(problems, at(path, "output"), node, flows, raw.output ?? null)
    const cost = amount(reader, "cost_usd")
    if (cost !== undefined && node.type !== "agent" && node.type !== "flow") problems.error(at(path, "cost_usd"), "goes with an agent or a called flow: nothing else asks a model")
    return { kind, output: raw.output ?? null, times, ...(cost === undefined ? {} : { cost_usd: cost }) }
  }
  if (kind === "run") {
    if (raw.run !== true) problems.error(at(path, "run"), "must be true")
    return { kind, times }
  }
  if (kind === "due") {
    if (raw.due !== true) problems.error(at(path, "due"), "must be true")
    if (node.type === "human" && !node.on_due) problems.error(at(path, "due"), `"${node.id}" has no on_due: nothing happens by itself when its date passes`)
    return { kind, times }
  }
  if (kind === "fail") {
    const code = raw.code
    if (code !== undefined && typeof code !== "string" && typeof code !== "number") problems.error(at(path, "code"), "must be an exit code or an error code")
    return { kind, message: reader.string("fail") ?? "failed by the test", code: code as string | number | undefined, times }
  }
  const choice = reader.string("choice")
  const fields = reader.object("fields") ?? {}
  if (choice === undefined) return
  checkChoice(problems, path, node as HumanNode, choice, fields)
  return { kind, choice, note: reader.string("note"), fields, times }
}

/** One conversation: what the person says, turn by turn, how they end it, and what the agent then writes. */
function chatStep(problems: Problems, path: string, node: ChatNode, raw: Record<string, Json>): Step {
  knownKeys(problems, path, raw, CHAT_STEP)
  const reader = new Reader(problems, path, raw)
  const choice = reader.string("choice")
  if (choice !== undefined && !node.options.some((o) => o.id === choice)) {
    problems.error(at(path, "choice"), `"${node.id}" has no option "${choice}": choose one of ${node.options.map((o) => o.id).join(", ")}`)
  }
  const says = reader.strings("says") ?? []
  if (says.length > node.max_turns) problems.error(at(path, "says"), `"${node.id}" answers at most ${node.max_turns} times`)
  const output = raw.output
  if (output !== undefined) {
    if (!node.output) problems.error(at(path, "output"), `"${node.id}" declares no output: the agent writes none`)
    else for (const problem of validateOutput(node.output, output, { formats: true })) problems.error(at(path, "output"), `does not fit the output schema of "${node.id}": ${problem}`)
  }
  return { kind: "chat", says, choice, note: reader.string("note"), ...(output === undefined ? {} : { output }), times: reader.int("times", 1) }
}

/** Steps are used visit by visit. A step with `times` covers that many visits; the last one without it repeats. */
export function pick(steps: Step[] | undefined, visit: number): Step | undefined {
  let left = visit
  for (const [i, step] of (steps ?? []).entries()) {
    const count = step.times ?? (i === steps!.length - 1 ? Infinity : 1)
    if (left <= count) return step
    left -= count
  }
}

export function defaultChoice(node: Pick<HumanNode, "options">): string {
  return (node.options.find((o) => o.recommended) ?? node.options[0])?.id ?? "approve"
}

export function defaultOutput(node: FlowNode, flows: Map<string, FlowDef>): Json {
  if (node.type === "flow") {
    const child = flows.get(node.flow)
    return Object.fromEntries((child ? childOutputs(child) : []).map((key) => [key, null]))
  }
  if (node.type === "record") {
    if (node.action === "find") return []
    if (node.action === "delete") return { id: "TEST-1", deleted: true }
    return { id: "TEST-1", kind: node.kind, title: "", status: "", fields: {}, body: "", created_at: "", updated_at: "", updated_by: "" }
  }
  if (node.type === "wait" && node.for) {
    const some: Json = "record" in node.for ? { id: "TEST-1", kind: node.for.record.kind, title: "", status: "", fields: {}, body: "", created_at: "", updated_at: "", updated_by: "" }
      : "files" in node.for ? { path: "", name: "", data: null } : {}
    return { arrived: true, [SEEN[kindOf(node.for)]]: some }
  }
  if (node.type === "file") return fileDefault(node)
  if (node.type === "search") return []
  if (node.type === "http") return { status: 200, headers: {}, body: node.output ? minimal(node.output) : node.pages ? [] : node.output_as === "text" ? "" : null, ...(node.pages ? { pages: 1 } : {}) }
  if (node.type === "chat") return node.output ? minimal(node.output) : {}
  if (node.type === "tool") return node.output ? minimal(node.output) : {}
  if (textScript(node)) return { stdout: "", stderr: "", exit_code: 0 }
  if ((node.type === "agent" || node.type === "script") && node.output) return minimal(node.output)
  if (node.type === "agent") return { text: `test reply of ${node.id}` }
  return {}
}
