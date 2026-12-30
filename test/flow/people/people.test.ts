// More than one person: who may answer, answers that need several people, and signing in.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { dropPersonKey, makePersonKey, personOfKey } from "../../../src/flow/people/keys.ts"
import { questions } from "../../../src/flow/phone/questions.ts"
import type { Engine } from "../../../src/flow/run/index.ts"
import { readEvents } from "../../../src/flow/run/read.ts"
import { readNeeds } from "../../../src/flow/run/index.ts"
import type { Gesture, Json } from "../../../src/flow/types.ts"
import { project as cliProject } from "../cli/helpers.ts"
import { finished, project, start } from "../run/helpers.ts"
import { call, serve } from "../web/helpers.ts"

const PEOPLE = `people:
  ana: { name: Ana Ruiz, groups: [finance] }
  ben: { groups: [Finance, managers], manage: true }
  cam: { groups: [sales] }
`

const PAY = `version: 1
inputs: { asked_by: { type: string, default: "" } }
nodes:
  approve:
    type: human
    prompt: Pay?
    assignee: finance
    except: "{{ inputs.asked_by }}"
    options: [{ id: pay, label: Pay, approvals: 2 }, { id: reject, label: Reject }]
    fields: { amount: { type: number, default: 100 } }
  paid: { type: set, values: { by: "{{ pluck(nodes.approve.output.approvals, 'by') }}", amount: "{{ nodes.approve.output.fields.amount }}" } }
edges:
  - { from: approve, to: paid, when: "output.choice == 'pay'" }
`

const ask = (e: Engine, run: string, by: string | undefined, choice: string, fields?: Record<string, Json>) =>
  e.apply({ type: "decide", run, node: "approve", choice, ...(by ? { by } : {}), ...(fields ? { fields } : {}) } as Gesture)
const error = (result: Awaited<ReturnType<typeof ask>>) => (result.ok ? "ok" : result.error)

test("only those asked may answer, and paying takes two of them", async () => {
  const p = project({ pay: PAY }, PEOPLE)
  const e = await p.engine()
  const run = await start(e, "pay")
  assert.equal(error(await ask(e, run, "cam", "pay")), "not_yours")
  assert.equal(error(await ask(e, run, undefined, "reject")), "sign_in")
  assert.equal(error(await ask(e, run, "owner_agent", "reject")), "sign_in")
  assert.equal(error(await ask(e, run, "rule", "pay")), "sign_in")
  const first = await ask(e, run, "ana", "pay")
  assert.deepEqual(first.ok && first.data, { approved: 1, of: 2 })
  assert.equal(error(await ask(e, run, "ana", "pay")), "already_approved")
  assert.equal(readNeeds(p.root)[0]!.request.approvals!.length, 1)
  assert.equal(error(await ask(e, run, "ben", "pay")), "ok")
  const done = await finished(e, run)
  assert.equal(done.status, "succeeded")
  assert.deepEqual(done.nodes.paid!.output, { by: ["ana", "ben"], amount: 100 })
  assert.equal((done.nodes.approve!.output as { by: string }).by, "ben")
})

test("other values start the approvals again, and one no is enough", async () => {
  const p = project({ pay: PAY }, PEOPLE)
  const e = await p.engine()
  const run = await start(e, "pay")
  await ask(e, run, "ana", "pay", { amount: 90 })
  // Ben had the page open before Ana changed the amount.
  const other = await ask(e, run, "ben", "pay", { amount: 100 })
  assert.deepEqual(other.ok && other.data, { approved: 1, of: 2 })
  const { request } = readNeeds(p.root)[0]!
  assert.deepEqual([request.approvals!.map((a) => a.by), request.fields.amount!.default], [["ben"], 100])
  // The approvals are in the journal: another host goes on from them.
  await e.close()
  const again = await p.engine()
  assert.equal(error(await ask(again, run, "ana", "reject")), "ok")
  const done = await finished(again, run)
  assert.deepEqual([(done.nodes.approve!.output as { choice: string }).choice, done.nodes.paid!.status], ["reject", "skipped"])
})

