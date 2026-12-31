// The flows of the product pack that run a command for pictures, with real scripts and files. The agents are scripted.
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { project } from "../helpers.ts"

async function open(t: TestContext, replies: object[]) {
  const p = project(t)
  const run = async (code: number, ...args: string[]) => {
    const r = await p.start(...args)
    assert.equal(r.code, code, r.out + r.err)
    return r.out
  }
  await run(0, "init", "--pack", "product", "--provider", "mock")
  p.write("replies.json", JSON.stringify(replies))
  p.write(".flows/config.yaml", p.read(".flows/config.yaml").replace(/^( *)type: mock$/m, "$1type: mock\n$1script: replies.json"))
  const need = async () => {
    const [{ run: id, request }] = JSON.parse(await run(0, "needs", "--json")).needs
    return { ...request, run: id }
  }
  return { p, run, need }
}

const design = (name: string, page: string) => ({ name, idea: `idea of ${name}`, good: "small", bad: `weakness of ${name}`, page })

test("design-options shows the pictures of this round, and the second design is kept with its own page", async (t) => {
  const { p, run, need } = await open(t, [
    { reply: { designs: [design("A", "<p>a1</p>"), design("B", "<p>b1</p>"), design("C", "<p>c1</p>")] } },
  ])
  await run(0, "record", "new", "brief", "title=Export")
  await run(3, "run", "design-options", "brief=BRF-1", 'pictures=for page in "$PAGES"/*.html; do cp "$page" "$PROOF_DIR/$(basename "$page" .html).txt"; done')
  const first = await need()
  assert.deepEqual(first.shown.map((file: { name: string }) => file.name.split("/").at(-1)), ["design-1.txt", "design-2.txt", "design-3.txt"])
  p.write("replies.json", JSON.stringify([{ reply: { designs: [design("D", "<p>d2</p>"), design("E", "<p>e2</p>")] } }]))
  await run(3, "decide", first.run, "redo", "--note", "simpler")
  const second = await need()
  assert.deepEqual(second.shown.map((file: { name: string }) => file.name.split("/").slice(-3).join("/")), ["2/pictures/design-1.txt", "2/pictures/design-2.txt"])
  assert.ok(!second.options.some((option: { id: string }) => option.id === "third"), "there are two designs now")
  await run(0, "decide", second.run, "second")
  const brief = JSON.parse(await run(0, "record", "BRF-1", "--json"))
  const kept = String((brief.record ?? brief).fields.design)
  assert.match(kept, /^E: idea of E\nKnown weakness: weakness of E/)
  const page = kept.match(/Page: (\S+)/)![1]!
  assert.equal(p.read(page), "<p>e2</p>")
})

test("design-options gives the pages when the picture command fails", async (t) => {
  const { run, need } = await open(t, [{ reply: { designs: [design("A", "<p>a1</p>")] } }])
  await run(0, "record", "new", "brief", "title=Export")
  await run(3, "run", "design-options", "brief=BRF-1", "pictures=exit 4")
  const asked = await need()
  assert.match(asked.prompt, /could NOT be taken/)
  assert.match(asked.shown[0].name, /design-1\.html$/)
})

test("design-options gives the pages when the picture command leaves nothing, and says when there is one design", async (t) => {
  const { run, need } = await open(t, [{ reply: { designs: [design("A", "<p>a1</p>")] } }])
  await run(0, "record", "new", "brief", "title=Export")
  await run(3, "run", "design-options", "brief=BRF-1", "pictures=true")
  const asked = await need()
  assert.match(asked.prompt, /left NO pictures[^]*Only ONE design/)
  assert.match(asked.shown[0].name, /design-1\.html$/)
})

test("experience-walk files what counts, and the defect among it has a task that quotes it", async (t) => {
  const findings = [{ title: "The total is cut off", where: "list.txt", what: "Cannot read it", severity: "high", file_as: "defect" }, { title: "Two words for one thing", what: "Bill or invoice", file_as: "feedback" }]
  const { p, run, need } = await open(t, [{ reply: { findings } }])
  await run(3, "run", "experience-walk", 'walk=echo opened the list; echo x > "$PROOF_DIR/list.txt"')
  const asked = await need()
  assert.match(asked.prompt, /2 findings from 1 pictures/)
  assert.match(asked.shown[0].name, /list\.txt$/)
  await run(0, "decide", asked.run, "file")
  assert.match(p.read(".flows/records/task/TASK-1.md"), /title: .*Fix FBK-1, reported as “The total is cut off”[^]*> list\.txt: Cannot read it/)
  assert.match(p.read(".flows/records/feedback/FBK-1.md"), /task: "?TASK-1/)
  assert.ok(!existsSync(join(p.dir, ".flows/records/task/TASK-2.md")))
})
