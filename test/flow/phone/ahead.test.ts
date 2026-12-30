// "What this sets off" may say too much, never too little.
import assert from "node:assert/strict"
import { test } from "node:test"
import { start } from "../run/helpers.ts"
import { setup } from "./helpers.ts"

const SEND = 'send: { type: http, url: "http://127.0.0.1:9/x", method: POST }'

async function ahead(nodes: string, edges: string, choice?: string, more: { rules?: string; flows?: Record<string, string>; /** The desk answers this one first. */ first?: { node: string; choice: string } } = {}) {
  const s = await setup({ f: `version: 1\nnodes:\n${nodes.split("\n").map((l) => `  ${l}`).join("\n")}\nedges: ${edges}\n`, ...more.flows })
  if (more.rules) s.write(".flows/rules.yaml", more.rules)
  s.write("mock.json", JSON.stringify([{ reply: "one" }, { reply: "two" }]))
  s.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock, script: mock.json } }\n")
  const { cookie } = await s.pair()
  const { engine } = await s.up()
  const run = await start(engine, "f")
  await engine.idle(run)
  if (more.first) {
    await engine.apply({ type: "decide", run, ...more.first, by: "you" })
    await engine.idle(run)
  }
  const [q] = (await s.call("/api/questions", { cookie })).json.questions
  const { json, status } = await s.call("/api/answer/begin", { cookie, body: { question: q.id, choice: choice ?? q.options[0].id } })
  assert.equal(status, 200, JSON.stringify(json))
  return { effect: json.effect, then: json.then }
}

test("a proposal that is picked", async () => {
  assert.match((await ahead(`draft: { type: agent, provider: fake, prompt: Draft, proposals: { count: 2, pick: person } }\n${SEND}`, "[draft -> send]")).effect, /"send", which writes/)
})

test("a loop back to a write", async () => {
  const nodes = `prep: { type: set, values: { a: 1 } }\n${SEND}\nask: { type: human, prompt: "Again?", options: [again, stop] }\ntidy: { type: set, values: { b: 1 } }`
  const edges = `[prep -> send, { from: send, to: ask, on: always }, { from: ask, to: tidy, when: "output.choice == 'again'" }, { from: tidy, to: send, loop: 3 }]`
  assert.match((await ahead(nodes, edges)).effect, /"send"/)
  assert.deepEqual(await ahead(nodes, edges, "stop"), { effect: undefined, then: undefined })
})

test("one question of a list", async () => {
  assert.match((await ahead(`ask: { type: human, prompt: "Pay {{ item }}?", options: [pay, no], for_each: { items: "['a']" } }\n${SEND}`, `[{ from: ask, to: send, when: "output[0].choice == 'pay'" }]`)).effect, /"send"/)
})

test("a program is named, since nobody can tell what it sends", async () => {
  const { effect, then } = await ahead(`ask: { type: human, prompt: "Pay?", options: [pay, no] }\npublish: { type: script, run: "true" }`, "[ask -> publish]")
  assert.equal(effect, undefined)
  assert.match(then, /"publish".*cannot tell/)
})

test("nothing past the next person is said", async () => {
  assert.deepEqual(await ahead(`ask: { type: human, prompt: "Go on?" }\nnext: { type: human, prompt: "Send?" }\n${SEND}`, "[ask -> next -> send]"), { effect: undefined, then: undefined })
})

test("a question that no person may get does not end the look", async () => {
  const ask = 'ask: { type: human, prompt: "Ok?", options: [yes, no] }'
  const two = 'two: { type: human, prompt: "Send?", options: [send, no] }'
  assert.match((await ahead(`${ask}\n${two}\n${SEND}`, "[ask -> two -> send]", "yes", { rules: "- { name: r, flow: f, node: two, choose: send, allow_writes: true }\n" })).effect, /"send"/, "a rule answers it")
  assert.match((await ahead(`${ask}\neach: { type: human, prompt: "Pay?", options: [pay, no], for_each: { items: "[]" } }\n${SEND}`, "[ask -> each -> send]")).effect, /"send"/, "a list may be empty")
  assert.match((await ahead(`${ask}\ntwo: { type: human, prompt: "Send?", options: [{ id: send, label: Send, when: "false" }] }\n${SEND}`, "[ask -> two, { from: two, to: send, on: always }]")).effect, /"send"/, "it may fail to open")
})

test("a flow that starts when this run ends is named", async () => {
  const g = `version: 1\ntriggers: [{ type: flow, flows: [f], on: succeeded }]\nnodes:\n  ${SEND}\nedges: []\n`
  assert.match((await ahead('ask: { type: human, prompt: "Ok?" }', "[]", undefined, { flows: { g } })).then, /can start "g"/)
  const files = `version: 1\ntriggers: [{ type: files, paths: ["out/*.txt"], on: added }]\nnodes:\n  ${SEND}\nedges: []\n`
  assert.match((await ahead('ask: { type: human, prompt: "Ok?" }\nw: { type: file, action: write, path: out/a.txt, content: a }', "[ask -> w]", undefined, { flows: { g: files } })).then, /can start "g"/)
  assert.equal((await ahead('ask: { type: human, prompt: "Ok?" }', "[]", undefined, { flows: { g: files } })).then, undefined)
})

test("an edge taken when a loop is used up", async () => {
  const nodes = `work: { type: human, prompt: "Work?", options: [go] }\nask: { type: human, prompt: "Good?", options: [yes, no] }\n${SEND}`
  const edges = `[work -> ask, { from: ask, to: work, when: "output.choice == 'no'", loop: 1 }, { from: ask, to: send, on: exhausted }]`
  assert.match((await ahead(nodes, edges, "no", { first: { node: "work", choice: "go" } })).effect, /"send"/)
})
