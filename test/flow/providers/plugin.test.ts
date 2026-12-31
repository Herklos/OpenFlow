import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import plugin from "../../../src/flow/plugin.ts"
import { createProviders, skillText } from "../../../src/flow/providers/index.ts"
import { Engine } from "../../../src/flow/run/index.ts"
import type { Gesture } from "../../../src/flow/types.ts"
import { sandboxStatus } from "../../../src/sandbox.ts"
import { tempRoot } from "./helpers.ts"

const FILES = {
  ".flows/config.yaml": "version: 1\ndefault_provider: m\nproviders:\n  m: { type: mock }\n",
  ".flows/skills/build/SKILL.md": "---\nname: build\n---\nBuild.",
  ".flows/flows/demo.yaml": `version: 1
nodes:
  build:
    type: agent
    provider: m
    skills: [build]
    prompt: Build it
    output: { type: object, required: [verdict], properties: { verdict: { type: string, enum: [accept, reject] } } }
  ask: { type: human, prompt: "Merge?" }
edges:
  - build -> ask
`,
}

async function load(t: TestContext, sessions: Record<string, object> = {}) {
  const root = tempRoot(t, FILES)
  const tools = new Map<string, any>()
  const hooks: Record<string, (e: any) => any> = {}
  const hook = (scope: string) => (name: string, fn: (e: any) => any) => { hooks[`${scope}.${name}`] = fn }
  await plugin.setup({
    location: { directory: root },
    tool: { transform: (edit: any) => edit({ add: (def: any) => tools.set(def.name, def) }), hook: hook("tool") },
    shell: { hook: hook("shell") },
    permission: { hook: hook("permission") },
    agent: { get: async () => ({ data: { permissions: [{ action: "shell", resource: "*", effect: "allow" }] } }) },
    session: { hook: hook("session"), get: async ({ sessionID }: { sessionID: string }) => {
      if (sessionID === "gone") throw new Error("no such session")
      return sessions[sessionID] ?? {}
    } },
  })
  const use = async (name: string, input: object = {}, who: { agent?: string; sessionID?: string } = {}) =>
    JSON.parse((await tools.get(name).execute(input, { agent: "build", sessionID: "s", ...who })).content)
  const inbox = () => readdirSync(join(root, ".flows", "inbox"))
  return { root, tools, hooks, use, inbox }
}

test("gestures written by the tools drive a real run", async (t) => {
  const { root, use, inbox } = await load(t)
  const config = loadConfig(root).config
  assert.deepEqual(loadFlows(root, config)[0]!.problems, [])
  assert.deepEqual((await use("flow_list")).flows.map((f: any) => f.name), ["demo"])
  const started = await use("flow_start", { flow: "demo" })
  const [file] = inbox()
  assert.match(file!, /^\d+-[0-9a-f]{8}\.json$/)
  const engine = new Engine({ root, config: () => config, providers: createProviders(config, { root }), skillText: (name) => skillText(root, name) })
  t.after(() => engine.close())
  await engine.open()
  const take = async (name: string) => {
    const gesture = JSON.parse(readFileSync(join(root, ".flows", "inbox", name), "utf8")) as Gesture
    assert.equal((await engine.apply(gesture)).ok, true)
    await engine.idle()
  }
  await take(file!)
  const { needs } = await use("flow_needs")
  assert.equal(needs[0].node, "ask")
  const status = await use("flow_status", { run: started.run })
  assert.deepEqual(status.nodes.find((n: any) => n.id === "build").output, { verdict: "accept" })

  const decide = { run: started.run, node: "ask", choice: "approve" }
  await assert.rejects(use("flow_decide", decide), /owner_only/)
  await assert.rejects(use("flow_decide", { ...decide, choice: "maybe" }, { agent: "owner" }), /bad_choice/)
  // The names of two gestures of one millisecond sort by chance: the new one is the one that was not there.
  let known = inbox()
  await use("flow_decide", { ...decide, since: "2020-01-01T00:00:00.000Z" }, { agent: "owner" })
  const stale = inbox().find((name) => !known.includes(name))!
  known = inbox()
  const old = await engine.apply(JSON.parse(readFileSync(join(root, ".flows", "inbox", stale), "utf8")) as Gesture)
  assert.equal(old.ok ? "ok" : old.error, "stale")
  await use("flow_decide", { ...decide, since: needs[0].since }, { agent: "owner" })
  await take(inbox().find((name) => !known.includes(name))!)
  assert.equal((await use("flow_runs")).runs[0].status, "succeeded")
  await assert.rejects(use("flow_status", { run: "../x" }), /unknown_run/)
  // The id of a run of an earlier version.
  await engine.apply({ type: "start", flow: "demo", inputs: {}, run: "r-20260102-030405-abcd" })
  assert.equal((await use("flow_status", { run: "r-20260102-030405-abcd" })).id, "r-20260102-030405-abcd")
})

test("a node's session and its subagents cannot decide or cancel", async (t) => {
  const { use } = await load(t, { node: { metadata: { openflow: { run: "r", node: "n" } } }, child: { parentID: "node" } })
  for (const sessionID of ["node", "child", "gone"])
    for (const tool of ["flow_decide", "flow_cancel"])
      await assert.rejects(use(tool, { run: "r-20260101-000000-abcd", node: "n", choice: "approve" }, { agent: "owner", sessionID }), /node_session/)
})

test(".flows/ is refused to edit tools and read-only to the shell", async (t) => {
  const { root, hooks } = await load(t)
  const before = hooks["tool.execute.before"]!
  assert.throws(() => before({ tool: "write", input: { path: ".flows/config.yaml" } }), /protected_path/)
  assert.throws(() => before({ tool: "edit", input: { filePath: join(root, ".flows", "runs", "x") } }), /protected_path/)
  assert.doesNotThrow(() => before({ tool: "write", input: { path: "src/a.ts" } }))
  if (sandboxStatus() !== "on") return
  const event = { command: "true", shell: "/bin/bash", env: {} as Record<string, string | undefined> }
  await hooks["shell.create.before"]!(event)
  assert.match(event.command, /bwrap|sandbox-exec/)
  const asked = { action: "shell", agent: "build", resources: [event.command], effect: "ask" }
  await hooks["permission.evaluate"]!(asked)
  assert.equal(asked.effect, "allow")
})
