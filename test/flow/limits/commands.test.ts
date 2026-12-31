import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { startFlowWeb } from "../../../src/flow/web/server.ts"
import { project } from "../cli/helpers.ts"

const FLOW = `version: 1
# keep me
nodes:
  work: { type: agent, provider: cmd, model: xai/grok, prompt: go }
`
const CONFIG = `# top
version: 1
default_provider: cmd
providers:
  cmd: { type: command, command: [node] }
limits:
  run_cost_usd: 5 # per run
`

test("limits set and off edit the file that holds the cap and keep its comments", (t) => {
  const p = project(t, { work: FLOW })
  p.write(".flows/config.yaml", CONFIG)
  p.write(".flows/domains/ops.yaml", "version: 1\nflows: [work] # ours\n")
  const read = (path: string) => readFileSync(join(p.root, ".flows", path), "utf8")
  const ok = (args: string[]) => { const r = p.cli(args); assert.equal(r.code, 0, r.out + r.err); return r }

  assert.match(ok(["doctor"]).out, /warn +limits +no daily cap covers xai \(work\)/)
  ok(["limits", "set", "20"])
  ok(["limits", "set", "3", "--provider", "xai"])
  assert.match(read("config.yaml"), /^# top\n[\s\S]*run_cost_usd: 5 # per run\n  day_cost_usd: 20\n  day_cost_by_provider:\n    xai: 3\n/)
  ok(["limits", "set", "4", "--flow", "work"])
  assert.match(read("flows/work.yaml"), /# keep me[\s\S]*budget:\n  day_cost_usd: 4/)
  ok(["limits", "set", "2", "--domain", "ops"])
  assert.match(read("domains/ops.yaml"), /flows: \[work\] # ours\nbudget:\n  day_cost_usd: 2/)
  const table = ok(["limits"]).out
  assert.match(table, /everything +\$20\.00 +\$0\.00 +\$20\.00/)
  assert.match(table, /domain +ops +\$2\.00/)
  assert.doesNotMatch(ok(["doctor"]).out, /no daily cap/)

  for (const scope of [[], ["--provider", "xai"], ["--flow", "work"], ["--domain", "ops"]]) ok(["limits", "off", ...scope])
  assert.equal(read("config.yaml"), CONFIG)
  assert.equal(read("flows/work.yaml"), FLOW)
  assert.equal(read("domains/ops.yaml"), "version: 1\nflows: [work] # ours\n")
  ok(["limits", "set", "6", "--chain"])
  assert.match(read("config.yaml"), /run_cost_usd: 5 # per run\n  chain_cost_usd: 6\n/)
  assert.match(ok(["limits"]).out, /a run and all that it sets off: \$6\.00/)
  assert.equal(p.cli(["limits", "set", "6", "--chain", "--flow", "work"]).code, 1)
  ok(["limits", "off", "--chain"])
  assert.equal(read("config.yaml"), CONFIG)
  assert.match(p.cli(["limits", "set", "1", "--flow", "wrok"]).err, /did you mean "work"/)
  assert.match(p.cli(["limits", "set", "nothing"]).err, /above zero/)
})

test("a run held by a cap says which one, and resume lets an unpriced model run", (t) => {
  const p = project(t, { work: "version: 1\nnodes:\n  work: { type: agent, provider: cmd, model: local/x, prompt: go }\n" })
  p.write(".flows/config.yaml", "version: 1\nproviders:\n  cmd: { type: command, command: [node, -e, '0'], sandbox: false }\nlimits: { day_cost_usd: 1 }\n")
  const held = p.cli(["run", "work"])
  assert.equal(held.code, 3, held.out + held.err)
  assert.match(held.out, /run paused: local\/x has no known price, .* the daily limit/)
  assert.match(p.cli(["status", "last"]).out, /paused: local\/x has no known price/)
  assert.equal(p.cli(["resume", "last"]).code, 0)
  assert.match(p.cli(["limits"]).out, /everything +\$1\.00 +\$0\.00 \+ 1 unknown/)
})

test("GET and PUT /api/flow/limits, with a base that must be current", async (t) => {
  const p = project(t, { work: FLOW })
  p.write(".flows/config.yaml", CONFIG)
  const token = "t".repeat(32)
  const web = await startFlowWeb({ root: p.root, token, write: true, version: "0" })
  t.after(() => web.close())
  const url = new URL(web.url)
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${url.origin}/api/flow/${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, origin: url.origin, "content-type": "application/json" },
    })
    return { status: res.status, body: await res.json() as any }
  }
  const first = await api("GET", "limits")
  const all = first.body.rows.find((r: any) => r.level === "all")
  assert.equal(all.day_cost_usd, null)
  assert.equal(all.base, createHash("sha256").update(CONFIG).digest("hex"))
  const saved = await api("PUT", "limits", { level: "all", name: "", day_cost_usd: 7, base: all.base })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.rows[0].day_cost_usd, 7)
  const stale = await api("PUT", "limits", { level: "all", name: "", day_cost_usd: 9, base: all.base })
  assert.equal(stale.status, 409)
  assert.equal((await api("PUT", "limits", { level: "all", day_cost_usd: -1, base: saved.body.rows[0].base })).status, 422)
  assert.equal((await api("PUT", "limits", { level: "all", day_cost_usd: 1 })).status, 400)
  assert.equal(saved.body.on_over, "stop")
  const over = await api("PUT", "limits", { on_over: "finish", base: saved.body.rows[0].base })
  assert.deepEqual([over.status, over.body.on_over, over.body.rows[0].day_cost_usd], [200, "finish", 7])
  assert.equal((await api("PUT", "limits", { on_over: "stop", base: saved.body.rows[0].base })).body.error, "limits_changed")
  assert.equal((await api("PUT", "limits", { on_over: "maybe", base: over.body.rows[0].base })).status, 400)
  assert.equal(over.body.chain_cost_usd, null)
  const chain = await api("PUT", "limits", { chain_cost_usd: 6, base: over.body.rows[0].base })
  assert.deepEqual([chain.status, chain.body.chain_cost_usd, chain.body.rows[0].day_cost_usd], [200, 6, 7])
  assert.equal((await api("PUT", "limits", { chain_cost_usd: 8, base: over.body.rows[0].base })).body.error, "limits_changed")
  assert.equal((await api("PUT", "limits", { chain_cost_usd: 0, base: chain.body.rows[0].base })).status, 422)
  assert.equal((await api("PUT", "limits", { chain_cost_usd: "6", base: chain.body.rows[0].base })).status, 400)
  assert.equal((await api("PUT", "limits", { chain_cost_usd: null, base: chain.body.rows[0].base })).body.chain_cost_usd, null)
})
