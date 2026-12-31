import assert from "node:assert/strict"
import { describe, test } from "node:test"
import type { PackInstallPayload, PackPlanPayload } from "../../../../src/flow/web/contract.ts"
import { call, serve, project as served } from "../../web/helpers.ts"
import { flow, project, temp } from "../helpers.ts"

/** A pack per name, each with one flow of its name. */
const manifest = (name: string, needs: string[] = [], version = "1.0.0") =>
  `name: ${name}\nversion: "${version}"\ntitle: ${name.toUpperCase()}\ndescription: A pack for tests.\nfield: tests\n${needs.length ? `needs_packs: [${needs.join(", ")}]\n` : ""}`

const NEEDS: Record<string, string[]> = { base: [], mid: ["base"], top: ["mid"], "loop-a": ["loop-b"], "loop-b": ["loop-a"], lost: ["nowhere"], later: [] }

/** OPENFLOW_PACKS with those packs, for the CLI and for the web server of this process. */
function packs(t: Parameters<typeof temp>[0]) {
  const files = Object.entries(NEEDS).flatMap(([name, needs]) => [[`${name}/pack.yaml`, manifest(name, needs)], [`${name}/flows/${name}.yaml`, flow(name)]])
  const folder = temp(t, Object.fromEntries(files))
  const was = process.env.OPENFLOW_PACKS
  process.env.OPENFLOW_PACKS = folder.dir
  t.after(() => { if (was === undefined) delete process.env.OPENFLOW_PACKS; else process.env.OPENFLOW_PACKS = was })
  return folder
}

function start(t: Parameters<typeof temp>[0]) {
  const folder = packs(t)
  const p = project(t)
  p.init()
  const lock = () => (p.has(".flows/packs.lock") ? JSON.parse(p.read(".flows/packs.lock")).packs : {})
  const installed = () => Object.keys(lock())
  return { ...p, folder, lock, installed }
}

