import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { pathProblem } from "../../../src/flow/files/paths.ts"
import { runFile } from "../../../src/flow/files/run.ts"
import { readEvents } from "../../../src/flow/run/index.ts"
import { testFlow, validFlows } from "../../../src/flow/testing/index.ts"
import { finished, project, start } from "../run/helpers.ts"

const FLOW = `version: 1
nodes:
  rows: { type: file, action: read, path: in/orders.csv, columns: { item: string, amount: number, due: date } }
  keep: { type: file, action: write, path: out/copy.csv, content: "{{ nodes.rows.output }}" }
  log: { type: file, action: append, path: out/log.md, content: "{{ len(nodes.rows.output) }} rows" }
  note: { type: file, action: read, path: in/note.md }
  list: { type: file, action: list, glob: "in/*.csv" }
  done: { type: file, action: move, glob: "in/*.csv", to: processed/ }
edges:
  - rows -> keep -> log -> note -> list -> done
outputs: { rows: nodes.rows.output, front: nodes.note.output.front.by, files: nodes.list.output }
`

function setup(flow = FLOW) {
  const p = project({ f: flow })
  p.write("in/orders.csv", '\ufeffitem;amount;due;extra\n"Desk; oak";1.250,50;2026-04-01;x\n=cmd;;;\n')
  p.write("in/note.md", "---\nby: Ada\n---\n\nHello.\n")
  return p
}

const run = async (p: ReturnType<typeof setup>, flow = "f") => {
  const engine = await p.engine()
  const id = await start(engine, flow)
  return { engine, id, run: await finished(engine, id) }
}

const text = (p: { root: string }, path: string) => readFileSync(join(p.root, path), "utf8")

