// `access: read`.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { readable } from "../../../src/flow/run/exec/access.ts"
import type { AgentRequest } from "../../../src/flow/types.ts"
import { agent, finished, project, start } from "./helpers.ts"

const FLOW = `version: 1\nnodes: { look: ${agent("access: read, retry: 2")} }\n`

function repo(flow = FLOW) {
  const p = project({ f: flow })
  const git = (...args: string[]) => execFileSync("git", args, { cwd: p.root, encoding: "utf8" }).trim()
  p.write("kept.txt", "one\n")
  p.write(".gitignore", "ignored.txt\n")
  git("init", "-q", "-b", "main")
  git("config", "user.name", "t")
  git("config", "user.email", "t@example.com")
  git("config", "commit.gpgsign", "false")
  git("add", "-A")
  git("commit", "-qm", "start")
  // Changes that were there before must not count.
  p.write("kept.txt", "edited\n")
  p.write("new.txt", "untracked\n")
  return { ...p, git }
}

async function ran(p: ReturnType<typeof repo>, act: (request: AgentRequest) => void) {
  p.fake.script = (request) => {
    act(request)
    return "ok"
  }
  const e = await p.engine()
  return finished(e, await start(e, "f"))
}

test("a read node succeeds in a dirty checkout it leaves alone, ignored files aside", async () => {
  const p = repo()
  const run = await ran(p, (r) => writeFileSync(join(r.cwd, "ignored.txt"), "x"))
  assert.equal(run.status, "succeeded")
  assert.equal(p.fake.calls[0]!.readonly, true)
})

test("a read node that changes files fails once with wrote_files, naming them, and nothing is reverted", async () => {
  const p = repo()
  const run = await ran(p, (r) => {
    writeFileSync(join(r.cwd, "kept.txt"), "again\n")
    writeFileSync(join(r.cwd, "new.txt"), "changed\n")
    writeFileSync(join(r.cwd, "made.txt"), "x")
  })
  assert.equal(run.status, "failed")
  assert.equal(run.error!.code, "wrote_files")
  assert.match(run.error!.message, /kept\.txt, made\.txt, new\.txt \(this checkout is shared/)
  assert.equal(p.fake.calls.length, 1)
  assert.equal(p.git("status", "--porcelain", "kept.txt"), "M kept.txt")
})

test("the log of OpenBoard in the same project is not a change; its other files are", async () => {
  const quiet = repo()
  assert.equal((await ran(quiet, () => { quiet.write(".board/log/events.ndjson", "{}"); quiet.write(".board/log/plugin-sandbox.json", "{}") })).status, "succeeded")
  const card = repo()
  assert.match((await ran(card, () => card.write(".board/config.yaml", "x"))).error!.message, /\.board\/config\.yaml/)
})

test("a refused answer can be accepted, which asks no model again; nothing else can", async () => {
  const p = repo(`version: 1\nnodes:\n  look: ${agent("access: read")}\n  after: { type: set, values: { got: "{{ nodes.look.output.text }}" } }\nedges: [ look -> after ]\noutputs: { got: nodes.after.output.got }\n`)
  p.fake.script = (r) => { writeFileSync(join(r.cwd, "made.txt"), "x"); return "the answer" }
  const e = await p.engine()
  const id = await start(e, "f")
  assert.equal((await finished(e, id)).status, "failed")
  assert.ok((await e.apply({ type: "retry", run: id, accept: true })).ok)
  const done = await finished(e, id)
  assert.equal(done.status, "succeeded")
  assert.deepEqual(done.outputs, { got: "the answer" })
  assert.equal(p.fake.calls.length, 1)
  const again = await e.apply({ type: "retry", run: id, node: "after", accept: true })
  assert.ok(!again.ok)
  assert.equal(again.error, "nothing_to_accept")
  // A later retry without it asks again.
  p.fake.script = () => "another"
  assert.ok((await e.apply({ type: "retry", run: id, node: "look" })).ok)
  assert.deepEqual((await finished(e, id)).outputs, { got: "another" })
})

test("a commit counts, and so does a revert to HEAD", async () => {
  const committed = repo()
  const run = await ran(committed, () => committed.git("commit", "-qam", "sneaky"))
  assert.match(run.error!.message, /HEAD/)
  const reverted = repo()
  assert.match((await ran(reverted, () => reverted.git("checkout", "-q", "kept.txt"))).error!.message, /kept\.txt/)
})

test("outside git, access: read is refused before the agent runs", async () => {
  const p = project({ f: FLOW })
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.error!.code, "not_read_only")
  assert.match(run.error!.message, /needs a git repository/)
  assert.equal(p.fake.calls.length, 0)
})

test("access: none asks for an agent without tools, tells it so, and needs no git", async () => {
  const p = project({ f: `version: 1\nnodes: { look: ${agent("access: none")} }\n` })
  p.fake.script = () => "ok"
  const e = await p.engine()
  assert.equal((await finished(e, await start(e, "f"))).status, "succeeded")
  assert.equal(p.fake.calls[0]!.toolless, true)
  assert.equal(p.fake.calls[0]!.readonly, true)
  assert.match(p.fake.calls[0]!.prompt, /You have no tools here/)
})

