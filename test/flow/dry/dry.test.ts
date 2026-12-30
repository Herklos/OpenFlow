// `openflow run --dry`: reads are made, nothing is sent, and the project stays as it was.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { test, type TestContext } from "node:test"
import type { DryReport } from "../../../src/flow/dry/types.ts"
import { bwrapArgs, sandboxUsable, seatbeltProfile } from "../../../src/sandbox.ts"
import { FAKE } from "../connect/helpers.ts"
import { MAIN, project } from "../cli/helpers.ts"

const boxed = sandboxUsable(process.platform, { network: "deny" })
const NOTE = "version: 1\nprefix: NOT\nstatuses: [open, sent]\nfields:\n  who: { type: string }\n  count: { type: number }\n"

/** Everything in the project, byte for byte. */
function tree(root: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else out[relative(root, path)] = readFileSync(path, "base64")
    }
  }
  walk(root)
  return out
}

async function place(t: TestContext, flows: Record<string, string>, more: { config?: string; mock?: object[] } = {}) {
  const asked: string[] = []
  const service = createServer((req, res) => {
    let body = ""
    req.on("data", (c) => { body += c })
    req.on("end", () => {
      asked.push(`${req.method} ${req.url} ${body}`.trim())
      res.setHeader("content-type", "application/json")
      res.end('{"name":"Ann"}')
    })
  })
  await new Promise<void>((done) => service.listen(0, "127.0.0.1", done))
  t.after(() => { service.closeAllConnections(); service.close() })
  const url = `http://127.0.0.1:${(service.address() as AddressInfo).port}`
  const p = project(t, Object.fromEntries(Object.entries(flows).map(([name, text]) => [name, text.replaceAll("$URL", url)])), more.mock)
  p.write(".flows/kinds/note.yaml", NOTE)
  if (more.config) p.write(".flows/config.yaml", more.config)
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "dry-temp-")))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  /** Not in this process's way: the service has to answer meanwhile. */
  const dry = (args: string[], env: Record<string, string> = {}) => new Promise<{ code: number | null; out: string; err: string; report: DryReport }>((done) => {
    const child = spawn(process.execPath, [MAIN, "run", ...args, "--dry", "--json"], { cwd: p.root, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TMPDIR: temp, ...env } })
    let out = "", err = ""
    child.stdout.on("data", (c) => { out += c })
    child.stderr.on("data", (c) => { err += c })
    child.on("close", (code) => {
      let report = {} as DryReport
      try { report = JSON.parse(out) } catch { /* the test says what came */ }
      done({ code, out, err, report })
    })
  })
  return { ...p, asked, dry, temp, url }
}

const MAIL = `version: 1
inputs: { text: { type: string, default: hello } }
nodes:
  who: { type: http, url: "$URL/people/7" }
  note: { type: record, action: create, kind: note, fields: { title: "To {{ nodes.who.output.body.name }}", who: "{{ nodes.who.output.body.name }}" } }
  ok: { type: human, prompt: "Send?", options: [{ id: send }, { id: stop, recommended: true }] }
  later: { type: wait, duration: 3d }
  send: { type: http, method: POST, url: "$URL/mail", body: { to: "{{ nodes.who.output.body.name }}", text: "{{ inputs.text }}" } }
  letter: { type: file, action: write, path: out/letter.txt, content: "{{ inputs.text }} {{ nodes.send.output.body.id }}" }
  done: { type: record, action: update, kind: note, record: "{{ nodes.note.output.id }}", fields: { status: sent } }
edges:
  - who -> note -> ok
  - { from: ok, to: later, when: "nodes.ok.output.choice == 'send'" }
  - later -> send -> letter -> done
`

test("reads are made, writes are listed, waits are passed, and the project is as it was", async (t) => {
  const p = await place(t, { mail: MAIL })
  p.write(".flows/records/note/NOT-1.md", "---\nid: NOT-1\ntitle: Old\nstatus: open\ncreated_at: 2026-01-01T00:00:00.000Z\nupdated_at: 2026-01-01T00:00:00.000Z\nupdated_by: owner\n---\n")
  const before = tree(p.root)
  const { code, report, err } = await p.dry(["mail", "--answer", "ok=send", "--answer", 'send={"id": 42}'])
  assert.equal(code, 0, err)
  assert.deepEqual(p.asked, ["GET /people/7"])
  assert.deepEqual(report.sent, [{ node: "send", what: `POST ${p.url}/mail`, body: { to: "Ann", text: "hello" } }])
  assert.deepEqual(report.records.map((r) => [r.id, r.change, r.fields.status, r.fields.who]), [["NOT-2", "create", { to: "sent" }, { to: "Ann" }]])
  assert.deepEqual(report.files, [{ path: join("out", "letter.txt"), change: "create" }])
  assert.equal(report.waits[0]!.node, "later")
  assert.deepEqual(report.chosen.map((c) => [c.node, c.choice, c.given]), [["ok", "send", true]])
  assert.deepEqual(tree(p.root), before)
  assert.deepEqual(readdirSync(p.temp), [], "the copy is removed")
})

