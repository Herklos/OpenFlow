import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { parseFlow, loadConfig } from "../../../src/flow/def/index.ts"
import { loadKinds } from "../../../src/flow/records/kinds.ts"
import { createRecord, updateRecord } from "../../../src/flow/records/write.ts"
import { project, settle, until } from "../host/helpers.ts"

const KIND = `version: 1
prefix: ORD
statuses: [open, paid]
fields: { ref: { type: string } }
`
const writer = (root: string) => ({ root, kinds: loadKinds(root), by: "me", now: new Date() })
const order = (root: string, ref: string) => createRecord(writer(root), "order", { fields: { title: `Order ${ref}`, ref } } as never).id
const flow = (wait: string, more = "") => `version: 1
inputs: { order: { type: string, default: x } }
nodes:
  pay: { type: wait, ${wait} }
  done: { type: set, values: { got: "{{ nodes.pay.output }}" } }
edges: [{ from: pay, to: done }]
outputs: { got: nodes.done.output.got }
${more}`

async function begin(t: TestContext, wait: string, order = "x", config?: string) {
  const p = project(t, { f: flow(wait) }, config)
  p.write(".flows/kinds/order.yaml", KIND)
  const host = await p.host()
  const go = async (input = order) => {
    const made = await host.engine.apply({ type: "start", flow: "f", inputs: { order: input } })
    assert.ok(made.ok, JSON.stringify(made))
    return made.run!
  }
  return { ...p, first: host, go }
}

const got = (p: { root: string }, id: string) => (JSON.parse(readFileSync(join(p.root, ".flows/runs", id, "nodes/done/1/output.json"), "utf8")) as { got: any }).got

test("a run waits for a record to become something, also over a restart", async (t) => {
  const p = await begin(t, `for: { record: { kind: order, id: "{{ inputs.order }}", when: record.status == 'paid' } }`)
  const [one, two] = [order(p.root, "A"), order(p.root, "B")]
  const id = await p.go(one)
  await settle()
  const state = p.first.engine.get(id)!
  assert.equal(state.status, "waiting")
  assert.equal(state.nodes.pay!.awaits!.what, `order ${one}`)
  await p.first.close()
  updateRecord(writer(p.root), "order", two, { fields: { status: "paid" } } as never)
  const host = await p.host()
  await settle()
  assert.equal(host.engine.get(id)!.status, "waiting")
  assert.equal(host.engine.get(id)!.nodes.pay!.attempts.length, 1)
  updateRecord(writer(p.root), "order", one, { fields: { status: "paid" } } as never)
  await until(() => host.engine.get(id)!.status === "succeeded")
  assert.equal(got(p, id).arrived, true)
  assert.equal(got(p, id).record.id, one)
})

test("a record is found by a key, and one that was there before counts", async (t) => {
  const p = await begin(t, `for: { record: { kind: order, when: record.ref == inputs.order } }`, "K-7")
  order(p.root, "other")
  const key = order(p.root, "K-7")
  const id = await p.go()
  await until(() => p.first.engine.get(id)!.status === "succeeded")
  assert.equal(got(p, id).record.id, key)
})

test("when the time is up the run goes on without it; what came while no host ran still counts", async (t) => {
  const p = await begin(t, `for: { record: { kind: order, when: record.ref == inputs.order } }, up_to: 2s`)
  const late = await p.go("never")
  const kept = await p.go("K-1")
  await p.first.close()
  order(p.root, "K-1")
  await new Promise((r) => setTimeout(r, 2100))
  const host = await p.host()
  await until(() => [late, kept].every((id) => host.engine.get(id)!.status === "succeeded"))
  assert.deepEqual(got(p, late), { arrived: false, record: null })
  assert.equal(got(p, kept).arrived, true)
})

