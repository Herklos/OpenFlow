// A temp git repository with templates/flows installed as .flows/, run on the real engine with scripted agents.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after } from "node:test"
import { loadConfig } from "../../../src/flow/def/index.ts"
import { Engine } from "../../../src/flow/run/index.ts"
import type { AgentRequest, Json, RunState } from "../../../src/flow/types.ts"
import { Fake, type Reply } from "../run/helpers.ts"

export const TEMPLATES = join(import.meta.dirname, "../../../templates/flows")

export type Responder = (request: AgentRequest, call: number) => Json | Reply

export function repo(files: Record<string, string> = {}) {
  const base = mkdtempSync(join(tmpdir(), "openflow-tpl-"))
  after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, "repo")
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const read = (path: string) => readFileSync(join(root, path), "utf8")
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  cpSync(TEMPLATES, join(root, ".flows"), { recursive: true })
  write(".flows/config.yaml", read(".flows/config.yaml").replace("default_provider: opencode", "default_provider: mock"))
  write("README.md", "a project\n")
  for (const [path, text] of Object.entries(files)) write(path, text)
  git("init", "-q", "-b", "main")
  git("config", "user.name", "t")
  git("config", "user.email", "t@example.com")
  git("config", "commit.gpgsign", "false")
  git("config", "tag.gpgsign", "false")
  git("add", "-A")
  git("commit", "-qm", "start")
  const list = (dir: string) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)) : [])
  return { base, root, write, read, git, list }
}

export type Repo = ReturnType<typeof repo>

/** `replies` answers agent nodes by node id; a node with none gets `verdict: accept` or plain text. */
export async function open(project: Repo, replies: Record<string, Responder> = {}) {
  const fake = new Fake()
  fake.script = (request, call) => {
    const reply = replies[request.node]?.(request, call) ?? fallback(request)
    return reply instanceof Error || typeof reply === "string" ? reply : JSON.stringify(reply)
  }
  const engine = new Engine({ root: project.root, config: () => loadConfig(project.root).config, providers: new Map([["mock", fake]]), killGraceMs: 200 })
  after(() => engine.close())
  await engine.open()
  return { engine, fake }
}

function fallback(request: AgentRequest): Json {
  if (request.prompt.includes('"verdict"')) return { verdict: "accept", notes: "fine" }
  return `# ${request.node} reply`
}

export type Answer = string | { choice: string; note: string }

/**
 * Starts a flow and answers every person step from `answers` (by node id, in order) until the run ends.
 * A question with no answer left fails the test.
 */
export async function drive(engine: Engine, flow: string, inputs: Record<string, Json> = {}, answers: Record<string, Answer[]> = {}) {
  const started = await engine.apply({ type: "start", flow, inputs })
  assert.ok(started.ok, JSON.stringify(started))
  const id = started.run!
  const asked: { node: string; prompt: string; shown: string[] }[] = []
  for (let steps = 0; steps < 60; steps++) {
    await engine.idle(id)
    const run = engine.get(id)!
    if (["succeeded", "failed", "cancelled"].includes(run.status)) return { run, asked }
    const need = engine.needs()[0]
    assert.ok(need, `${flow} is ${run.status} with nothing to answer: ${JSON.stringify(statuses(run))}`)
    const answer = answers[need.node]?.shift()
    assert.ok(answer, `no answer for ${need.node}: ${need.request.prompt}`)
    asked.push({ node: need.node, prompt: need.request.prompt, shown: (need.request.shown ?? []).map((file) => file.name) })
    const { choice, note } = typeof answer === "string" ? { choice: answer, note: "" } : answer
    const result = await engine.apply({ type: "decide", run: need.run, node: need.node, choice, note })
    assert.ok(result.ok, JSON.stringify(result))
  }
  throw new Error(`${flow} did not end`)
}

export const statuses = (run: RunState) => Object.fromEntries(Object.values(run.nodes).map((n) => [n.id, n.status]))

export function succeeded(run: RunState): RunState {
  const failed = Object.values(run.nodes).filter((n) => n.error).map((n) => `${n.id}: ${n.error!.message}`)
  assert.equal(run.status, "succeeded", `${run.error?.message} ${failed.join("; ")}`)
  return run
}

/** A builder that writes `file` in its worktree on each call. */
export const writes = (file: string, text: (call: number) => string): Responder => (request, call) => {
  mkdirSync(dirname(join(request.cwd, file)), { recursive: true })
  writeFileSync(join(request.cwd, file), text(call))
  return `wrote ${file}`
}

export const rejectFirst = (times: number): Responder => (_request, call) =>
  call <= times ? { verdict: "reject", notes: `clause ${call} is missing` } : { verdict: "accept", notes: "fine" }
