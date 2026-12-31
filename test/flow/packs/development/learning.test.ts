// What the development pack learns from its own work: runs that went wrong, and rules tried on old changes.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { cpSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { listRecords } from "../../../../src/flow/records/store.ts"
import { MAIN } from "../../cli/helpers.ts"
import { drive, open, repo, succeeded, type Responder } from "../../templates/helpers.ts"

const TEMPLATES = join(import.meta.dirname, "../../../../templates")
const PACK = join(TEMPLATES, "packs/development")

/** A project with the software templates and the pack, and an environment as a script step has it. */
function project(files: Record<string, string> = {}) {
  const p = repo(files)
  for (const name of ["flows", "kinds", "prompts", "scripts"]) cpSync(join(PACK, name), join(p.root, ".flows", name), { recursive: true })
  cpSync(join(TEMPLATES, "kinds"), join(p.root, ".flows/kinds"), { recursive: true })
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { cwd: p.root, encoding: "utf8", input: "" })
    return { code: r.status, out: r.stdout + r.stderr }
  }
  const script = (name: string, env: Record<string, string>) => JSON.parse(execFileSync(process.execPath, [join(p.root, ".flows/scripts", name)], { cwd: p.root, encoding: "utf8", env: { ...process.env, OPENFLOW_ROOT: p.root, ...env } }))
  return { ...p, cli, script }
}

test("health-scan: a failure is told by the run it began in, and an old one is left out", () => {
  const p = project({
    ".flows/flows/breaks.yaml": "version: 1\nnodes:\n  bad: { type: script, sandbox: false, run: 'echo no space left >&2; exit 3' }\n",
    ".flows/flows/calls.yaml": "version: 1\nnodes:\n  child: { type: flow, flow: breaks }\n",
    ".flows/flows/fine.yaml": "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\n",
  })
  p.cli("run", "calls")
  p.cli("run", "fine")
  const { findings, cut } = p.script("health-scan.mjs", { OPENFLOW_CLI: MAIN, DAYS: "7" })
  assert.equal(cut, false)
  assert.deepEqual(findings.map((f: { flow: string; what: string }) => [f.flow, f.what]), [["breaks", "failed at bad"]])
  assert.match(findings[0].why, /exit code 3|no space left/)
  assert.equal(findings[0].key, `failed ${findings[0].run}`)
  assert.deepEqual(p.script("health-scan.mjs", { OPENFLOW_CLI: MAIN, DAYS: "0.0000001" }).findings, [])
  const ran = p.cli("run", "development-health")
  assert.match(ran.out, /breaks failed at bad/, "the step finds the command by itself")
})

test("health-scan: a run is dear when it costs half as much again as nine of ten, and its flow has run often enough", () => {
  const p = project()
  const run = (id: string, flow: string, cost_usd: number, more = {}) => ({ id, flow, status: "succeeded", ended_at: new Date().toISOString(), steps: { a: "succeeded" }, usage_total: { cost_usd }, ...more })
  p.write("cli.mjs", `console.log(JSON.stringify(process.argv[2] === "list"
    ? { flows: [{ name: "often", cost: { runs: 9, median_usd: 1, high_usd: 2 } }, { name: "rare", cost: { runs: 4, median_usd: 1, high_usd: 2 } }, { name: "free" }] }
    : { runs: ${JSON.stringify([run("a", "often", 3.1), run("b", "often", 2.9), run("c", "rare", 9), run("d", "free", 9), run("e", "often", 9, { parent: { run: "a", node: "x" } }), { ...run("f", "often", 9), ended_at: undefined }])} }))`)
  const { findings } = p.script("health-scan.mjs", { OPENFLOW_CLI: join(p.root, "cli.mjs") })
  assert.deepEqual(findings.map((f: { key: string }) => f.key), ["cost a"])
  assert.match(findings[0].what, /cost \$3\.10, where \$1\.00 is usual and nine of ten stay under \$2\.00/)
})

const lesson: Responder = (request) => {
  // The rule finds the word `unlocked`; it reads one change and no more.
  if (request.node === "replay") return { broken: /^\+.*unlocked/m.test(request.prompt) }
  if (request.node === "attack") return { verdict: "holds", problems: "" }
  return { title: "Lock writes", rule: "A write takes the lock", reasons: "SECRET-REASON" }
}

test("development-rule: a rule is tried on the commit with the fault and on the one that was accepted", async () => {
  const p = project({ "a.txt": "start\n" })
  p.write("a.txt", "unlocked write\n"); p.git("commit", "-qam", "faulty")
  const commit = p.git("rev-parse", "HEAD")
  p.write("a.txt", "locked write\n"); p.git("commit", "-qam", "accepted")
  const accepted = p.git("rev-parse", "HEAD")
  assert.equal(p.cli("record", "new", "finding", "title=no lock", "weight=blocker", `commit=${commit}`, `accepted=${accepted}`).code, 0)
  const { engine, fake } = await open(p, { propose: lesson, attack: lesson, replay: lesson })
  const { run, asked } = await drive(engine, "development-rule", { lesson: "Written without the lock", findings: "FND-1", commits: "0000000000" }, { ask: ["accept"] })
  succeeded(run)
  assert.match(asked[0]!.prompt, /finds the fault in 1 of 1 old changes that had it, and objects to 0 of 1 that were accepted/)
  assert.match(asked[0]!.prompt, /SECRET-REASON/)
  const attack = fake.calls.find((c) => c.node === "attack")!.prompt
  assert.doesNotMatch(attack, /SECRET-REASON|Written without the lock/, "the attacker is not told why")
  const rule = listRecords(p.root, "review-rule").records[0]!
  assert.deepEqual([rule.status, rule.fields.rule], ["active", "A write takes the lock"])
  assert.equal(listRecords(p.root, "finding").records[0]!.fields.rule, rule.id)
})

test("development-task: the active rules reach the reviewer, and the finding becomes a record with the commit it was seen in", async () => {
  const p = project()
  assert.equal(p.cli("record", "new", "review-rule", "title=Lock", "rule=A write takes the lock").code, 0)
  assert.equal(p.cli("record", "new", "task", "title=Add a file", "done_when=it is there").code, 0)
  p.git("add", "-A"); p.git("commit", "-qm", "records")
  const { engine, fake } = await open(p, {
    build: (request, call) => { execFileSync("sh", ["-c", `echo ${call} >new.txt`], { cwd: request.cwd }); return "done\nHINDERED: no example to follow" },
    review: (_request, call) => (call === 1 ? { verdict: "reject", notes: "no lock", findings: [{ weight: "blocker", what: "No lock is taken", rule: "RULE-1" }] } : { verdict: "accept", notes: "ok" }),
  })
  const { run } = await drive(engine, "development-task", { task: "TASK-1", check: "true" }, { approve: ["merge"] })
  succeeded(run)
  assert.match(fake.calls.find((c) => c.node === "review")!.prompt, /- RULE-1: A write takes the lock/)
  const [finding] = listRecords(p.root, "finding").records
  assert.equal(finding!.fields.rule, "RULE-1")
  assert.equal(p.git("show", "-s", "--format=%s", String(finding!.fields.commit).split("..")[1]!), "Add a file")
  assert.deepEqual(listRecords(p.root, "papercut").records.map((r) => r.title), ["Builder: no example to follow"], "said twice in one build, it counts once")
  assert.equal(listRecords(p.root, "merge-trial").records[0]!.fields.outcome, "agreed")
  assert.equal(listRecords(p.root, "task").records[0]!.status, "done")
})
