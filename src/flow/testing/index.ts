// `openflow test`: reads the test files of a project and runs their cases.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { loadConfig, loadFlows } from "../def/index.ts"
import type { FlowDef, NodeError, Problem, RunStatus } from "../types.ts"
import { compare, coverage, pathText, type Coverage, type Difference } from "./compare.ts"
import { parseTestFile, type Case } from "./file.ts"
import { runCase, type CaseRun } from "./run.ts"
import { scratches } from "./scratch.ts"

export { scaffold } from "./scaffold.ts"

export type CaseResult = {
  name: string
  ok: boolean
  status?: RunStatus
  path: string
  trouble?: string
  difference?: Difference
  /** The error of the run, shown when the case failed. */
  error?: NodeError & { node?: string }
}
export type FlowResult = { flow: string; file: string; problems: Problem[]; cases: CaseResult[]; coverage?: Coverage }

export const testDir = (root: string) => join(root, ".flows", "tests")

export function testedFlows(root: string): string[] {
  const dir = testDir(root)
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => f.slice(0, -".yaml".length)).sort() : []
}

export function validFlows(root: string): Map<string, FlowDef> {
  return new Map(loadFlows(root, loadConfig(root).config).flatMap((f) => (f.def ? [[f.name, f.def]] : [])))
}

export function judge(test: Case, result: CaseRun): CaseResult {
  const difference = result.trouble || !result.run ? undefined : compare(test, result)
  const ok = !result.trouble && !difference
  return { name: test.name, ok, status: result.run?.status, path: (result.runs?.length ?? 0) > 1 ? result.runs!.map((one) => `${one.flow}: ${pathText(one.path)}`).join("\n") : pathText(result.path), trouble: result.trouble, difference, error: ok ? undefined : result.run?.error }
}

/** Coverage is given only when every case of the file ran. */
export async function testFlow(root: string, flow: string, flows: Map<string, FlowDef>, only?: string): Promise<FlowResult> {
  const file = `.flows/tests/${flow}.yaml`
  const parsed = parseTestFile(readFileSync(join(testDir(root), `${flow}.yaml`), "utf8"), flow, flows)
  const result: FlowResult = { flow, file, problems: parsed.problems, cases: [] }
  if (!flows.has(flow)) {
    // Why the flow is not valid says more than the fact that it is not.
    const loaded = loadFlows(root, loadConfig(root).config).find((f) => f.name === flow)
    if (loaded) Object.assign(result, { file: loaded.file, problems: loaded.problems })
  }
  if (result.problems.length) return result
  const runs: CaseRun[] = []
  const pool = scratches(root, loadConfig(root).config.base_branch ?? "main")
  try {
    for (const test of parsed.cases) {
      if (only !== undefined && test.name !== only) continue
      const done = await runCase(root, flow, test, flows, pool)
      runs.push(done)
      result.cases.push(judge(test, done))
    }
  } finally {
    pool.close()
  }
  if (only === undefined) result.coverage = coverage(flows.get(flow)!, runs)
  return result
}
