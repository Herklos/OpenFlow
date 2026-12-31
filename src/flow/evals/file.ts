// `.flows/evals/<name>.yaml`: its shape and how it is read.
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { at, duration, knownKeys, Problems, Reader, readYaml } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import { globProblem } from "../run/artifacts/glob.ts"
import { parseExpression, references } from "../def/index.ts"
import { testCase, type Case } from "../testing/file.ts"
import type { FlowDef, Json, Problem } from "../types.ts"
import type { EvalCheck } from "./types.ts"

/** `at`: the commit whose files the case starts from. `hide`: files left out of them. */
export type EvalCase = Case & { checks: EvalCheck[]; expected?: Json; hash: string; at?: string; hide?: string[] }

export type EvalFile = {
  name: string
  flow: string
  /** One agent node; without it every agent node of the flow asks its model. */
  node?: string
  models?: string[]
  prompts?: string[]
  repeat: number
  /** Copy the whole project for the agent to read, not only .flows/. */
  project: boolean
  cases: EvalCase[]
}

export const EVAL_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
export const evalDir = (root: string) => join(root, ".flows", "evals")
export const evalPath = (root: string, name: string) => join(evalDir(root), `${name}.yaml`)

export function listEvals(root: string): string[] {
  const dir = evalDir(root)
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => f.slice(0, -".yaml".length)).filter((n) => EVAL_NAME.test(n)).sort() : []
}

export const hashOf = (value: unknown): string => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value) ?? "").digest("hex").slice(0, 12)

/** A commit, tag or branch as git takes it, never read as an option. */
function refName(problems: Problems, path: string, raw: Json | undefined): string | undefined {
  if (typeof raw === "string" && /^[^-\s\0][^\s\0]*$/.test(raw)) return raw
  problems.error(path, "must be a commit or a tag, in quotes when it reads as a number")
}

function globList(problems: Problems, path: string, raw: Json | undefined): string[] | undefined {
  if (!Array.isArray(raw) || !raw.length || !raw.every((g) => typeof g === "string")) return void problems.error(path, 'must be a non-empty list of globs, such as ["test/**"]')
  for (const [i, glob] of (raw as string[]).entries()) {
    const why = globProblem(glob)
    if (why) problems.error(at(path, i), why)
  }
  return raw as string[]
}

function runCheck(problems: Problems, path: string, raw: Record<string, Json>): EvalCheck[] {
  knownKeys(problems, path, raw, ["run", "from", "files", "timeout", "timeout_ms"])
  if (typeof raw.run !== "string" || !raw.run.trim()) {
    problems.error(at(path, "run"), "must be a command")
    return []
  }
  if ((raw.from === undefined) !== (raw.files === undefined)) problems.error(path, "`from` and `files` go together: the files and the commit they are taken from")
  const from = raw.from === undefined ? undefined : refName(problems, at(path, "from"), raw.from)
  const files = raw.files === undefined ? undefined : globList(problems, at(path, "files"), raw.files)
  const timeout_ms = duration(new Reader(problems, path, raw), "timeout")
  return [{ run: raw.run, ...(from ? { from } : {}), ...(files ? { files } : {}), ...(timeout_ms === undefined ? {} : { timeout_ms }) }]
}

function checkList(problems: Problems, path: string, raw: Json | undefined): EvalCheck[] {
  if (!Array.isArray(raw) || !raw.length) {
    problems.error(path, 'needs a non-empty list, such as ["output.category == \'billing\'"]')
    return []
  }
  return raw.flatMap((check, i): EvalCheck[] => {
    const where = at(path, i)
    if (typeof check === "string") {
      try {
        parseExpression(check)
        const root = references(check).map((r) => r.split(".")[0]!).find((r) => !["output", "inputs", "nodes"].includes(r))
        if (root) problems.error(where, `"${root}" is not known in a check: use output, inputs or nodes`)
      } catch (e) {
        problems.error(where, `is not an expression: ${(e as Error).message}`)
      }
      return [check]
    }
    if (isObject(check) && typeof check.judge === "string" && typeof check.ask === "string") {
      knownKeys(problems, where, check, ["judge", "ask"])
      return [{ judge: check.judge, ask: check.ask }]
    }
    if (isObject(check) && check.run !== undefined) return runCheck(problems, where, check)
    problems.error(where, "must be an expression, {judge: <model name>, ask: <question>} or {run: <command>}")
    return []
  })
}

