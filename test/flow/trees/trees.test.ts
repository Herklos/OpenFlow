// Work on a chosen branch or in another repository, and secrets in the env of a script.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { runDir } from "../../../src/flow/run/journal.ts"
import { sandboxUsable } from "../../../src/sandbox.ts"
import type { RunState } from "../../../src/flow/types.ts"
import { project as cliProject } from "../cli/helpers.ts"
import { agent, finished, project, start } from "../run/helpers.ts"

const boxed = sandboxUsable(process.platform, { network: "deny" })
const at = (cwd: string) => (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim()

/** `main` with one file, and the branch `topic` with one more. */
function repository(root: string) {
  mkdirSync(root, { recursive: true })
  const git = at(root)
  git("init", "-q", "-b", "main")
  writeFileSync(join(root, "a.txt"), "a")
  git("add", "a.txt")
  git("commit", "-qm", "a")
  git("switch", "-qc", "topic")
  writeFileSync(join(root, "topic.txt"), "t")
  git("add", "topic.txt")
  git("commit", "-qm", "topic")
  git("switch", "-q", "main")
  return git
}

const why = (run: RunState, node: string) => run.nodes[node]!.error?.message ?? ""
const said = (run: RunState, node: string) => (run.nodes[node]!.output as { stdout: string }).stdout.trim()

test("a script works on a branch that is there, and another run goes on where it was left", async () => {
  const p = project({
    f: `version: 1
inputs: { branch: string, text: string }
nodes:
  write:
    type: script
    worktree: { branch: "{{ inputs.branch }}" }
    env: { TEXT: "{{ inputs.text }}" }
    run: 'echo "$TEXT" >> topic.txt; git -c user.name=t -c user.email=t@t commit -qam "$TEXT"; git branch --show-current'
  diff: { type: script, worktree_of: write, env: { BASE: "{{ nodes.write.worktree.base }}" }, run: 'git diff --stat "$BASE...HEAD"' }
edges: [ write -> diff ]
`,
  })
  const git = repository(p.root)
  const e = await p.engine()
  const first = await finished(e, await start(e, "f", { branch: "topic", text: "one" }))
  assert.equal(first.status, "succeeded", JSON.stringify(first.error))
  assert.equal(said(first, "write"), "topic")
  assert.match(said(first, "diff"), /topic\.txt/)
  assert.equal(first.nodes.write!.worktree!.chosen, true)
  assert.equal(git("branch", "--show-current"), "main")
  const second = await finished(e, await start(e, "f", { branch: "topic", text: "two" }))
  assert.equal(second.status, "succeeded", JSON.stringify(second.error))
  assert.equal(second.nodes.write!.worktree!.path, first.nodes.write!.worktree!.path)
  assert.deepEqual(git("log", "--format=%s", "topic").split("\n"), ["two", "one", "topic", "a"])

  // What an earlier run left is never taken over or thrown away.
  writeFileSync(join(second.nodes.write!.worktree!.path, "left.txt"), "x")
  const third = await finished(e, await start(e, "f", { branch: "topic", text: "three" }))
  assert.match(why(third, "write"), /holds changes an earlier run did not commit/)
  assert.ok(existsSync(join(second.nodes.write!.worktree!.path, "left.txt")))
  const main = await finished(e, await start(e, "f", { branch: "main", text: "x" }))
  assert.match(why(main, "write"), /main/)
  for (const [branch, message] of [["gone", /no branch "gone": fetch or create it first/], ["--force", /not a name git takes/], ["a b", /not a name git takes/], ["a..b", /not the name of a branch/]] as const) {
    assert.match(why(await finished(e, await start(e, "f", { branch, text: "x" })), "write"), message)
  }
})

test("two runs are never at work on one branch", async () => {
  const p = project({ f: `version: 1\nnodes:\n  build: ${agent("worktree: { branch: topic }")}\n` })
  repository(p.root)
  const e = await p.engine()
  p.fake.script = () => "hang"
  const one = await start(e, "f")
  for (let i = 0; i < 200 && !p.fake.held.length; i++) await new Promise((r) => setTimeout(r, 5))
  const two = await finished(e, await start(e, "f"))
  assert.match(why(two, "build"), new RegExp(`"topic" is at work in the run ${one}`))
  p.fake.release("build")
  assert.equal((await finished(e, one)).status, "succeeded")
  p.fake.script = () => "ok"
  assert.equal((await finished(e, await start(e, "f"))).status, "succeeded")
})

test("a branch of its own starts from a branch, a remote's branch, a tag or a commit", async () => {
  const p = project({ f: `version: 1\ninputs: { from: string }\nnodes:\n  look: { type: script, worktree: { from: "{{ inputs.from }}" }, run: "ls; git branch --show-current" }\n` })
  const git = repository(p.root)
  const e = await p.engine()
  git("tag", "v1", "topic")
  const commit = git("rev-parse", "topic")
  git("update-ref", "refs/remotes/origin/far", "topic")
  for (const from of ["topic", "v1", commit, "far", "origin/far"]) {
    const run = await finished(e, await start(e, "f", { from }))
    assert.equal(run.status, "succeeded", JSON.stringify(run.error))
    assert.deepEqual(said(run, "look").split("\n"), ["a.txt", "topic.txt", `flow/${run.id}/look`])
    assert.equal(run.nodes.look!.worktree!.base, from === "far" ? "origin/far" : from)
  }
  assert.match(why(await finished(e, await start(e, "f", { from: "nowhere" })), "look"), /no branch, tag or commit "nowhere"/)
})

test("a step works in another repository, whose worktree goes beside it", async () => {
  const p = project({
    f: `version: 1
inputs: { where: { type: string, default: site } }
nodes:
  build: ${agent('worktree: { repository: "{{ inputs.where }}", from: topic }')}
  save: { type: script, worktree_of: build, run: "git add -A; git -c user.name=t -c user.email=t@t commit -qm built; git rev-parse HEAD" }
  merge: { type: script, cwd: "{{ nodes.build.worktree.checkout }}", env: { BRANCH: "{{ nodes.build.worktree.branch }}" }, run: 'git merge -q --ff-only "$BRANCH"; ls' }
edges: [ build -> save -> merge ]
`,
  }, "repositories: { site: { path: ../site, base_branch: main }, none: ../none }\n")
  repository(p.root)
  const site = join(p.base, "site")
  repository(site)
  p.fake.script = (r) => { writeFileSync(join(r.cwd, "built.txt"), "b"); return "ok" }
  const e = await p.engine()
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  const tree = run.nodes.build!.worktree!
  assert.deepEqual([tree.repository, tree.checkout, tree.path], ["site", site, join(p.base, "site-flows", `${run.id}-build`)])
  assert.deepEqual(said(run, "merge").split("\n"), ["a.txt", "built.txt", "topic.txt"])
  assert.equal(at(p.root)("branch", "--list", "flow/*"), "")
  assert.match(why(await finished(e, await start(e, "f", { where: "none" })), "build"), /repository "none": .*does not exist/)
  assert.match(why(await finished(e, await start(e, "f", { where: "other" })), "build"), /unknown repository "other"/)
})

test("what a flow says about branches and secrets is checked", () => {
  const p = project({
    f: `version: 1
inputs: { branch: string }
nodes:
  both: ${agent("worktree: { from: a, branch: b }")}
  far: ${agent("worktree: { repository: sit }")}
  none: ${agent("isolation: none, worktree: { from: a }")}
  many: ${agent("proposals: { count: 2, pick: person }, worktree: { branch: b }")}
  each: { type: script, run: "true", for_each: "[1, 2]", worktree: { branch: b } }
  lent: { type: script, run: "true", worktree: { from: a }, worktree_of: far }
  odd: { type: script, run: "true", worktree: { form: a } }
  said: { type: script, run: "echo {{ secret.key }}", env: { A: "\${{ secret.nope }}", B: "{{ upper(secret.key) }}", C: "\${{ secret.key }}" } }
  asks: ${agent('env: { A: "${{ secret.key }}" }')}
`,
  }, "repositories: { site: ../site, 'a b': ../x, empty: {} }\nsecrets: { key: { env: TREES_KEY } }\n")
  const { config, problems } = loadConfig(p.root)
  assert.deepEqual(problems.map((x) => x.path), ["repositories.a b", "repositories.empty.path"])
  const found = Object.fromEntries(loadFlows(p.root, config)[0]!.problems.map((x) => [x.path, x.message]))
  assert.match(found["nodes.both.worktree"]!, /not both/)
  assert.match(found["nodes.far.worktree.repository"]!, /unknown repository "sit", did you mean "?site/)
  assert.match(found["nodes.none.worktree"]!, /isolation: none/)
  assert.match(found["nodes.many.worktree.branch"]!, /use `from`/)
  assert.match(found["nodes.each.worktree.branch"]!, /only one can do at a time/)
  assert.match(found["nodes.lent.worktree_of"]!, /cannot be combined with `worktree`/)
  assert.ok(found["nodes.odd.worktree.form"])
  assert.match(found["nodes.said.run"]!, /the env of a script/)
  assert.match(found["nodes.said.env.A"]!, /unknown secret "nope"/)
  assert.match(found["nodes.said.env.B"]!, /on its own/)
  assert.equal(found["nodes.said.env.C"], undefined)
  assert.match(found["nodes.asks.env.A"]!, /a secret is read only/)
})

test("a script gets a named secret in its env, and nothing the run keeps holds it", { skip: !boxed }, async () => {
  const p = project({ f: `version: 1\nnodes:\n  use: { type: script, env: { TOKEN: "Bearer \${{ secret.key }}" }, run: 'printf "%s" "$TOKEN" | wc -c; echo "it is $TOKEN"; cat .flows/secrets.env' , ok_codes: [0, 1] }\n` }, "secrets: { key: { env: TREES_KEY } }\n")
  const e = await p.engine()
  const missing = await finished(e, await start(e, "f"))
  assert.match(why(missing, "use"), /secret "key" is not set: put TREES_KEY/)
  p.write(".flows/secrets.env", "TREES_KEY=long-enough-42\n")
  const run = await finished(e, await start(e, "f"))
  assert.equal(run.status, "succeeded", JSON.stringify(run.error))
  assert.deepEqual(said(run, "use").split("\n").map((l) => l.trim()), ["21", "it is Bearer ***"])
  assert.equal(spawnSync("grep", ["-rl", "long-enough-42", runDir(p.root, run.id)], { encoding: "utf8" }).stdout, "")
})

test("a dry run and a flow test use neither the secret nor the other repository", { skip: !boxed }, (t: TestContext) => {
  const p = cliProject(t, {
    f: `version: 1
nodes:
  work: { type: script, worktree: { repository: site, branch: topic }, env: { TOKEN: "\${{ secret.key }}" }, run: 'echo x > new.txt; git add -A; git -c user.name=t -c user.email=t@t commit -qm new; ls; echo "$TOKEN"' }
  own: { type: script, worktree: { from: topic }, run: ls }
edges: [ work -> own ]
outputs: { said: nodes.work.output.stdout, own: nodes.own.output.stdout }
`,
  })
  const site = realpathSync(mkdtempSync(join(tmpdir(), "openflow-site-")))
  t.after(() => rmSync(site, { recursive: true, force: true }))
  const git = repository(site)
  repository(p.root)
  p.write(".flows/config.yaml", `version: 1\nproviders: { mock: { type: mock } }\nrepositories: { site: "${site}" }\nsecrets: { key: { env: TREES_KEY } }\n`)
  p.write(".flows/tests/f.yaml", "version: 1\ncases:\n  - { name: named, expect: { status: succeeded } }\n  - { name: real, nodes: { own: { run: true }, work: { run: true } }, expect: { status: succeeded } }\n")
  const before = git("for-each-ref")
  const dry = p.cli(["run", "f", "--dry", "--json"], { TREES_KEY: "long-enough-42" })
  assert.equal(dry.code, 0, dry.out + dry.err)
  assert.match(dry.out, /new\.txt\\ntopic\.txt/)
  assert.doesNotMatch(dry.out, /long-enough-42/)
  const tested = p.cli(["test", "f"])
  assert.equal(tested.code, 0, tested.out + tested.err)
  assert.equal(git("for-each-ref"), before)
  assert.equal(git("worktree", "list").split("\n").length, 1)
  assert.equal(readFileSync(join(site, "a.txt"), "utf8"), "a")
  assert.ok(!existsSync(`${site}-flows`))
})