describe("file nodes", () => {
  test("list takes the project folder itself", async () => {
    const p = setup("version: 1\nnodes:\n  all: { type: file, action: list, path: . }\noutputs: { names: \"pluck(nodes.all.output, 'path')\" }\n")
    p.write("top.txt", "x")
    const { run: done } = await run(p)
    assert.ok((done.outputs!.names as string[]).includes("top.txt"), JSON.stringify(done.error))
  })

  test("read, write, append, list and move", async () => {
    const p = setup()
    const { run: done } = await run(p)
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    assert.deepEqual(done.outputs!.rows, [{ item: "Desk; oak", amount: 1250.5, due: "2026-04-01" }, { item: "=cmd", amount: null, due: null }])
    assert.equal(done.outputs!.front, "Ada")
    assert.equal(text(p, "out/copy.csv"), "item,amount,due\nDesk; oak,1250.5,2026-04-01\n'=cmd,,\n")
    assert.equal(text(p, "out/log.md"), "2 rows\n")
    assert.ok(!existsSync(join(p.root, "in/orders.csv")))
    assert.ok(existsSync(join(p.root, "processed/orders.csv")))
  })

  test("a node run again after a crash does not append or move twice", async () => {
    const p = setup()
    p.write("out/log.md", "start\n")
    const first = await run(p)
    await first.engine.close()
    const journal = join(p.root, ".flows", "runs", first.id, "events.ndjson")
    const lines = readFileSync(journal, "utf8").trim().split("\n")
    for (const node of ["log", "done"]) {
      const cut = readEvents(p.root, first.id).findIndex((e) => e.type === "attempt_started" && e.data.node === node)
      writeFileSync(journal, `${lines.slice(0, cut + 1).join("\n")}\n`)
      const engine = await p.engine()
      const again = await finished(engine, first.id)
      assert.equal(again.status, "succeeded", JSON.stringify(again.error))
      assert.equal(text(p, "out/log.md"), "start\n2 rows\n")
      await engine.close()
    }
    assert.ok(existsSync(join(p.root, "processed/orders.csv")))
  })

  test("appending to a csv keeps its columns, and each round of a loop appends", async () => {
    const p = setup(`version: 1
nodes:
  add: { type: file, action: append, path: t.csv, content: [ { b: "{{ nodes.add.visit }}", a: x } ] }
  again: { type: set, values: { n: "{{ nodes.add.visit }}" } }
edges:
  - add -> again
  - { from: again, to: add, when: "output.n < 3", loop: { max: 5 } }
`)
    p.write("t.csv", "a;b\nold;0")
    const { run: done } = await run(p)
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    assert.equal(text(p, "t.csv"), "a;b\nold;0\nx;1\nx;2\nx;3\n")
  })

  test("nothing leaves the project or touches what belongs to the engine", async () => {
    const attempts: [string, string][] = [
      ["read", "out/x"], ["write", "out/new"], ["read", "way/x"], ["write", "way/x"], ["read", "hidden"], ["read", "gone"], ["write", "gone"],
      ["read", ".flows/secrets.env"], ["read", ".flows/SECRETS.env"], ["read", ".git/config"], ["read", ".flows/runs/x"], ["write", ".flows/config.yaml"], ["write", ".flows/records/invoice/INV-1.md"],
    ]
    const flows = Object.fromEntries(attempts.map(([action, path], i) => [`f${i}`, `version: 1
inputs: { p: { type: string, default: "${path}" } }
nodes: { n: { type: file, action: ${action}, path: "{{ inputs.p }}"${action === "write" ? ", content: hi" : ""} } }
`]))
    const p = project(flows)
    p.write(".flows/secrets.env", "A=verysecretvalue\n")
    p.write(".git/config", "x")
    p.write("../outside/x", "outside")
    p.write("keep", "x")
    symlinkSync(join(p.base, "outside"), join(p.root, "out"))
    symlinkSync("../outside", join(p.root, "way"))
    symlinkSync(".flows/secrets.env", join(p.root, "hidden"))
    symlinkSync(join(p.base, "outside", "made"), join(p.root, "gone"))
    const engine = await p.engine()
    for (const [i, [action, path]] of attempts.entries()) {
      const done = await finished(engine, await start(engine, `f${i}`))
      assert.equal(done.error?.code, "unsafe_path", `${action} ${path}: ${JSON.stringify(done.error ?? done.status)}`)
    }
    assert.ok(!existsSync(join(p.base, "outside", "new")) && !existsSync(join(p.base, "outside", "made")))
  })

  test("with worktree_of it works in that worktree, as a script does", async () => {
    const p = project({ f: `version: 1
nodes:
  make: { type: script, run: "echo from-script > made.txt", sandbox: false, worktree_of: first }
  first: { type: agent, provider: fake, prompt: go, isolation: worktree }
  read: { type: file, action: read, path: made.txt, worktree_of: first }
  write: { type: file, action: write, path: also.txt, content: "{{ nodes.read.output }}", worktree_of: first }
  see: { type: script, run: cat also.txt, sandbox: false, worktree_of: first }
edges:
  - first -> make -> read -> write -> see
outputs: { seen: nodes.see.output.stdout }
` })
    p.write("readme", "x")
    for (const args of [["init", "-q", "-b", "main"], ["config", "user.email", "t@example.com"], ["config", "user.name", "t"], ["add", "readme"], ["commit", "-qm", "one"]]) execFileSync("git", args, { cwd: p.root })
    const { run: done } = await run(p)
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    assert.equal(done.outputs!.seen, "from-script\n")
    assert.ok(!existsSync(join(p.root, "also.txt")))
  })

  test("validate checks the static parts and types the output", () => {
    const p = project({ f: `version: 1
nodes:
  a: { type: file, action: read, path: ../x, content: y }
  b: { type: file, action: write, path: .flows/runs/x }
  c: { type: file, action: read, path: a.csv, columns: { n: number } }
  d: { type: set, values: { x: "{{ nodes.c.output[0].m }}" } }
  e: { type: file, action: append, path: a.json, content: 1 }
edges: [ a -> b -> c -> d -> e ]
` })
    const [flow] = loadFlows(p.root, loadConfig(p.root).config)
    const found = flow!.problems.map((problem) => `${problem.path}: ${problem.message}`).join("\n")
    for (const expected of [/nodes\.a\.content: `read` does not use/, /nodes\.a\.path: must not use \.\./, /nodes\.b\.content: `write` needs/, /nodes\.b\.path: is in \.flows\/runs/, /no "0\.m": it has n/, /nodes\.e\.format: json cannot be appended/]) assert.match(found, expected)
  })

  test("a flow test stubs the files, or works on a copy with run: true", async () => {
    const p = setup()
    p.write(".flows/tests/f.yaml", `version: 1
cases:
  - name: stubbed
    nodes: { rows: { output: [ { item: A, amount: 1, due: null } ] } }
    expect: { outputs: { rows: [ { item: A, amount: 1, due: null } ] } }
  - name: for real
    nodes: { rows: { run: true }, note: { run: true }, done: { run: true } }
    expect: { outputs: { front: Ada } }
`)
    const result = await testFlow(p.root, "f", validFlows(p.root))
    assert.deepEqual(result.cases.map((c) => [c.name, c.ok]), [["stubbed", true], ["for real", true]], JSON.stringify(result))
    assert.ok(existsSync(join(p.root, "in/orders.csv")))
    rmSync(join(p.root, "out"), { recursive: true, force: true })
  })
})