test("with nobody to ask the recommended answer is taken and said, in words", async (t) => {
  const p = await place(t, { mail: MAIL })
  const { report } = await p.dry(["mail"])
  assert.deepEqual([report.status, report.sent, report.chosen[0]!.choice, report.chosen[0]!.given], ["succeeded", [], "stop", false])
  const said = p.cli(["run", "mail", "--dry", "--answer", "who=x"]).out
  assert.match(said, /dry run of mail: it ran to its end\. Nothing was sent and the project is unchanged\./)
  assert.match(said, /ok: stop \(nobody was asked; try --answer ok=send\)/)
  assert.match(said, /who: its answer was given/)
})

test("an answer for a step or a choice that is not there is refused before anything runs", async (t) => {
  const p = await place(t, { mail: MAIL })
  assert.match(p.cli(["run", "mail", "--dry", "--answer", "sent=1"]).err, /no step "sent".*did you mean.*send/i)
  assert.match(p.cli(["run", "mail", "--dry", "--answer", "ok=maybe"]).err, /choose one of send, stop/)
  assert.match(p.cli(["run", "mail", "--answer", "ok=send"]).err, /--answer goes with --dry/)
  assert.match(p.cli(["run", "mail", "--dry", "--detach"]).err, /do not go together/)
  assert.deepEqual(p.asked, [])
})

test("steps of the same name in two called flows are answered apart, by the path the output prints", async (t) => {
  const low = (options: string) => `version: 1\nnodes:\n  approve: { type: human, prompt: "Go?", options: [${options}] }\noutputs: { said: nodes.approve.output.choice }\n`
  const p = await place(t, {
    top: "version: 1\nnodes:\n  spec: { type: flow, flow: a }\n  build: { type: flow, flow: b }\nedges: [ spec -> build ]\noutputs: { a: nodes.spec.output.said, b: nodes.build.output.said }\n",
    a: low("{ id: accept, recommended: true }, { id: change }"), b: low("{ id: merge, recommended: true }, { id: drop }, { id: change }"),
  })
  const { report, err } = await p.dry(["top", "--answer", "spec/approve=change", "--answer", "build/approve=drop"])
  assert.equal(report.status, "succeeded", err)
  assert.deepEqual(report.outputs, { a: "change", b: "drop" })
  assert.deepEqual(report.chosen.map((c) => [c.node, c.choice, c.given]), [["spec/approve", "change", true], ["build/approve", "drop", true]])
  assert.deepEqual((await p.dry(["top", "--answer", "approve=change"])).report.outputs, { a: "change", b: "change" })
  assert.deepEqual((await p.dry(["top", "--answer", "approve=merge", "--answer", "spec/approve=change"])).report.outputs, { a: "change", b: "merge" })
  const unclear = await p.dry(["top", "--answer", "approve=drop"])
  assert.equal(unclear.code, 1)
  assert.match(unclear.err, /it names spec\/approve and build\/approve, and "drop" is no choice of spec\/approve \(accept, change\)\. Name one step: --answer build\/approve=/)
  assert.match((await p.dry(["top", "--answer", "spec.approve=change"])).err, /no step "spec\.approve" in .*spec\/approve/)
})

