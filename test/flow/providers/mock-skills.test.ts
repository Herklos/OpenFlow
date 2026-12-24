import assert from "node:assert/strict"
import { test } from "node:test"
import { createProviders, listSkills, skillText } from "../../../src/flow/providers/index.ts"
import { flows, never, request, tempRoot } from "./helpers.ts"

const mock = (root: string, script?: string) => createProviders(flows({ m: { type: "mock", ...(script ? { script } : {}) } }), { root }).get("m")!

test("mock consumes scripted steps in order by first match", async (t) => {
  const root = tempRoot(t, {
    "s.json": JSON.stringify([
      { match: "review", reply: { verdict: "reject" } },
      { match: "review", reply: "second" },
      { match: "hello", reply: "by prompt" },
      { match: "boom", fail: { kind: "provider", code: "quota" } },
    ]),
  })
  const p = mock(root, "s.json")
  const say = async (node: string) => (await p.run(request(root, { node }), () => {}, never)).text
  assert.equal(await say("review"), '{"verdict":"reject"}')
  assert.equal(await say("build"), "by prompt")
  assert.equal(await say("review"), "second")
  await assert.rejects(say("boom"), { code: "quota", kind: "provider" })
  assert.equal(await say("review"), "mock reply for review (visit 1)")
})

test("mock answers an output contract with a minimal valid object", async (t) => {
  const root = tempRoot(t)
  const schema = { type: "object", required: ["verdict", "count"], properties: { verdict: { type: "string", enum: ["accept", "reject"] }, count: { type: "number" } } }
  const prompt = `Review {this}.\nReply with JSON matching this schema:\n${JSON.stringify(schema)}\nThanks.`
  const events: string[] = []
  const out = await mock(root).run(request(root, { prompt }), (e) => events.push(e.kind), never)
  assert.deepEqual(JSON.parse(out.text), { verdict: "accept", count: 0 })
  assert.deepEqual(events, ["text"])
  assert.match(out.session!, /^mock-/)
})

test("mock reads the engine's contract wording", async (t) => {
  const prompt = 'Do it.\n\n## Output\n\nEnd your reply with one JSON value that matches this schema:\n\n```json\n{ "type": "object" }\n```'
  assert.equal((await mock(tempRoot(t)).run(request("/", { prompt }), () => {}, never)).text, "{}")
})

test("mock delay stops on abort", async (t) => {
  const root = tempRoot(t, { "s.json": '[{"delay_ms": 60000}]' })
  const stop = new AbortController()
  const running = mock(root, "s.json").run(request(root), () => {}, stop.signal)
  setTimeout(() => stop.abort(), 20)
  await assert.rejects(running, { code: "cancelled" })
})

test("skills come from .flows first, without frontmatter", (t) => {
  const root = tempRoot(t, {
    ".flows/skills/build/SKILL.md": "---\nname: build\n---\nBuild it.\n",
    ".opencode/skills/build/SKILL.md": "other",
    ".opencode/skills/review/SKILL.md": "---\r\nname: review\r\n---\r\nReview it.",
    ".opencode/skills/notaskill/x.md": "x",
  })
  assert.equal(skillText(root, "build"), "Build it.")
  assert.equal(skillText(root, "review"), "Review it.")
  assert.equal(skillText(root, "missing"), undefined)
  assert.deepEqual(listSkills(root), ["build", "review"])
  for (const name of ["../x", "a/b", "..", "", ".hidden", "a..b"]) assert.throws(() => skillText(root, name), /invalid skill name/)
})
