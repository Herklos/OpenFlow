import assert from "node:assert/strict"
import { USAGE } from "../../../src/flow/cli/common.ts"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { spawnSync } from "node:child_process"
import { test, type TestContext } from "node:test"
import { ASK, MAIN, project } from "./helpers.ts"

const TEMPLATES = {
  "config.yaml": "version: 1\ndefault_provider: mock\nproviders: { mock: { type: mock } }\n",
  "flows/one.yaml": "version: 1\ntitle: First\nnodes:\n  a: { type: agent, provider: mock, prompt_file: a.md, skills: [s] }\n  b: { type: flow, flow: two }\n",
  "flows/two.yaml": "version: 1\nnodes:\n  c: { type: script, file: c.sh }\n  d: { type: script, run: 'sh \"$OPENFLOW_ROOT/.flows/scripts/d.sh\"' }\n",
  "flows/other.yaml": "version: 1\nnodes:\n  x: { type: script, file: x.sh }\n",
  "prompts/a.md": "a",
  "scripts/c.sh": "true",
  "scripts/d.sh": "true",
  "scripts/x.sh": "true",
  "skills/s/SKILL.md": "skill",
}

function setup(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), "openflow-init-"))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const templates = join(base, "templates")
  for (const [path, text] of Object.entries(TEMPLATES)) {
    mkdirSync(dirname(join(templates, path)), { recursive: true })
    writeFileSync(join(templates, path), text)
  }
  const dir = join(base, "project")
  const cli = (args: string[]) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { cwd: base, encoding: "utf8", env: { ...process.env, OPENFLOW_TEMPLATES: templates } })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  const read = (path: string) => readFileSync(join(dir, path), "utf8")
  return { dir, templates, cli, read }
}

test("init copies the templates, keeps edited files and records what it wrote", (t) => {
  const { dir, templates, cli, read } = setup(t)
  const first = cli(["init", dir])
  assert.equal(first.code, 0, first.err)
  assert.equal(read(".flows/flows/other.yaml"), TEMPLATES["flows/other.yaml"])
  assert.equal(read(".gitignore"), ".flows/runs/\n.flows/inbox/\n.flows/state/\n.flows/.lock\n.flows/secrets.env\n")
  assert.ok(JSON.parse(read(".flows/install.json")).files[".flows/config.yaml"])

  writeFileSync(join(dir, ".flows/prompts/a.md"), "mine")
  writeFileSync(join(templates, "prompts/a.md"), "newer")
  writeFileSync(join(templates, "scripts/c.sh"), "newer")
  const second = cli(["init", dir])
  assert.match(second.out, /skipped +\.flows\/scripts\/c\.sh: a newer version/)
  const forced = cli(["init", dir, "--force"])
  assert.match(forced.out, /updated +\.flows\/scripts\/c\.sh/)
  assert.match(forced.out, /skipped +\.flows\/prompts\/a\.md: modified since install/)
  assert.equal(read(".flows/prompts/a.md"), "mine")
  assert.equal(read(".gitignore").split("\n").filter((l) => l === ".flows/runs/").length, 1)
  assert.match(cli(["init", "--list"]).out, /one +First/)
})

test("init --template copies one flow and what it refers to", (t) => {
  const { dir, cli, read } = setup(t)
  const done = cli(["init", dir, "--template", "one"])
  assert.equal(done.code, 0, done.err)
  const files = Object.keys(JSON.parse(read(".flows/install.json")).files).filter((p) => p.startsWith(".flows/")).sort()
  assert.deepEqual(files, [".flows/config.yaml", ".flows/flows/one.yaml", ".flows/flows/two.yaml", ".flows/prompts/a.md",
    ".flows/scripts/c.sh", ".flows/scripts/d.sh", ".flows/skills/s/SKILL.md"])
  assert.match(cli(["init", dir, "--template", "none"]).err, /no template none/)
})