test("who asked does not approve, and the run knows who started it", async () => {
  const p = project({
    pay: PAY,
    own: `version: 1\nnodes:\n  approve: { type: human, prompt: ok?, except: "{{ run.by }}" }\n`,
    both: `version: 1\ninputs: { who: { type: string, default: "" } }\nnodes:\n  approve: { type: human, prompt: ok?, except: "{{ inputs.who }}, {{ run.by }}" }\n`,
    plain: `version: 1\nnodes:\n  approve: { type: human, prompt: ok?, assignee: Zoe }\n`,
  }, PEOPLE)
  const e = await p.engine()
  assert.equal(error(await ask(e, await start(e, "pay", { asked_by: "Ana Ruiz" }), "ana", "reject")), "not_yours")
  const own = await e.apply({ type: "start", flow: "own", inputs: {}, by: "ben" })
  assert.ok(own.ok)
  assert.equal(error(await ask(e, own.run!, "ben", "approve")), "not_yours")
  assert.equal(error(await ask(e, own.run!, "cam", "approve")), "ok")
  // As the packs write it: the one who is named, and the one who typed it.
  for (const [by, who] of [["ben", "cam"], ["cam", "ben"]] as const) {
    const both = await e.apply({ type: "start", flow: "both", inputs: { who }, by })
    assert.equal(error(await ask(e, both.run!, "cam", "approve")), "not_yours")
    assert.equal(error(await ask(e, both.run!, "ben", "approve")), "not_yours")
    assert.equal(error(await ask(e, both.run!, "ana", "approve")), "ok")
  }
  assert.equal(error(await ask(e, await start(e, "both"), "cam", "approve")), "ok")
  // A name that nobody has does not open the question to everybody.
  assert.equal(error(await ask(e, await start(e, "plain"), undefined, "approve")), "sign_in")
})

test("the journal says who paused, resumed, cancelled and retried a run", async () => {
  const p = project({ pay: PAY }, PEOPLE)
  const e = await p.engine()
  const run = await start(e, "pay")
  for (const [type, by] of [["pause", "cam"], ["resume", "ana"], ["cancel", "ana"], ["retry", "ben"]] as const) assert.ok((await e.apply({ type, run, by })).ok, type)
  const kept = readEvents(p.root, run).filter((event) => /^run_(paused|resumed|finished|retried)$/.test(event.type)).map((event) => [event.type, event.data.by])
  assert.deepEqual(kept, [["run_paused", "cam"], ["run_resumed", "ana"], ["run_finished", "ana"], ["run_retried", "ben"]])
  await e.apply({ type: "cancel", run, by: "ana", note: "asked twice" })
  assert.equal((await finished(e, run)).error!.message, "cancelled by Ana Ruiz: asked twice")
})

test("without people a name is a label, and two people cannot be told apart", async () => {
  const p = project({ pay: PAY, plain: `version: 1\nnodes:\n  approve: { type: human, prompt: ok?, assignee: ana }\n` })
  const e = await p.engine()
  assert.equal(error(await ask(e, await start(e, "plain"), undefined, "approve")), "ok")
  const run = await start(e, "pay")
  assert.equal(error(await ask(e, run, undefined, "pay")), "no_people")
  assert.equal(error(await ask(e, run, undefined, "reject")), "ok")
  const warned = loadFlows(p.root, loadConfig(p.root).config).find((f) => f.name === "pay")!.problems
  assert.ok(warned.some((w) => w.severity === "warning" && w.path === "nodes.approve.options.0.approvals"))
})