test("a script writes only in the copy and reaches no network; one without a sandbox is not run", { skip: !boxed && "sandbox not usable" }, async (t) => {
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "dry-out-")))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  const p = await place(t, { work: `version: 1
nodes:
  here: { type: script, run: "echo x > made.txt && echo y > \\"$TMPDIR/t\\" && echo ok" }
  away: { type: script, run: "touch '${outside}/a' || echo refused" }
  net: { type: script, shell: node, run: "fetch('$URL/x', { method: 'POST' }).then(() => console.log('reached'), () => console.log('cut off'))" }
  raw: { type: script, sandbox: false, run: "touch '${outside}/b'" }
  end: { type: set, values: { away: "{{ nodes.away.output.stdout }}", net: "{{ nodes.net.output.stdout }}" } }
edges: [ here -> away -> net -> raw -> end ]
outputs: { away: nodes.end.output.away, net: nodes.end.output.net }
` })
  // The project itself is outside too, also by its own path.
  p.write(".flows/flows/own.yaml", `version: 1\nnodes:\n  a: { type: script, run: "echo x > '${realpathSync(p.root)}/forged' || echo refused" }\n`)
  const { report, err } = await p.dry(["work"])
  assert.equal(report.status, "succeeded", err)
  assert.deepEqual(report.outputs, { away: "refused\n", net: "cut off\n" })
  assert.deepEqual(readdirSync(outside), [])
  assert.deepEqual(p.asked, [])
  assert.deepEqual(report.not_run, [{ node: "raw", why: "it runs outside the sandbox", stand_in: true }])
  assert.deepEqual(report.files.map((f) => f.path), ["made.txt"])
  assert.equal((await p.dry(["own"])).report.status, "succeeded")
  assert.equal(existsSync(join(p.root, "forged")), false)
})

test("a link that leads out of the project is not written through", async (t) => {
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "dry-out-")))
  t.after(() => rmSync(outside, { recursive: true, force: true }))
  mkdirSync(join(outside, "records", "note"), { recursive: true })
  mkdirSync(join(outside, "data"))
  writeFileSync(join(outside, "data", "in.txt"), "shared")
  const p = await place(t, { add: `version: 1
nodes:
  read: { type: script, run: "cat data/in.txt" }
  note: { type: record, action: create, kind: note, fields: { title: "{{ nodes.read.output.stdout }}" } }
edges: [ read -> note ]
` })
  symlinkSync(join(outside, "records"), join(p.root, ".flows", "records"))
  symlinkSync(join(outside, "data"), join(p.root, "data"))
  const before = tree(outside)
  const { report, err } = await p.dry(["add"])
  assert.deepEqual(report.records.map((r) => r.title), ["shared"], err)
  assert.deepEqual(tree(outside), before)
})

test("a tool that writes is not called, also when only the server says that it writes; a subflow is held too", async (t) => {
  const seen = join(realpathSync(mkdtempSync(join(tmpdir(), "dry-mcp-"))), "calls.log")
  const config = `version: 1\nproviders: { mock: { type: mock } }\nconnections:\n  notes: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(FAKE)}, new, ${JSON.stringify(seen)}] }\n`
  const p = await place(t, {
    top: "version: 1\nnodes:\n  below: { type: flow, flow: low }\n",
    low: `version: 1
nodes:
  read: { type: tool, connection: notes, tool: one_text }
  add: { type: tool, connection: notes, tool: add_note, arguments: { title: kept } }
  post: { type: http, method: DELETE, url: "$URL/all" }
edges: [ read -> add -> post ]
`,
  }, { config })
  const { report, err } = await p.dry(["top"])
  assert.equal(report.status, "succeeded", err + JSON.stringify(report))
  assert.deepEqual(report.sent.map((s) => [s.node, s.what, s.body]), [["below/add", "add_note on notes", { title: "kept" }], ["below/post", `DELETE ${p.url}/all`, undefined]])
  assert.deepEqual(p.asked, [])
  const called = existsSync(seen) ? readFileSync(seen, "utf8") : ""
  assert.doesNotMatch(called, /add_note/)
})

test("an agent that cannot be held is not run, and one that works in a worktree leaves the branches as they were", async (t) => {
  const p = await place(t, { held: `version: 1
nodes:
  cmd: { type: agent, provider: other, prompt: go }
  build: { type: agent, provider: mock, isolation: worktree, prompt: build }
edges: [ cmd -> build ]
` }, { config: `version: 1\nproviders:\n  mock: { type: mock, script: mock.json }\n  other: { type: command, command: [touch, ran-for-real], prompt: arg, result: text }\n` })
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: p.root, encoding: "utf8" })
  p.write(".gitignore", ".flows/state/\n.flows/runs/\n")
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "base")
  const { report, err } = await p.dry(["held"])
  assert.equal(report.status, "succeeded", err + JSON.stringify(report))
  assert.match(report.not_run[0]!.why, /cannot be kept from writing elsewhere/)
  assert.equal(git("branch", "--list").trim(), "* main")
  assert.equal(git("worktree", "list").trim().split("\n").length, 1)
  assert.equal(git("status", "--porcelain").trim(), "")
})

