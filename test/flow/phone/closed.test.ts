// Agents, scripts, backups and dry runs never see the paired phones.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { after, test } from "node:test"
import { sandboxUsable, seatbeltProfile, readDenies } from "../../../src/sandbox.ts"
import { privatePaths } from "../../../src/flow/connect/secrets.ts"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { copyProject } from "../../../src/flow/dry/copy.ts"
import { collect } from "../../../src/flow/ops/archive.ts"
import plugin from "../../../src/flow/plugin.ts"
import { leadsInto } from "../../../src/flow/files/real.ts"
import { startHost } from "../../../src/flow/host/index.ts"
import { phoneDir, phonePaths } from "../../../src/flow/phone/place.ts"
import { changePhones, newCode, readPhones } from "../../../src/flow/phone/store.ts"
import { readRun } from "../../../src/flow/run/index.ts"
import { start, until } from "../run/helpers.ts"
import { project, setup } from "./helpers.ts"

const SCRIPT = `version: 1
nodes:
  look: { type: script, run: "cat .flows/state/phone/phones.json || true; echo {} > .flows/state/phone/phones.json || true; rm -rf .flows/state/phone || true; echo x > .flows/state/phone/new || true" }
edges: []
`

test("a script neither reads nor changes the list", { skip: !sandboxUsable() && "no sandbox" }, async () => {
  const s = await setup({ look: SCRIPT })
  await s.pair()
  const before = readFileSync(join(phoneDir(s.root), "phones.json"), "utf8")
  const { engine } = await s.up()
  const run = await start(engine, "look")
  await engine.idle(run)
  const state = readRun(s.root, run)!
  assert.equal(state.status, "succeeded", JSON.stringify(state.error))
  assert.doesNotMatch(JSON.stringify(state), /token_hash/)
  assert.equal(readFileSync(join(phoneDir(s.root), "phones.json"), "utf8"), before)
})

test("a script that was there before the first phone does not see the list appear", { skip: !sandboxUsable() && "no sandbox" }, async () => {
  const p = project({ wait: `version: 1
nodes:
  s: { type: script, run: "touch started; for i in $(seq 40); do cat .flows/state/phone/phones.json 2>/dev/null && exit 0; sleep 0.1; done; echo never" }
edges: []
` })
  const host = await startHost({ root: p.root, schedule: false })
  after(() => host.close())
  const run = await start(host.engine, "wait")
  await until(() => existsSync(join(p.root, "started")))
  changePhones(p.root, (state) => { state.on = true })
  newCode(p.root)
  await host.engine.idle(run)
  assert.match(JSON.stringify(readRun(p.root, run)!.nodes.s!.output), /never/)
})

test("a link does not lead a file tool into .flows", () => {
  const p = project({})
  const flows = join(p.root, ".flows")
  mkdirSync(phoneDir(p.root), { recursive: true })
  symlinkSync(join(flows, "state"), join(p.root, "x"))
  symlinkSync(join(phoneDir(p.root), "new.json"), join(p.root, "y"))
  symlinkSync("loop", join(p.root, "loop"))
  for (const path of ["x/phone/phones.json", "x/other/new", "y", "loop/a", ".flows/a"]) assert.ok(leadsInto(join(p.root, path), [flows]), path)
  for (const path of ["a.txt", "new/deep/a.txt", ".flowsy"]) assert.ok(!leadsInto(join(p.root, path), [flows]), path)
})

test("opencode's file tools are refused the list, and folders that hold it", async () => {
  const p = project({})
  p.write("a.txt", "a")
  let hook!: (e: unknown) => Promise<void>
  const any = new Proxy({}, { get: () => async () => {} })
  await (plugin as any).setup({ location: { directory: p.root }, tool: { transform: async () => {}, hook: async (_: string, f: typeof hook) => { hook = f } }, shell: any, permission: any, session: any, agent: any })
  for (const [tool, input] of [["read", { path: ".flows/state/phone/phones.json" }], ["grep", { pattern: "x", path: ".flows/state" }], ["grep", { pattern: "x", include: ".flows/**" }], ["grep", { pattern: "x", path: ".flows" }], ["grep", { pattern: "x", include: "**/phones.json" }]] as const) {
    await assert.rejects(async () => hook({ tool, input }), /private/, JSON.stringify(input))
  }
  for (const [tool, input] of [["read", { path: "a.txt" }], ["grep", { pattern: "x" }], ["read", { path: ".flows/config.yaml" }], ["glob", { pattern: "src/state/**" }], ["grep", { pattern: "x", path: ".flows/flows" }], ["grep", { pattern: "x", path: "." }]] as const) await hook({ tool, input })
})

test("while phones are on, what commands Tailscale is shut too", () => {
  const p = project({})
  assert.deepEqual(phonePaths(p.root), [phoneDir(p.root)])
  changePhones(p.root, (state) => { state.on = true })
  assert.ok(phonePaths(p.root).includes("/run/tailscale"))
  changePhones(p.root, (state) => { state.on = false })
  assert.deepEqual(phonePaths(p.root), [phoneDir(p.root)])
})

test("on a Mac the list is shut both ways, also before it exists", () => {
  const root = "/Users/x/p"
  const profile = seatbeltProfile([join(root, ".flows")], readDenies({ HOME: "/Users/x" }, privatePaths(root), [], "darwin").active)
  const [writes, reads] = profile.split("(deny file-read*")
  assert.match(writes!, /deny file-write\*\n {2}\(subpath "\/Users\/x\/p\/\.flows"\)/)
  assert.match(reads!, /subpath "\/Users\/x\/p\/\.flows\/state\/phone"/)
})

test("a backup and a dry run leave the phones out", async () => {
  const s = await setup()
  await s.pair()
  assert.ok(!collect(s.root).entries.some((e) => e.path.includes("phone")))
  const copy = copyProject(s.root, loadConfig(s.root).config)
  try {
    assert.deepEqual(readPhones(copy.root), { on: false, phones: [] })
    assert.ok(loadConfig(copy.root).config.sandbox.deny_read.includes(phoneDir(s.root)))
  } finally { copy.remove() }
})