describe("needs_packs", () => {
  test("add lists and installs a pack with those it needs, and remove keeps a needed one", (t) => {
    const p = start(t)
    const dry = p.cli("add", "top", "--dry-run")
    assert.equal(dry.code, 0, dry.err)
    for (const name of ["base", "mid", "top"]) assert.match(dry.out, new RegExp(`write +\\.flows/flows/${name}\\.yaml`))
    assert.deepEqual(p.installed(), [])

    const added = p.cli("add", "top", "--yes")
    assert.equal(added.code, 0, added.err + added.out)
    assert.deepEqual(p.installed(), ["base", "mid", "top"])
    assert.deepEqual([p.lock().top.needs_packs, p.lock().base.needs_packs], [["mid"], undefined])
    assert.match(p.cli("packs", "--json").out, /"needs_packs"/)

    const refused = p.cli("packs", "remove", "mid", "--yes")
    assert.notEqual(refused.code, 0)
    assert.match(refused.err, /mid is needed by top/)
    assert.ok(p.has(".flows/flows/mid.yaml"))
    assert.equal(p.cli("packs", "remove", "top", "--yes").code, 0)
    assert.equal(p.cli("packs", "remove", "mid", "--yes").code, 0)
    assert.deepEqual(p.installed(), ["base"])
  })

  test("a needed pack that is installed is left as it is", (t) => {
    const p = start(t)
    assert.equal(p.cli("add", "base", "--yes").code, 0)
    p.folder.write("base/pack.yaml", manifest("base", [], "2.0.0"))
    p.folder.write("base/flows/base.yaml", flow("newer"))
    const added = p.cli("add", "mid", "--yes")
    assert.equal(added.code, 0, added.err + added.out)
    assert.equal(p.lock().base.version, "1.0.0")
    assert.equal(p.read(".flows/flows/base.yaml"), flow("base"))
  })

  test("a conflict in the needed pack writes nothing", (t) => {
    const p = start(t)
    p.write(".flows/flows/base.yaml", flow("mine"))
    const refused = p.cli("add", "top", "--yes")
    assert.notEqual(refused.code, 0)
    assert.match(refused.out, /CONFLICT +\.flows\/flows\/base\.yaml/)
    assert.deepEqual([p.installed(), p.has(".flows/flows/top.yaml"), p.has(".flows/flows/mid.yaml")], [[], false, false])

    const taken = p.cli("add", "top", "--yes", "--replace", "flows/base.yaml")
    assert.equal(taken.code, 0, taken.err + taken.out)
    assert.equal(p.read(".flows/flows/base.yaml"), flow("base"))
  })

  test("two packs with other content for one file are a conflict", (t) => {
    const p = start(t)
    p.folder.write("mid/flows/base.yaml", flow("another"))
    const refused = p.cli("add", "mid", "--yes")
    assert.notEqual(refused.code, 0)
    assert.match(refused.out, /installed by the pack base, with other content/)
    assert.deepEqual(p.installed(), [])
  })

  test("a circle and an unknown name are errors that say so", (t) => {
    const p = start(t)
    assert.match(p.cli("add", "loop-a", "--yes").err, /in a circle: loop-a needs loop-b needs loop-a/)
    assert.match(p.cli("add", "lost", "--yes").err, /lost needs the pack "nowhere", which is no built-in pack/)
    assert.deepEqual(p.installed(), [])
  })

  test("a pack from a folder needs built-in packs", (t) => {
    const p = start(t)
    p.write("own/pack.yaml", manifest("own", ["base"]))
    p.write("own/flows/own.yaml", flow("own"))
    const added = p.cli("add", "./own", "--yes")
    assert.equal(added.code, 0, added.err + added.out)
    assert.deepEqual([p.lock().base.source.type, p.lock().own.source.type], ["builtin", "folder"])
  })

  test("init --pack installs both, also when both are named", (t) => {
    packs(t)
    for (const names of [["mid"], ["mid", "base"], ["base", "mid"]]) {
      const p = project(t)
      const made = p.cli("init", "--provider", "mock", ...names.flatMap((name) => ["--pack", name]))
      assert.equal(made.code, 0, made.out + made.err)
      assert.ok(p.has(".flows/flows/base.yaml") && p.has(".flows/flows/mid.yaml"))
    }
  })

  test("update brings a newly needed pack", (t) => {
    const p = start(t)
    assert.equal(p.cli("add", "later", "--yes").code, 0)
    p.folder.write("later/pack.yaml", manifest("later", ["mid"]))
    const updated = p.cli("packs", "update", "later", "--yes")
    assert.equal(updated.code, 0, updated.err + updated.out)
    assert.deepEqual(p.installed(), ["base", "later", "mid"])
    assert.deepEqual(p.lock().later.needs_packs, ["mid"])
    assert.ok(p.has(".flows/flows/base.yaml"))
    assert.match(p.cli("packs", "update", "later", "--yes").out, /up to date/)
  })

  test("a lock with needs_packs that are not names is refused", (t) => {
    const p = start(t)
    assert.equal(p.cli("add", "base", "--yes").code, 0)
    p.write(".flows/packs.lock", p.read(".flows/packs.lock").replace('"files"', '"needs_packs": ["../x"], "files"'))
    assert.match(p.cli("packs").err, /packs\.lock cannot be read/)
  })

  test("the web plan and install do the same", async (t) => {
    packs(t)
    const p = served({})
    const web = await serve(p.root)
    const plan = (await call(web, "/api/flow/packs/mid/plan")).json as PackPlanPayload
    assert.deepEqual(plan.also.map((one) => one.title), ["BASE"])
    assert.deepEqual(plan.files.map((file) => file.path).sort(), ["flows/base.yaml", "flows/mid.yaml"])
    const added = await call(web, "/api/flow/packs/mid", { method: "POST", body: {} })
    assert.equal(added.status, 200, added.body)
    assert.deepEqual((added.json as PackInstallPayload).written.sort(), ["flows/base.yaml", "flows/mid.yaml"])
    assert.deepEqual(((await call(web, "/api/flow/packs/top/plan")).json as PackPlanPayload).also, [])
  })
})