function evalCase(problems: Problems, path: string, flows: Map<string, FlowDef>, def: FlowDef, raw: Json, i: number): EvalCase | undefined {
  if (!isObject(raw)) return void problems.error(path, "must be a map")
  knownKeys(problems, path, raw, ["name", "inputs", "now", "records", "nodes", "checks", "expected", "at", "hide"])
  const { checks, expected, at: from, hide, ...rest } = raw
  const commit = from === undefined ? undefined : refName(problems, at(path, "at"), from)
  const hidden = hide === undefined ? undefined : globList(problems, at(path, "hide"), hide)
  // The rest of a case is a case of `openflow test` without `expect`.
  const parsed = testCase(problems, path, flows, def, { name: `case ${i + 1}`, ...rest } as Json)
  const list = checkList(problems, at(path, "checks"), checks)
  const start = { ...(commit ? { at: commit } : {}), ...(hidden ? { hide: hidden } : {}) }
  return parsed && { ...parsed, ...start, checks: list, ...(expected === undefined ? {} : { expected }), hash: hashOf({ ...rest, ...start, checks }) }
}

export function parseEval(source: string, name: string, flows: Map<string, FlowDef>): { file?: EvalFile; problems: Problem[] } {
  const problems = new Problems()
  const file = readEval(problems, source, name, flows)
  problems.place()
  return { file: problems.list.some((p) => p.severity === "error") ? undefined : file, problems: problems.list }
}

function readEval(problems: Problems, source: string, name: string, flows: Map<string, FlowDef>): EvalFile | undefined {
  const raw = readYaml(problems, source)
  if (!raw) return
  knownKeys(problems, "", raw, ["version", "flow", "node", "models", "prompts", "repeat", "project", "cases"])
  if (raw.version !== 1) problems.error("version", 'add "version: 1"')
  const reader = new Reader(problems, "", raw)
  const flow = reader.string("flow")
  const def = flow === undefined ? undefined : flows.get(flow)
  if (!def) return void problems.error("flow", flow ? `no valid flow named "${flow}" (openflow validate)` : "is required")
  const node = reader.string("node")
  const target = def.nodes.find((n) => n.id === node)
  if (node !== undefined && target?.type !== "agent") {
    problems.error("node", `must name an agent node of "${flow}": ${def.nodes.filter((n) => n.type === "agent").map((n) => n.id).join(", ") || "it has none"}`)
  }
  if (node === undefined && !def.nodes.some((n) => n.type === "agent")) problems.error("flow", `"${flow}" has no agent node, so there is nothing to evaluate`)
  const models = reader.strings("models")
  const prompts = reader.strings("prompts")
  if (prompts && node === undefined) problems.error("prompts", "needs `node`: a prompt belongs to one node")
  for (const [key, list] of [["models", models], ["prompts", prompts]] as const) {
    if (list && (!list.length || new Set(list).size !== list.length)) problems.error(key, "must be a non-empty list without repeats")
  }
  const cases: EvalCase[] = []
  if (!Array.isArray(raw.cases) || !raw.cases.length) problems.error("cases", "must be a non-empty list")
  else raw.cases.forEach((item, i) => {
    const parsed = evalCase(problems, `cases.${i}`, flows, def, item, i)
    if (parsed && cases.some((c) => c.name === parsed.name)) problems.error(`cases.${i}.name`, `duplicate case "${parsed.name}"`)
    if (parsed) cases.push(parsed)
  })
  return { name, flow: flow!, node, models, prompts, repeat: reader.int("repeat", 1) ?? 1, project: raw.project === true, cases }
}

export function readEvalFile(root: string, name: string, flows: Map<string, FlowDef>) {
  if (!EVAL_NAME.test(name) || !existsSync(evalPath(root, name))) return
  return parseEval(readFileSync(evalPath(root, name), "utf8"), name, flows)
}
