// `eval from-commit`: a case drafted from a merged commit, for the build step of build-task. No model is asked.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { matchesGlob } from "node:path"
import { Document, isMap, isScalar, parseDocument } from "yaml"
import { literal } from "../../run/artifacts/glob.ts"
import { validFlows } from "../../testing/index.ts"
import { EVAL_NAME, evalDir, evalPath, parseEval } from "../file.ts"
import { EvalError } from "../plan.ts"
import { git, resolveCommit } from "./tree.ts"

const FLOW = "build-task"
const NODE = "build"
const TESTS = ["test/**", "tests/**", "**/test/**", "**/tests/**", "**/__tests__/**", "**/*.test.*", "**/*.spec.*", "**/*_test.*", "**/test_*"]

export type FromCommit = { name: string; file: string; case: string; created: boolean; at: string; from: string; tests: string[]; run: string }

export function fromCommit(root: string, ref: string, { into, check }: { into?: string; check?: string } = {}): FromCommit {
  let commit: string
  try { commit = resolveCommit(root, ref) } catch (e) { throw new EvalError((e as Error).message) }
  const parent = git(root, ["rev-list", "--parents", "-n", "1", commit]).toString().trim().split(" ")[1]
  if (!parent) throw new EvalError(`${ref} has no parent, so there is nothing to start from`)
  const changed = git(root, ["diff", "--name-only", "-z", "--no-renames", "--diff-filter=AM", "--relative", parent, commit, "--"]).toString().split("\0").filter(Boolean)
  const tests = changed.filter((path) => !path.startsWith(".flows/") && TESTS.some((glob) => matchesGlob(path, glob)))
  if (!tests.length) throw new EvalError(`${ref} adds or changes no test file (${TESTS.join(", ")}), so nothing could prove the work`)
  const flows = validFlows(root)
  const def = flows.get(FLOW)
  if (!def?.nodes.some((n) => n.id === NODE && n.type === "agent")) throw new EvalError(`this needs the flow "${FLOW}" with an agent node "${NODE}": openflow init writes it`)

  const name = into ?? `${FLOW}-${NODE}`
  if (!EVAL_NAME.test(name)) throw new EvalError(`"${name}" is not a name for an evaluation: letters, digits, - and _`)
  const created = !existsSync(evalPath(root, name))
  const document = created ? new Document({ version: 1, flow: FLOW, node: NODE, cases: [] }) : parseDocument(readFileSync(evalPath(root, name), "utf8"))
  const held = created ? undefined : (document.toJS() as { flow?: string; node?: string; cases?: { name?: string }[] } | null)
  if (held && (held.flow !== FLOW || (held.node !== undefined && held.node !== NODE))) {
    throw new EvalError(`.flows/evals/${name}.yaml is about ${held.flow}${held.node ? ` / ${held.node}` : ""}, not ${FLOW} / ${NODE}: name another with --eval`)
  }
  const taken = new Set((held?.cases ?? []).map((c) => c.name))
  let label = `commit ${commit.slice(0, 10)}`
  for (let i = 2; taken.has(label); i++) label = `commit ${commit.slice(0, 10)} (${i})`

  const run = check ?? (typeof def.inputs.check?.default === "string" ? def.inputs.check.default : "npm test")
  const globs = tests.map(literal)
  const task = git(root, ["log", "-1", "--format=%B", commit]).toString().trim() || label
  const entry = document.createNode({
    name: label, at: parent, hide: globs,
    inputs: { task, ...(check !== undefined && def.inputs.check ? { check } : {}) },
    checks: [{ run, from: commit, files: globs }],
  })
  const inputs = entry.get("inputs", true)
  const first = isMap(inputs) ? inputs.items[0] : undefined
  if (first && isScalar(first.key)) first.key.commentBefore = " The commit's message. Rewrite it as a goal: what is wanted and how to know it is done, not what was changed."
  document.addIn(["cases"], entry)
  const text = String(document)
  const problems = parseEval(text, name, flows).problems.filter((p) => p.severity === "error")
  if (problems.length) throw new EvalError(`the case does not fit, nothing was written: ${problems.map((p) => `${p.path}: ${p.message}`).join("; ")}`)
  mkdirSync(evalDir(root), { recursive: true })
  writeFileSync(evalPath(root, name), text)
  return { name, file: `.flows/evals/${name}.yaml`, case: label, created, at: parent, from: commit, tests, run }
}
