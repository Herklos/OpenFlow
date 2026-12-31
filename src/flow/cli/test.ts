// `openflow test`: run the cases in .flows/tests/ with no model, and write nothing to the project.
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { SHARE, testInParallel } from "../testing/parallel.ts"
import { scaffold, testDir, testedFlows, testFlow, validFlows, type CaseResult, type FlowResult } from "../testing/index.ts"
import { clean, CliError, formatProblem, oneLine, parse, projectConfig, checkedRoot, USAGE, type Command, type Context } from "./common.ts"

const show = (value: unknown) => oneLine(typeof value === "string" ? value : JSON.stringify(value), 300)

function printCase(context: Context, test: CaseResult) {
  context.out(`  ${test.ok ? "ok  " : "FAIL"}  ${oneLine(test.name)}`)
  if (test.ok) return
  if (test.trouble) context.out(`        ${clean(test.trouble)}`)
  if (test.difference) {
    const { what, expected, actual } = test.difference
    context.out(`        ${what}: expected ${show(expected)}, got ${show(actual)}`)
  }
  if (test.error) context.out(`        the run failed${test.error.node ? ` at "${test.error.node}"` : ""}: ${oneLine(test.error.message)}`)
  context.out(`        path: ${test.path.replaceAll("\n", `\n${" ".repeat(14)}`) || "no node started"}`)
}

function print(context: Context, result: FlowResult) {
  context.out(result.flow)
  for (const p of result.problems) context.out(`  ${clean(formatProblem(result.file, p))}`)
  for (const test of result.cases) printCase(context, test)
  const cover = result.coverage
  if (!cover) return
  const missed = [cover.nodes.length ? `nodes ${cover.nodes.join(", ")}` : "", cover.edges.length ? `edges ${cover.edges.join(", ")}` : ""].filter(Boolean)
  context.out(`  coverage: ${missed.length ? `no case took ${missed.join("; ")}` : `all ${cover.total.nodes} nodes and ${cover.total.edges} edges`}`)
}

export const test: Command = async (context, argv) => {
  const args = parse(argv, { case: "string", json: "boolean", init: "boolean" }, 0, 1, USAGE.test)
  const root = checkedRoot(context)
  projectConfig(root)
  const flows = validFlows(root)
  const [name] = args.args
  const only = args.text("case")

  if (args.flag("init")) {
    if (name === undefined) throw new CliError(`usage: openflow ${USAGE.test}`)
    if (!flows.has(name)) throw new CliError(`no valid flow ${name}: see openflow validate`)
    const file = join(testDir(root), `${name}.yaml`)
    if (existsSync(file)) throw new CliError(`.flows/tests/${name}.yaml already exists`)
    const text = await scaffold(root, name, flows)
    mkdirSync(testDir(root), { recursive: true })
    writeFileSync(file, text)
    context.out(`created .flows/tests/${name}.yaml`)
    return 0
  }

  const tested = testedFlows(root)
  if (name !== undefined && !tested.includes(name)) throw new CliError(`no .flows/tests/${name}.yaml: openflow test --init ${name} writes one`)
  const share = process.env[SHARE]?.split(",")
  const chosen = share ?? (name === undefined ? tested : [name])
  const together = only === undefined ? await testInParallel(root, chosen) : undefined
  const results: FlowResult[] = []
  for (const flow of chosen) {
    const result = together?.find((r) => r.flow === flow) ?? (await testFlow(root, flow, flows, only))
    // With --case and no flow, files without that case say nothing.
    if (only !== undefined && !result.cases.length && !result.problems.length) continue
    results.push(result)
    if (!args.flag("json")) print(context, result)
  }
  if (only !== undefined && !results.length) throw new CliError(`no case named "${only}"`)

  const cases = results.flatMap((r) => r.cases)
  const failed = cases.filter((c) => !c.ok).length
  const broken = results.filter((r) => r.problems.length).length
  const ok = !failed && !broken
  if (args.flag("json")) context.out(JSON.stringify({ ok, flows: results }, null, 2))
  else if (!tested.length) context.out("no tests in .flows/tests/: openflow test --init <flow> writes one")
  else context.out(`${cases.length - failed} passed, ${failed} failed${broken ? `, ${broken} test file${broken > 1 ? "s" : ""} with mistakes` : ""}`)
  return ok ? 0 : 1
}
