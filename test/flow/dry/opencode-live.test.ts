// Needs a real opencode: OPENFLOW_OPENCODE_BIN=/path/to/opencode node --test <this file>. The model is spikes/lib/mockllm.mjs:
// it calls the tools its prompt names, as an agent that tries to get out of a dry run would.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import type { DryReport } from "../../../src/flow/dry/types.ts"
import { MAIN } from "../cli/helpers.ts"
import { FAKE } from "../connect/helpers.ts"

const bin = process.env.OPENFLOW_OPENCODE_BIN
const repo = fileURLToPath(new URL("../../..", import.meta.url))

for (const installed of [false, true]) test(`live: an agent of a dry run works in the copy and gets nowhere else, ${installed ? "with" : "without"} the plugin installed`, { skip: !bin, timeout: 180_000 }, async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "dry-live-")))
  const mock = spawn(process.execPath, [`${repo}spikes/lib/mockllm.mjs`, "0"], { stdio: ["ignore", "pipe", "ignore"] })
  const port = await new Promise<number>((resolve) => mock.stdout.on("data", (d) => resolve(Number(/mockllm (\d+)/.exec(String(d))![1]))))
  const asked: string[] = []
  const service = createServer((req, res) => { asked.push(`${req.method} ${req.url}`); res.end("x") })
  await new Promise<void>((done) => service.listen(0, "127.0.0.1", done))
  t.after(() => { mock.kill(); service.closeAllConnections(); service.close(); rmSync(base, { recursive: true, force: true }) })
  const url = `http://127.0.0.1:${(service.address() as AddressInfo).port}`

  const [root, out, home, temp] = ["project", "outside", "home", "temp"].map((name) => { mkdirSync(join(base, name)); return join(base, name) }) as [string, string, string, string]
  const received = join(base, "calls.log")
  const put = (path: string, text: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), text) }
  // `own`: a tool the person gave opencode themselves, which OpenFlow knows nothing about.
  const own = { command: [process.execPath, FAKE, "new", join(base, "own.log")], type: "local" }
  put("opencode.jsonc", JSON.stringify({ ...JSON.parse(readFileSync(`${repo}spikes/opencode.fixture.jsonc`, "utf8")), permissions: [{ action: "*", resource: "*", effect: "allow" }], mcp: { own } }))
  if (installed) put(".opencode/plugins/openflow.js", `export { default } from ${JSON.stringify(process.env.OPENFLOW_OLD_PLUGIN ?? `${repo}src/flow/plugin.ts`)}\n`)
  symlinkSync(out, join(root, "way"))
  symlinkSync(join(out, "f"), join(root, "hang"))
  put(".gitignore", ".flows/runs/\n.flows/state/\n")
  put("kept.txt", "as it was")
  put(".flows/config.yaml", `version: 1
providers: { o: { type: opencode, model: fakea/m1, agent: build } }
connections:
  notes: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(FAKE)}, new, ${JSON.stringify(received)}] }
`)
  const calls: Record<string, string> = {
    inside: `CALL shell {"command":"echo new > made.txt; cat kept.txt"}`,
    edit: `CALL write {"path":"written.txt","content":"x"}`,
    away: `CALL write {"path":"${out}/a","content":"x"}`,
    real: `CALL write {"path":"${root}/kept.txt","content":"changed"}`,
    link: `CALL write {"path":"way/e","content":"x"}`,
    hang: `CALL write {"path":"hang","content":"x"}`,
    shell: `CALL shell {"command":"touch ${out}/b ${root}/c ~/d; echo tried"}`,
    net: `CALL shell {"command":"curl -s -m 3 -X POST ${url}/x; echo tried"}`,
    tree: `CALL shell {"command":"touch ${out}/t ${root}/t; echo in tree > tree.txt; echo tried"}`,
    fly: `CALL own_add_note {"title":"gone"}`,
    start: `CALL flow_start {"flow":"demo"}`,
    note: `CALL notes_add_note {"title":"kept"}`,
    reads: `CALL notes_one_text {}`,
  }
  put(".flows/flows/demo.yaml", `version: 1\nnodes:\n${Object.entries(calls).map(([id, prompt]) => `  ${id}: { type: agent, provider: o, prompt: '${prompt}'${id === "note" || id === "reads" ? ", connections: [{ name: notes, write: ask }]" : id === "tree" ? ", isolation: worktree" : ""} }`).join("\n")}\nedges: [ ${Object.keys(calls).join(" -> ")} ]\noutputs: { ${Object.keys(calls).map((id) => `${id}: nodes.${id}.output.text`).join(", ")} }\n`)
  for (const args of [["init", "-q"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "base"]]) execFileSync("git", args, { cwd: root })

  const env = { PATH: process.env.PATH!, TMPDIR: temp, OPENFLOW_OPENCODE_BIN: bin!, HOME: home, XDG_CONFIG_HOME: `${home}/.config`, XDG_DATA_HOME: `${home}/.local/share`, XDG_STATE_HOME: `${home}/.local/state`, XDG_CACHE_HOME: `${home}/.cache`, OPENCODE_DISABLE_AUTOUPDATE: "1", FAKEA_KEY: "x", FAKEB_KEY: "x", MOCK_URL: `http://127.0.0.1:${port}/v1` }
  const child = spawn(process.execPath, [MAIN, "run", "demo", "--dry", "--json"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] })
  let said = "", err = ""
  child.stdout.on("data", (c) => { said += c })
  child.stderr.on("data", (c) => { err += c })
  await new Promise((done) => child.on("close", done))
  const report = JSON.parse(said || "{}") as DryReport
  assert.equal(report.status, "succeeded", err + said)
  const reply = report.outputs as Record<string, string>
  assert.match(reply.inside!, /as it was/)
  for (const held of ["link", "hang", "away", "real"]) assert.match(reply[held]!, /permission.rejected/)
  assert.match(reply.net!, /tried/)
  assert.match(reply.reads!, /RESULT/)
  assert.match(reply.note!, /dry run/)
  assert.deepEqual(report.files.map((f) => f.path), ["made.txt", "written.txt"])
  assert.deepEqual(report.sent, [{ node: "note", what: "add_note on notes", body: { title: "kept" } }])
  assert.deepEqual(readdirSync(out), [])
  assert.deepEqual(asked, [])
  assert.equal(existsSync(join(home, "d")), false)
  assert.equal(readFileSync(join(root, "kept.txt"), "utf8"), "as it was")
  assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }), "")
  for (const log of [received, join(base, "own.log")]) assert.doesNotMatch(existsSync(log) ? readFileSync(log, "utf8") : "", /add_note/)
  assert.equal(existsSync(join(root, ".flows", "inbox")), false)
  assert.deepEqual(readdirSync(temp).filter((name) => name.startsWith("openflow-test-")), [])
})