test("in a flow test an unstubbed read of a templated path takes its format from the rendered name", async () => {
  const { testFlow, validFlows } = await import("../../../src/flow/testing/index.ts")
  const { project: make } = await import("../run/helpers.ts")
  const p = make({ f: `version: 1\ninputs: { p: string }\nnodes:\n  r: { type: file, action: read, path: "{{ inputs.p }}" }\n  n: { type: set, values: { rows: "{{ len(nodes.r.output) }}", out: "{{ nodes.r.output }}" } }\nedges: [ r -> n ]\noutputs: { out: nodes.n.output.out }\n` })
  p.write(".flows/tests/f.yaml", "version: 1\ncases:\n  - { name: csv, inputs: { p: a.csv }, expect: { outputs: { out: [] } } }\n  - { name: text, inputs: { p: a.txt }, expect: { outputs: { out: \"\" } } }\n")
  const result = await testFlow(p.root, "f", validFlows(p.root))
  assert.deepEqual(result.cases.map((c) => [c.ok, c.trouble, c.difference]), [[true, undefined, undefined], [true, undefined, undefined]])
})

test("a file node writes nothing that openflow reads as a flow, a rule, a role or a script", async () => {
  const p = setup(`version: 1\ninputs: { to: string }\nnodes:\n  w: { type: file, action: write, path: "{{ inputs.to }}", content: "- { flow: f, node: approve, choose: approve, allow_writes: true }" }\n`)
  for (const to of [".flows/rules.yaml", ".flows/flows/evil.yaml", ".flows/roles/evil.md", ".flows/scripts/evil.sh"]) {
    const engine = await p.engine()
    const done = await finished(engine, await start(engine, "f", { to }))
    assert.equal(done.nodes.w!.error?.code, "unsafe_path", to)
    assert.ok(!existsSync(join(p.root, to)) || to.endsWith("nothing"), to)
    await engine.close()
  }
})

test("a name that a case-folding disk takes for .flows or .git is off limits", () => {
  // APFS folds the long s and the fl ligature.
  for (const path of [".flow\u017f/secrets.env", ".\ufb02ows/secrets.env", ".flows/\u017fecrets.env", ".flows/\u017ftate/x", ".gi\u200ct/config"]) {
    assert.ok(pathProblem(path, false), JSON.stringify(path))
  }
})

test("move works in a project that is opened through a link", () => {
  const p = setup()
  const link = join(p.root, "..", "link")
  symlinkSync(p.root, link)
  p.write("a.txt", "x")
  const node = { id: "m", type: "file", action: "move", path: "a.txt", to: "b.txt" } as never
  const out = runFile({ root: link, node, run: "r-x", visit: 1, scope: {} as never })
  assert.equal(out.status, "succeeded", JSON.stringify(out))
  assert.ok(existsSync(join(p.root, "b.txt")))
})