test("access: none is refused beside what only tools can use", () => {
  const p = project({ f: `version: 1\nnodes: { look: ${agent("access: none, isolation: worktree")} }\n` })
  const [flow] = loadFlows(p.root, loadConfig(p.root).config)
  assert.deepEqual(flow!.problems.filter((x) => x.severity === "error").map((x) => x.path), ["nodes.look.access"])
})

const scope = (inputs: Record<string, unknown> = {}) => ({ inputs, nodes: {} }) as never

function files() {
  const p = project({ f: FLOW })
  for (const path of ["data/a.csv", "data/b.csv", "data/sub/c.csv", "data/report (1).txt", "other/d.txt", ".flows/secrets.env"]) {
    mkdirSync(dirname(join(p.root, path)), { recursive: true })
    p.write(path, "x")
  }
  symlinkSync("../other/d.txt", join(p.root, "data/link.csv"))
  symlinkSync("other", join(p.root, "linked"))
  return p
}

test("access.files names files, globs and folders; a link or a missing file is left out and said", () => {
  const { root } = files()
  const { reads, left } = readable(root, scope({ one: "other/d.txt", none: null }), ["data/*.csv", "data/report (1).txt", "{{ inputs.one }}", "{{ inputs.none }}", "data/{{ inputs.none }}", "linked/d.txt", "gone.txt", "linked/**", "data/**"])
  assert.deepEqual(reads, { files: ["data/a.csv", "data/b.csv", "data/report (1).txt", "other/d.txt"], folders: ["data"], shut: ["data/link.csv"] })
  assert.deepEqual(left, ["data/link.csv: it is a link", "linked/d.txt: it is reached through a link", "gone.txt: there is no such file", "linked/**: it is reached through a link"])
  assert.throws(() => readable(root, scope(), [".flows/{{ 'secrets.env' }}"]), /which no agent reads/)
})

test("a value in an entry is a name, never a pattern, and nothing leads out of the project", () => {
  const { root } = files()
  const open = readable(root, scope({ v: "**" }), ["{{ inputs.v }}", "data/{{ inputs.v }}", "{{ inputs.v }}/**"])
  assert.deepEqual(open.reads, { files: [], folders: [], shut: [] })
  for (const bad of ["../x", "data/../../x", "/etc/hostname"]) assert.throws(() => readable(root, scope({ v: bad }), ["{{ inputs.v }}"]), /inside the project|leave the project/, bad)
  assert.deepEqual(readable(root, scope({ v: join(root, "data/a.csv") }), ["{{ inputs.v }}"]).reads.files, ["data/a.csv"])
})

test("an agent with access.files gets the list, is told the names, and with nothing to read gets no tool", async () => {
  const p = files()
  const flow = `version: 1\ninputs: { at: { type: string, default: gone.txt } }\nnodes: { look: ${agent("access: { files: ['{{ inputs.at }}'] }")} }\n`
  p.write(".flows/flows/f.yaml", flow)
  p.fake.script = () => "ok"
  const e = await p.engine()
  await finished(e, await start(e, "f", { at: "data/a.csv" }))
  await finished(e, await start(e, "f"))
  const [some, none] = p.fake.calls
  assert.deepEqual(some!.reads, { files: ["data/a.csv"], folders: [], shut: [] })
  assert.equal(some!.readonly, true)
  assert.equal(some!.toolless, undefined)
  assert.match(some!.prompt, /nothing else[\s\S]*- data\/a\.csv/)
  assert.equal(none!.reads, undefined)
  assert.equal(none!.toolless, true)
  assert.match(none!.prompt, /You have no tools here/)
})

test("access.files is refused for a command provider, beside tools, and when it leads out", () => {
  const p = files()
  const errors = (node: string, config = "") => {
    p.write(".flows/flows/f.yaml", `version: 1\nnodes: { look: ${node} }\n`)
    const loaded = loadConfig(p.root).config
    if (config) loaded.providers[config] = { type: "command", command: ["x"], prompt: "stdin", result: "text", env: {}, sandbox: true }
    return loadFlows(p.root, loaded)[0]!.problems.filter((x) => x.severity === "error").map((x) => x.path)
  }
  const name = Object.keys(loadConfig(p.root).config.providers)[0]!
  assert.deepEqual(errors(agent("access: { files: [data/**] }")), [])
  assert.deepEqual(errors(agent("access: { files: [data/**] }"), name), ["nodes.look.access"])
  assert.deepEqual(errors(agent("access: { files: [../x, .flows/secrets.env] }")), ["nodes.look.access.files.0", "nodes.look.access.files.1"])
  assert.deepEqual(errors(agent("access: { files: [a], shell: true }")), ["nodes.look.access.shell"])
  assert.deepEqual(errors(agent("access: { files: data }")), ["nodes.look.access.files"])
  assert.deepEqual(errors(agent("access: { files: [a] }, isolation: worktree")), ["nodes.look.access"])
})
