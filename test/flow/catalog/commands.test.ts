import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { pickModels } from "../../../src/flow/catalog/pick.ts"
import { readCatalog } from "../../../src/flow/catalog/read.ts"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { MAIN, project } from "../cli/helpers.ts"
import { fakeOpencode, integration, model, OFFER } from "./fake.ts"

const WORK = `version: 1
nodes:
  work: { type: agent, provider: opencode, model: anthropic/claude-sonet-9, prompt: go }
  look: { type: agent, provider: opencode, model: openrouter/anthropic/claude-sonnet-9, prompt: go }
edges: [work -> look]
`

function setup(t: TestContext, flows: Record<string, string> = {}) {
  const p = project(t, flows)
  const bin = fakeOpencode(p.root)
  const home = mkdtempSync(join(tmpdir(), "openflow-home-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  // Keys of the machine that runs the tests must not leak into them.
  const env = { OPENFLOW_OPENCODE_BIN: bin, HOME: home, XDG_DATA_HOME: home, ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "", XAI_API_KEY: "" }
  p.write(".flows/config.yaml", "version: 1\ndefault_provider: opencode\nproviders:\n  opencode: { type: opencode }\n")
  return { ...p, bin, env, cli: (args: string[]) => p.cli(args, env) }
}

test("providers and models show what opencode offers and the next step", (t) => {
  const p = setup(t)
  const providers = p.cli(["providers"])
  assert.match(providers.out, /anthropic +signed in \(oauth\), 2 models, prices known/)
  assert.match(providers.out, /xai +not signed in: opencode auth login xai, or set XAI_API_KEY/)
  assert.match(providers.out, /mistral +not signed in: opencode auth login mistral/)
  const models = p.cli(["models", "local"])
  assert.match(models.out, /local\/llama +\? +\? +200k/)
  assert.match(p.cli(["models", "anthropc"]).err, /did you mean "anthropic"/)
})

test("opencode 1.x is refused with the command that installs a working one", (t) => {
  const p = project(t, {})
  const bin = fakeOpencode(p.root, OFFER, "1.19.6")
  p.write(".flows/config.yaml", "version: 1\ndefault_provider: opencode\nproviders:\n  opencode: { type: opencode }\n")
  const { out, err } = p.cli(["providers"], { OPENFLOW_OPENCODE_BIN: bin })
  assert.match(out + err, /found opencode 1\.19\.6, and OpenFlow needs 2\.4 or later\. Install it with: npm install -g @opencode\/cli/)
})

test("an unknown model is a warning with the nearest name; a gateway's name is known", (t) => {
  const p = setup(t, { work: WORK })
  const result = p.cli(["validate"])
  assert.equal(result.code, 0, result.out + result.err)
  assert.match(result.out, /work\.yaml:3:\d+: warning: .*claude-sonet-9" is not offered by opencode, did you mean "anthropic\/claude-sonnet-9"/)
  assert.doesNotMatch(result.out, /openrouter/)
})

test("init --models writes what is offered, keeps comments, and comments the block when nothing can be chosen", (t) => {
  const p = setup(t)
  const config = () => readFileSync(join(p.root, ".flows", "config.yaml"), "utf8")
  p.write(".flows/config.yaml", "version: 1\nproviders:\n  opencode: { type: opencode }\n# my names\nmodels:\n  builder: a/b # old\n  extra: c/d\n")
  const mixed = p.cli(["init", "--models", "mixed"])
  assert.equal(mixed.code, 0, mixed.err)
  assert.match(config(), /# my names\nmodels:\n  builder: anthropic\/claude-sonnet-9 # old\n  extra: c\/d\n  reviewer: openai\/gpt-9\n  writer: anthropic\/claude-sonnet-9\n/)
  assert.match(p.cli(["init", "--models", "xai"]).err, /not signed in to xai: opencode auth login xai/)
  assert.match(config(), /builder: anthropic/)

  rmSync(join(p.root, ".flows"), { recursive: true })
  const none = p.cli(["init", "--models", "xai"])
  assert.equal(none.code, 0, none.err)
  assert.match(config(), /# models:\n#   builder: provider\/model/)
  assert.deepEqual(loadConfig(p.root).problems, [])
  assert.match(p.cli(["init", "--models", "gpt"]).err, /--models takes one of claude, xai, openai, mistral, mixed/)
})

test("mixed puts builder and reviewer in different families, behind a gateway too", async (t) => {
  const p = setup(t)
  const offer = { models: [model("openrouter", "anthropic/claude-x"), model("openrouter", "openai/gpt-x")], integrations: [integration("openrouter", "OPENROUTER_API_KEY", true)] }
  const bin = fakeOpencode(p.root, offer)
  const config = loadConfig(p.root).config
  const catalog = await readCatalog(p.root, config, { env: { ...process.env, OPENFLOW_OPENCODE_BIN: bin } })
  const { picked } = pickModels(catalog, "mixed", config)
  assert.deepEqual([picked!.builder.ref, picked!.reviewer.ref].sort(), ["openrouter/anthropic/claude-x", "openrouter/openai/gpt-x"])
  assert.equal(catalog!.models.length, 2)
  assert.equal(OFFER.models.length, 5)
})

test("providers check asks the provider on loopback and never prints the key", async (t) => {
  const p = setup(t)
  const seen: string[] = []
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`)
    res.writeHead(req.headers.authorization === "Bearer sk-good-secret" ? 200 : 401).end("{}")
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const write = (key: string) => writeFileSync(join(p.root, "opencode.json"), JSON.stringify({ provider: { openai: { options: { apiKey: key, baseURL: base } } } }))
  // Not spawnSync: the server above has to answer meanwhile.
  const check = (id: string) => new Promise<{ code: number | null; out: string }>((done) => {
    const child = spawn(process.execPath, [MAIN, "providers", "check", id], { cwd: p.root, env: { ...process.env, ...p.env } })
    let out = ""
    child.stdout.on("data", (chunk) => { out += chunk })
    child.stderr.on("data", (chunk) => { out += chunk })
    child.once("close", (code) => done({ code, out }))
  })
  write("sk-good-secret")
  const good = await check("openai")
  assert.equal(good.code, 0, good.out)
  assert.match(good.out, /openai credential valid/)
  write("sk-bad-secret")
  const bad = await check("openai")
  assert.equal(bad.code, 1)
  assert.match(bad.out, /openai credential rejected; run `opencode auth login openai`/)
  assert.doesNotMatch(good.out + bad.out, /sk-/)
  assert.deepEqual(seen, ["GET /models", "GET /models"])
  assert.match((await check("anthropic")).out, /opencode holds this sign-in \(oauth\)/)
  assert.match((await check("xai")).out, /not signed in: opencode auth login xai/)
})

test("a review that independent_of can only refuse is said by validate and before a run", async (t) => {
  const review = (model: string) => `version: 1
nodes:
  write: { type: agent, provider: opencode, model: xai/grok-4.7, prompt: go }
  check: { type: agent, provider: opencode, model: ${model}, independent_of: write, prompt: go }
edges: [write -> check]
`
  const p = setup(t, { same: review("xai/grok-4.3"), apart: review("openai/gpt-6"), outer: "version: 1\nnodes: { in: { type: flow, flow: same } }\n" })
  const said = await p.cli(["validate"])
  assert.match(said.out, /same\.yaml:4:\d+: warning: .*"check" and "write" only have models of xai/)
  assert.doesNotMatch(said.out, /apart\.yaml.*only have models/)
  const ran = await p.cli(["run", "outer", "--detach"])
  assert.match(ran.err, /same\.yaml:4:\d+: warning: .*will be refused/)
})

test("in a project that has OpenBoard too, its runner stays off in every opencode started here", async (t) => {
  const p = project(t, {})
  const bin = join(p.root, "opencode-says.sh"), seen = join(p.root, "seen.txt")
  writeFileSync(bin, `#!/bin/sh\necho "$1 $OPENBOARD_RUNNER" >> ${JSON.stringify(seen)}\nexit 1\n`, { mode: 0o755 })
  const { config } = loadConfig(p.root)
  await readCatalog(p.root, config, { env: { ...process.env, OPENFLOW_OPENCODE_BIN: bin, OPENBOARD_RUNNER: "1" } })
  const lines = readFileSync(seen, "utf8").trim().split("\n")
  assert.ok(lines.some((line) => line.startsWith("serve")) && lines.some((line) => line.startsWith("models")), lines.join())
  assert.deepEqual(lines.filter((line) => !line.endsWith(" 0")), [])
})

test("init gives a provider to a config that has none, and keeps the rest", (t) => {
  const p = project(t, {})
  p.write(".flows/config.yaml", "# my own\nversion: 1\nmax_executions: 3")
  const made = p.cli(["init", "--provider", "opencode"])
  assert.equal(made.code, 0, made.err)
  const { config } = loadConfig(p.root)
  assert.deepEqual([config.default_provider, config.providers.opencode?.type, config.max_executions], ["opencode", "opencode", 3])
  assert.match(readFileSync(join(p.root, ".flows", "config.yaml"), "utf8"), /^# my own\n/)
})