test("what models cost is counted for the project, and its caps hold", async (t) => {
  const p = await place(t, { ask: "version: 1\nnodes:\n  a: { type: agent, provider: mock, prompt: go }\n" }, {
    config: "version: 1\nproviders: { mock: { type: mock, cost_usd: 0.6 } }\nlimits: { day_cost_usd: 1, unpriced: allow }\n",
  })
  const first = await p.dry(["ask"])
  assert.equal(first.report.cost_usd, 0.6, first.err + first.out)
  assert.match(p.cli(["limits"]).out, /everything +\$1\.00 +\$0\.60/)
  await p.dry(["ask"])
  const third = await p.dry(["ask"])
  assert.equal(third.code, 3)
  assert.match(third.report.left!, /paused: .*spent \$1\.20 today/)
})

test("a secret is not shown, and a question that needs a value says how to give it", async (t) => {
  const p = await place(t, { pay: `version: 1
nodes:
  sum: { type: human, prompt: "How much?", options: [{ id: pay, requires: [amount] }], fields: { amount: { type: number, required: true } } }
  send: { type: http, method: POST, url: "$URL/pay", headers: { authorization: "Bearer \${{ secret.key }}" }, body: { amount: "{{ nodes.sum.output.fields.amount }}", echo: "sesame-street-9" } }
edges: [ sum -> send ]
` }, { config: "version: 1\nproviders: { mock: { type: mock } }\nsecrets: { key: { env: DRY_KEY } }\n" })
  mkdirSync(join(p.root, ".flows"), { recursive: true })
  writeFileSync(join(p.root, ".flows", "secrets.env"), "DRY_KEY=sesame-street-9\n")
  const stopped = await p.dry(["pay"])
  assert.equal(stopped.code, 3)
  assert.match(stopped.err, /pay needs more: .*amount.*--answer sum=/)
  assert.match(stopped.report.left!, /stopped at the question of sum: How much\?/)
  const paid = await p.dry(["pay", "--answer", 'sum={"choice":"pay","fields":{"amount":12}}'])
  assert.equal(paid.code, 0, paid.err)
  assert.equal((paid.report.sent[0]!.body as { amount: number }).amount, 12)
  assert.doesNotMatch(paid.out + paid.err, /sesame/)
  assert.deepEqual(p.asked, [])
})

test("the sandbox of a dry run: everything is read-only, then its folder is not, then the protected ones are again", () => {
  assert.equal(seatbeltProfile(["/p/.flows"], [], { only_write: "/copy", network: "deny" }),
    `(version 1)\n(allow default)\n(deny file-write*)\n(allow file-write*\n  (subpath "/copy")\n  (subpath "/dev")\n)\n(deny file-write*\n  (subpath "/p/.flows")\n)\n(deny network*)\n`)
  const args = bwrapArgs([], [], { only_write: "/copy", network: "deny" }).join(" ")
  assert.match(args, /^--ro-bind \/ \/ .*--bind \/copy \/copy .*--unshare-net/)
})

test("a wait for something is passed with what is there now, or with the answer given", async (t) => {
  const p = await place(t, { f: `version: 1
nodes:
  sent: { type: wait, for: { record: { kind: note, id: NOT-1, when: record.status == 'sent' } }, up_to: 3d }
  file: { type: wait, for: { files: { paths: "in/*.txt" } } }
  end: { type: set, values: { who: "{{ nodes.sent.output.record.fields.who }}", file: "{{ nodes.file.output.arrived }}" } }
edges: [sent -> file, file -> end]
outputs: { who: nodes.end.output.who, file: nodes.end.output.file }
` })
  p.write(".flows/records/note/NOT-1.md", "---\ntitle: One\nstatus: open\ncreated_at: 2026-01-01T00:00:00Z\nupdated_at: 2026-01-01T00:00:00Z\nupdated_by: me\nfields:\n  who: Ann\n---\n")
  const { report, err } = await p.dry(["f", "--answer", 'file={"arrived": false}'])
  assert.deepEqual(report.outputs, { who: "Ann", file: false }, err)
  assert.deepEqual(report.waits, [{ node: "sent", for: "note NOT-1" }, { node: "file", for: "a file in/*.txt" }])
})