test("a conversation is for the person asked, also while the agent answers", async () => {
  const p = project({ talk: `version: 1\nnodes:\n  c: { type: chat, provider: fake, prompt: talk, assignee: ana, options: [ok] }\n` }, PEOPLE)
  const e = await p.engine()
  p.fake.script = () => "hang"
  const run = await start(e, "talk")
  const say = (by: string) => e.apply({ type: "say", run, node: "c", text: "hello", by })
  assert.equal(error(await say("ben")), "not_yours")
  assert.equal(error(await say("ana")), "ok")
  assert.equal(e.get(run)!.nodes.c!.chat![0]!.messages[0]!.who, "ana")
  await e.apply({ type: "cancel", run })
})

test("what a flow or the config gets wrong is said", () => {
  const p = project({
    f: `version: 1\nnodes:\n  a: { type: human, prompt: x, assignee: "ana, zoe", options: [{ id: go, label: Go, approvals: 3 }, no], due: 1d, on_due: go }\n`,
  }, `people:\n  ana: { name: "A, B", login: x }\n  ben: { login: x, admin: true }\n  owner: {}\n  Ben: {}\n`)
  const { config, problems } = loadConfig(p.root)
  assert.deepEqual(problems.map((x) => x.path).sort(), ["people.Ben", "people.ana", "people.ben.admin", "people.ben.login", "people.owner"])
  const found = loadFlows(p.root, config)[0]!.problems.map((x) => `${x.severity} ${x.path}`)
  assert.deepEqual(found.sort(), ["error nodes.a.on_due", "warning nodes.a.assignee", "warning nodes.a.options.0.approvals"])
})

test("a name that nobody has lets nobody in but those who manage", async () => {
  const flow = (who: string) => `version: 1\nnodes:\n  approve: { type: human, prompt: ok?, ${who} }\n`
  const p = project({ typo: flow("assignee: finnance"), given: flow("assignee: '{{ inputs.who }}'").replace("nodes:", "inputs: { who: string }\nnodes:"), alone: flow("assignee: sales, except: cam"), nobody: flow("assignee: sales, except: 'cam, ben'") }, PEOPLE)
  const warned = loadFlows(p.root, loadConfig(p.root).config).find((f) => f.name === "typo")!.problems
  assert.match(warned[0]!.message, /only those with `manage: true` may answer/)
  const e = await p.engine()
  for (const [name, inputs] of [["typo", {}], ["given", { who: "finnance" }], ["alone", {}]] as const) {
    const run = await start(e, name, inputs)
    assert.equal(error(await ask(e, run, "ana", "approve")), "not_yours", name)
    assert.equal(error(await ask(e, run, "cam", "approve")), "not_yours", name)
    assert.equal(error(await ask(e, run, "ben", "approve")), "ok", name)
  }
  // Nobody named is not everybody asked.
  const empty = await start(e, "given", { who: "" })
  assert.equal(error(await ask(e, empty, "cam", "approve")), "not_yours")
  assert.equal(error(await ask(e, empty, "ben", "approve")), "ok")
  const free = await start(e, "given", { who: "anyone" })
  assert.equal(error(await ask(e, free, "cam", "approve")), "ok")
  const shut = await ask(e, await start(e, "nobody"), "ben", "approve")
  assert.match(shut.ok ? "" : shut.message, /nobody may answer this: it is for "sales", not for "cam, ben"/)
})