test("a reply is found by what its mail refers to, and a paused run does not move", async (t) => {
  const p = await begin(t, `for: { files: { paths: "inbox/*.eml", when: inputs.order in file.data.references } }`, "q1@x")
  const mail = (name: string, ref: string) => {
    p.write(`inbox/${name}.eml`, `From: a@example.com\r\nTo: b@example.com\r\nSubject: Re\r\nReferences: ${ref}\r\n\r\nYes, please.\r\n`)
  }
  mail("a", "<other@x>")
  const id = await p.go()
  await p.first.engine.apply({ type: "pause", run: id })
  mail("b", "<q1@x>")
  await new Promise((r) => setTimeout(r, 3500))
  assert.equal(p.first.engine.get(id)!.status, "paused")
  await p.first.engine.apply({ type: "resume", run: id })
  await until(() => p.first.engine.get(id)!.status === "succeeded")
  assert.equal(got(p, id).file.name, "b.eml")
  assert.match(got(p, id).file.data.text, /Yes, please/)
})

test("a check asks until the answer says so, tells of a service that fails, and sends the names of the run", async (t) => {
  let answers: [number, unknown][] = []
  const paths: string[] = []
  const server = createServer((req, res) => {
    paths.push(req.url!)
    const [status, body] = answers.length > 1 ? answers.shift()! : answers[0]!
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body))
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  t.after(() => server.close())
  const { port } = server.address() as { port: number }
  answers = [[404, {}], [404, {}], [404, {}], [200, { status: "queued" }], [200, { status: "completed", conclusion: "success" }]]
  const p = await begin(t, `for: { check: { connection: ci, get: "/runs/{{ inputs.order }}", every: 1s, when: result.status == 'completed' } }`, "a b{{ 1 }}",
    `version: 1\nproviders: { m: { type: mock } }\nconnections: { ci: { type: http, base_url: "http://127.0.0.1:${port}" } }\n`)
  const id = await p.go()
  await until(() => p.first.engine.get(id)!.nodes.pay!.awaits?.problem, 15_000)
  assert.match(p.first.engine.get(id)!.nodes.pay!.awaits!.problem!, /answered 404/)
  await until(() => p.first.engine.get(id)!.status === "succeeded", 25_000)
  assert.equal(got(p, id).result.conclusion, "success")
  assert.equal(new Set(paths).size, 1)
  assert.match(decodeURIComponent(paths[0]!), /^\/runs\/a b\{\{ 1 \}\}$/)
  const said = readFileSync(join(p.root, ".flows/runs", id, "events.ndjson"), "utf8").split("\n").filter((line) => line.includes('"problem"'))
  assert.equal(said.length, 2, "said once, and once that it is over")
})

test("mistakes in a wait are found before it runs", async (t) => {
  const p = project(t, {})
  p.write(".flows/kinds/order.yaml", KIND)
  const { config } = loadConfig(p.root)
  const problems = (wait: string) => parseFlow(flow(wait), "f", { root: p.root, config } as never).problems.filter((x) => x.severity === "error").map((x) => `${x.path}: ${x.message}`).join("\n")
  assert.equal(problems(`for: { record: { kind: order, when: record.status == 'paid' } }, up_to: 3wd`), "")
  assert.match(problems(`for: { record: { kind: order } }`), /needs `when`/)
  assert.match(problems(`for: { record: { kind: ordr, id: x } }`), /unknown kind "ordr".*order/)
  assert.match(problems(`for: { record: { kind: order, when: record.reff == 1 } }`), /no field "reff"/)
  assert.match(problems(`for: { check: { connection: ci, get: /x } }`), /unknown connection[\s\S]*when: is required/)
  assert.match(problems(`for: { files: { paths: ../x, when: file.size > 1 } }`), /inside the project[\s\S]*file has no "size"/)
  assert.match(problems(`for: { files: { paths: a }, record: { kind: order, id: x } }`), /one of record, check, files/)
  assert.match(problems(`duration: 1s, for: { files: { paths: a } }`), /pay\.for/)
  assert.match(problems(`duration: 1s, up_to: 1d`), /goes with `for`/)
  assert.match(problems(`for: { record: { kind: order, id: x } }, up_to: soon`), /up_to: must be a duration/)
})