test("validate, list, show, providers, version and help", (t) => {
  const p = project(t, { ask: ASK })
  assert.equal(p.cli(["validate"]).code, 0)
  assert.match(p.cli(["list"]).out, /ask +3 nodes/)
  assert.match(p.cli(["show", "ask"]).out, /hello -> ask/)
  assert.match(p.cli(["providers"]).out, /mock +mock .*default.*ok/)
  p.write(".flows/flows/broken.yaml", "version: 1\ntriggers: [{ type: schedule, cron: '99 * * * *' }]\nnodes:\n  a: { type: set, values: {} }\n")
  const bad = p.cli(["validate", "broken"])
  assert.equal(bad.code, 1)
  assert.match(bad.out, /triggers\.0\.cron: cron minute/)
  assert.match(p.cli(["--version"]).out, /^openflow \d+\.\d+\.\d+\n$/)
  const help = p.cli(["--help"]).out
  for (const name of Object.keys(USAGE)) assert.equal(help.match(new RegExp(`^  ${name.replace(/[A-Z]/g, "")} +\\S`, "gm"))?.length, 1, `one line for ${name}`)
  assert.equal(p.cli(["nope"]).code, 1)
  assert.match(p.cli(["needs"]).out, /nothing waits/)
})

test("init picks or takes a provider and keeps an edited config", (t) => {
  const { dir, templates, cli, read } = setup(t)
  writeFileSync(join(templates, "config.yaml"), [
    "version: 1", "default_provider: opencode", "providers:", "  opencode:", "    type: opencode", "  mock:", "    type: mock", "",
    "  # claude:", "  #   type: command", "  #   command: [claude, -p]", "",
    "  # codex:", "  #   type: command", "  #   command: [codex, exec]", "",
    "models:", "  writer: xai/grok-4.5", "",
  ].join("\n"))
  const done = cli(["init", dir, "--provider", "claude"])
  assert.equal(done.code, 0, done.err)
  assert.match(read(".flows/config.yaml"), /^default_provider: claude$[\s\S]*^ {2}claude:\n {4}type: command\n[\s\S]*^ {2}# codex:/m)
  assert.match(read(".flows/config.yaml"), /^models:\n {2}builder: sonnet\n {2}reviewer: opus\n {2}writer: sonnet$/m)
  // One maker: sonnet writes and opus reviews, and init says what that takes.
  assert.match(done.out, /only claude is used.*independence: model is set/)
  assert.match(read(".flows/config.yaml"), /^independence: model$/m)
  assert.doesNotMatch(done.err, /same_family/)
  assert.doesNotMatch(done.err, /opencode models/)
  cli(["init", dir])
  assert.match(read(".flows/config.yaml"), /^default_provider: claude$/m)

  assert.match(cli(["init", `${dir}-gemini`, "--provider", "codex"]).err, /name codex models under `models:`/)
  writeFileSync(join(dir, ".flows/config.yaml"), `${read(".flows/config.yaml")}# mine\n`)
  const codex = cli(["init", dir, "--provider", "codex"])
  assert.match(codex.err, /NOT CHECKED/)
  assert.match(read(".flows/config.yaml"), /^default_provider: codex$[\s\S]*^ {2}codex:\n[\s\S]*# mine/m)
  assert.match(cli(["init", dir, "--provider", "gpt"]).err, /--provider takes one of/)
})

test("init says what it found on PATH and warns when no sandbox works", (t) => {
  const { dir, templates, read } = setup(t)
  writeFileSync(join(templates, "config.yaml"), "version: 1\ndefault_provider: opencode\nproviders:\n  opencode:\n    type: opencode\n  mock:\n    type: mock\n")
  const bin = join(dir, "..", "bin")
  mkdirSync(bin)
  symlinkSync(spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim(), join(bin, "git"))
  const r = spawnSync(process.execPath, [MAIN, "init", dir], { encoding: "utf8", env: { ...process.env, PATH: bin, OPENFLOW_TEMPLATES: templates, OPENBOARD_UNSAFE_NO_SANDBOX: "0" } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /provider +mock: no agent CLI found on PATH/)
  assert.match(read(".flows/config.yaml"), /^default_provider: mock$/m)
  if (process.platform === "linux") assert.match(r.stderr, /no usable sandbox[\s\S]*bubblewrap[\s\S]*sandbox: false/)
})