test("a key opens the page as its person, who changes only what they may", async () => {
  const p = project({ pay: PAY }, PEOPLE)
  const e = await p.engine()
  const run = await start(e, "pay")
  const [ana, ben, cam] = ["ana", "ben", "cam"].map((id) => makePersonKey(p.root, id)) as [string, string, string]
  assert.ok(!readFileSync(join(p.root, ".flows/state/people.json"), "utf8").includes(ana))
  const web = await serve(p.root)
  const as = (token: string) => ({ port: web.port, token })
  assert.deepEqual((await call(as(ana), "/api/flow/info")).json.me, { id: "ana", manage: false })
  const info = (await call(web, "/api/flow/info")).json
  assert.deepEqual([info.me, info.people.ben], [{ id: null, manage: true }, { groups: ["Finance", "managers"] }])
  const decide = (token: string, choice: string, click = choice) =>
    call(as(token), "/api/flow/gesture", { method: "POST", body: { gesture: { type: "decide", run, node: "approve", choice, by: "ben" }, click_id: click } })
  // No host runs: the refusal comes from the page's own server.
  const no = await decide(cam, "pay")
  assert.deepEqual([no.status, no.json.error], [403, "not_yours"])
  assert.equal((await decide(web.token, "pay", "x")).json.error, "sign_in")
  assert.equal((await decide(ana, "pay")).status, 200, "the same click of another person is another answer")
  const forget = (token: string) => call(as(token), "/api/flow/gesture", { method: "POST", body: { gesture: { type: "forget", id: "a-1", plan: "0".repeat(64) } } })
  assert.equal((await forget(ana)).json.error, "not_a_manager")
  assert.notEqual((await forget(ben)).json.error, "not_a_manager")
  const put = (token: string) => call(as(token), "/api/flow/flows/new", { method: "PUT", body: { source: "version: 1\nnodes:\n  a: { type: set, values: { x: 1 } }\n" } })
  assert.equal((await put(ana)).json.error, "not_a_manager")
  assert.equal((await put(ben)).status, 200)
  dropPersonKey(p.root, "ana")
  assert.equal((await call(as(ana), "/api/flow/info")).status, 401)
  p.write(".flows/config.yaml", "version: 1\npeople: { ana: {} }\n")
  assert.equal((await call(as(ben), "/api/flow/info")).status, 401, "taken out of the config")
  assert.equal(personOfKey(p.root, { ana: { groups: [] } }, ben), undefined)
})

test("a phone keeps such a question for the desk", async () => {
  const p = project({ pay: PAY, open: `version: 1\nnodes:\n  approve: { type: human, prompt: ok? }\n` }, PEOPLE)
  const e = await p.engine()
  await start(e, "pay")
  await start(e, "open")
  assert.deepEqual(questions(p.root).map((q) => [q.flow, !!q.desk]).sort(), [["open", false], ["pay", true]])
})

test("the command line answers as the person whose key it is given", (t) => {
  const p = cliProject(t, { pay: PAY })
  p.write(".flows/config.yaml", `version: 1\n${PEOPLE}`)
  assert.equal(p.cli(["run", "pay"]).code, 3)
  const key = (id: string) => /OPENFLOW_KEY=(\S+)/.exec(p.cli(["people", "key", id]).out)![1]!
  const [ana, ben, cam] = [key("ana"), key("ben"), key("cam")]
  assert.match(p.cli(["people"]).out, /ana {2}Ana Ruiz {2}finance {2}key made[\s\S]*does not know who you are/)
  assert.match(p.cli(["people"], { OPENFLOW_KEY: ana }).out, /you are ana/)
  assert.match(p.cli(["people"], { OPENFLOW_KEY: "wrong" }).err, /nobody's/)
  assert.match(p.cli(["needs", "--mine"], { OPENFLOW_KEY: ana }).out, /for finance/)
  assert.match(p.cli(["needs", "--mine"], { OPENFLOW_KEY: cam }).out, /nothing waits/)
  assert.match(p.cli(["decide", "last", "pay"]).err, /does not know who you are|has to know who you are/)
  assert.match(p.cli(["decide", "last", "pay"], { OPENFLOW_KEY: cam }).err, /cam may not answer/)
  const first = p.cli(["decide", "last", "pay"], { OPENFLOW_KEY: ana })
  assert.equal(first.code, 3, first.out + first.err)
  assert.match(first.out, /approve: ana chose pay, and more people have to/)
  assert.match(p.cli(["needs"]).out, /Pay: 1 of 2, by Ana Ruiz/)
  assert.match(p.cli(["needs", "--mine"], { OPENFLOW_KEY: ana }).out, /nothing waits/)
  const second = p.cli(["decide", "last", "pay"], { OPENFLOW_KEY: ben })
  assert.equal(second.code, 0, second.out + second.err)
  assert.match(second.out, /by ana, ben/)
})
