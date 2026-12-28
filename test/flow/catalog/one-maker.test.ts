// A person with one provider signed in: `init` or `models pick` chooses, and build-task reaches the merge.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { test, type TestContext } from "node:test"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { Engine } from "../../../src/flow/run/index.ts"
import { sandboxUsable } from "../../../src/sandbox.ts"
import { MAIN } from "../cli/helpers.ts"
import { Fake } from "../run/helpers.ts"
import { drive, succeeded, writes } from "../templates/helpers.ts"
import { fakeOpencode, integration, model, type Offer } from "./fake.ts"

const xai = (...models: object[]): Offer => ({ models, integrations: [integration("xai", "XAI_API_KEY", true)] })
const TWO = xai(model("xai", "grok-9", { time: { released: 9 } }), model("xai", "grok-8", { time: { released: 8 } }), model("xai", "grok-9-latest", { time: { released: 7 } }))

function setup(t: TestContext, offer: Offer) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "openflow-one-")))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, "repo")
  execFileSync("git", ["init", "-q", "-b", "main", root])
  const bin = fakeOpencode(base, offer)
  const env = { ...process.env, OPENFLOW_OPENCODE_BIN: bin, HOME: base, XDG_DATA_HOME: base, XAI_API_KEY: "" }
  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { cwd: root, encoding: "utf8", env, timeout: 60_000 })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const config = () => readFileSync(join(root, ".flows", "config.yaml"), "utf8")
  return { base, root, cli, config, env }
}

test("init then models pick with one maker: two models, independence: model, and build-task asks to merge", { skip: !sandboxUsable() && "no usable sandbox" }, async (t) => {
  const p = setup(t, TWO)
  const init = p.cli("init", "--provider", "opencode")
  assert.equal(init.code, 0, init.err)
  assert.match(init.out, /openflow models pick/)
  const picked = p.cli("models", "pick")
  assert.equal(picked.code, 0, picked.err)
  assert.match(picked.out, /builder +xai\/grok-9\n.*reviewer +xai\/grok-8\n/)
  assert.match(picked.out, /only xai is used.*independence: model.*remove that line/)
  assert.equal(loadConfig(p.root).config.independence, "model")
  assert.match(p.config(), /^independence: model$/m)
  const checked = p.cli("validate")
  assert.equal(checked.code, 0, checked.out)
  assert.match(checked.out, /build-task\.yaml:\d+:\d+: note: .*another model of the same maker: xai\/grok-8 after xai\/grok-9/)
  assert.doesNotMatch(checked.out, /same_family|same_model/)

  for (const args of [["config", "user.name", "t"], ["config", "user.email", "t@example.com"], ["config", "commit.gpgsign", "false"], ["add", "-A"], ["commit", "-qm", "start"]]) {
    execFileSync("git", args, { cwd: p.root })
  }
  const fake = new Fake()
  const build = writes("feature.txt", () => "good\n")
  fake.script = (request, call) => (request.node === "build" ? String(build(request, call)) : JSON.stringify({ verdict: "accept", notes: "fine" }))
  const engine = new Engine({ root: p.root, config: () => loadConfig(p.root).config, providers: new Map([["opencode", fake]]), killGraceMs: 200 })
  t.after(() => engine.close())
  await engine.open()
  const { run, asked } = await drive(engine, "build-task", { task: "add feature.txt", check: "test -f feature.txt" }, { approve: ["merge"] })
  succeeded(run)
  assert.equal(asked[0]!.node, "approve")
  assert.equal(run.outputs!.merged, true)
  assert.equal(run.nodes.review!.independence, "model")
  assert.match(p.cli("status", run.id).out, /xai\/grok-8 +\(another model of the same maker\)/)
})

test("the free models opencode offers unasked are not a second maker", (t) => {
  const free = model("opencode", "nemotron-9-free", { cost: [{ input: 0, output: 0 }], time: { released: 20 } })
  const p = setup(t, { models: [...TWO.models, free], integrations: [...TWO.integrations, integration("opencode", "OPENCODE_API_KEY", true)] })
  const made = p.cli("init", "--models", "mixed")
  assert.match(made.out, /reviewer +xai\/grok-8/)
  assert.equal(loadConfig(p.root).config.independence, "model")
})

test("one model only: init says what is missing and leaves independence alone", (t) => {
  const p = setup(t, xai(model("xai", "grok-9")))
  const made = p.cli("init", "--models", "mixed")
  assert.equal(made.code, 0, made.err)
  assert.match(made.err, /only one model with tools.*sign in to another provider.*openflow models pick/)
  assert.equal(loadConfig(p.root).config.independence, undefined)
})

test("init --models of one maker sets the level, and two makers later say how to go back", (t) => {
  const p = setup(t, TWO)
  assert.match(p.cli("init", "--models", "xai").out, /independence: model is set/)
  assert.match(p.config(), /builder: xai\/grok-9\n +reviewer: xai\/grok-8/)
  fakeOpencode(p.base, { models: [...TWO.models, model("openai", "gpt-9")], integrations: [...TWO.integrations, integration("openai", "OPENAI_API_KEY", true)] })
  const again = p.cli("models", "pick")
  assert.equal(again.code, 0, again.err)
  assert.match(again.out, /reviewer +xai\/grok-9\n/)
  assert.match(again.out, /independence: model is still set.*remove that line/)
})

test("models pick says why it cannot choose", (t) => {
  const p = setup(t, xai(model("xai", "grok-9")))
  p.cli("init", "--provider", "opencode")
  assert.match(p.cli("models", "pick", "openai").err, /not signed in to openai/)
  assert.match(p.cli("models", "pick", "gpt").err, /takes one of claude, xai/)
  writeFileSync(join(p.root, ".flows", "config.yaml"), "version: 1\nproviders:\n  mine: { type: command, command: [mine] }\n")
  assert.match(p.cli("models", "pick").err, /opencode models, which the provider mine cannot run/)
})

test("claude alone gets independence: model with its short names", (t) => {
  const p = setup(t, TWO)
  const made = spawnSync(process.execPath, [MAIN, "init", "--provider", "claude"], { cwd: p.root, encoding: "utf8", env: { ...p.env, PATH: `${p.base}${delimiter}${process.env.PATH}` } })
  assert.equal(made.status, 0, made.stderr)
  assert.match(made.stdout, /only claude is used/)
  assert.equal(loadConfig(p.root).config.independence, "model")
  const checked = p.cli("validate")
  assert.doesNotMatch(checked.out, /refused/)
  assert.match(checked.out, /note: .*opus after sonnet/)
})
