// The steps of flow-maker that need git: ready, check, commit, merge.
// The agent writes under flow-draft/ in its worktree, because agents may not write .flows/.
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

const DRAFT = "flow-draft"
const ALLOWED = /^(?:(?:flows|domains|kinds|tests)\/[a-z][a-z0-9_-]*\.yaml|prompts\/[A-Za-z0-9][A-Za-z0-9._-]*\.md|(?:skills|scripts)\/(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*)$/
const COMMITTED = ["flows", "kinds", "prompts", "domains", "tests", "skills", "scripts", "config.yaml"].map((name) => `.flows/${name}`)
const env = process.env
const root = env.OPENFLOW_ROOT

class Refused extends Error {}
const refuse = (message) => { throw new Refused(message) }

function exec(command, args, cwd) {
  const childEnv = Object.fromEntries(Object.entries(env).filter(([name]) => !/^(GIT_DIR|GIT_WORK_TREE|OPENFLOW_(RUN|NODE|ROOT|INPUTS))$/.test(name)))
  const done = spawnSync(command, args, { cwd, env: childEnv, encoding: "utf8", timeout: 600_000, maxBuffer: 32 * 1024 * 1024 })
  if (done.error) refuse(`could not run ${command}: ${done.error.message}`)
  return { code: done.status, out: done.stdout, all: `${done.stdout}${done.stderr}` }
}

function git(args, cwd = process.cwd()) {
  const done = exec("git", ["--no-optional-locks", "-c", "core.quotepath=off", ...args], cwd)
  if (done.code !== 0) refuse(`git ${args[0]} failed: ${done.all.trim()}`)
  return done.out
}

const openflow = (args, cwd) => (env.OPENFLOW_CLI ? exec(process.execPath, [env.OPENFLOW_CLI, ...args], cwd) : exec("openflow", args, cwd))
const lines = (text) => text.split("\n").filter(Boolean)
const cut = (text, most) => (text.length > most ? `${text.slice(0, most)}\n[cut]` : text)

function ready() {
  if (exec("git", ["rev-parse", "--verify", "--quiet", "HEAD"], root).code !== 0) refuse("this project needs a git repository with a commit: git init && git add -A && git commit -m start")
  const dirty = lines(git(["status", "--porcelain", "--untracked-files=all", "--", ...COMMITTED], root))
  if (dirty.length) refuse(`commit your flow files first, so the work starts from them: git add .flows && git commit -m flows\n${cut(dirty.join("\n"), 600)}`)
  const names = (dir) => (existsSync(join(root, ".flows", dir)) ? readdirSync(join(root, ".flows", dir)).filter((f) => f.endsWith(".yaml")).map((f) => f.slice(0, -5)).sort() : [])
  const flows = names("flows")
  if (env.MODE === "change" && !flows.includes(env.FLOW)) refuse(`there is no flow "${env.FLOW}". The flows are: ${flows.join(", ")}`)
  return { flows, kinds: names("kinds") }
}

/** Every file under the draft folder, as paths under .flows/. */
function draftFiles(dir = DRAFT, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const stat = lstatSync(path)
    if (stat.isDirectory()) draftFiles(path, out)
    else if (!stat.isFile()) refuse(`${path} is a link or a special file: write plain files only`)
    else {
      const inside = path.slice(DRAFT.length + 1)
      if (!ALLOWED.test(inside)) refuse(`${path} is not allowed. Write only flows/, kinds/, domains/ and tests/ (*.yaml), prompts/*.md, skills/ and scripts/ under ${DRAFT}/. config.yaml, rules.yaml and secrets are changed by the person.`)
      out.push(inside)
    }
  }
  return out
}

/** What the branch already changed, refusing anything outside the files a flow is made of. */
function committed(range) {
  return lines(git(["diff", "--raw", "--no-renames", range])).map((line) => {
    const [about, path] = line.split("\t")
    const [, mode, , , status] = about.split(" ")
    if (mode !== "000000" && !mode.startsWith("100")) refuse(`the branch adds a link or a submodule at ${path}: write plain files only`)
    if (!path.startsWith(".flows/") || !ALLOWED.test(path.slice(7))) refuse(`the branch changes ${path}, which making a flow may not do: undo that commit`)
    if (status === "D") refuse(`the branch deletes ${path}: deleting is left to the person, restore it`)
    return path.slice(7)
  })
}

function changedFiles(base) {
  const stray = lines(git(["status", "--porcelain", "--untracked-files=all"])).map((line) => line.slice(3)).filter((path) => !path.startsWith(`${DRAFT}/`))
  if (stray.length) refuse(`files were changed outside ${DRAFT}/: ${stray.slice(0, 10).join(", ")}. Put them back and write only under ${DRAFT}/.`)
  const draft = draftFiles()
  return { draft, all: [...new Set([...committed(`${base}..HEAD`), ...draft])].sort() }
}

const problemsOf = (dir) => lines(openflow(["validate"], dir).all).filter((line) => /^(\.flows\/|openflow:)/.test(line))

function checked(base) {
  const { draft, all } = changedFiles(base)
  if (!all.length) refuse(`nothing was written: put the files under ${DRAFT}/, such as ${DRAFT}/flows/<name>.yaml`)
  if (env.MODE === "new") {
    const taken = all.filter((path) => exec("git", ["cat-file", "-e", `${base}:.flows/${path}`], process.cwd()).code === 0)
    if (taken.length) refuse(`these exist already in the project: ${taken.join(", ")}. A new flow takes new names.`)
    if (!all.some((path) => path.startsWith("flows/"))) refuse(`there is no flow: write ${DRAFT}/flows/<name>.yaml`)
  }

  const temp = mkdtempSync(join(tmpdir(), "flow-maker-"))
  try {
    const flows = join(temp, ".flows")
    const skip = ["runs", "inbox", "state", "records", ".lock", "secrets.env"].map((name) => join(root, ".flows", name))
    cpSync(join(root, ".flows"), flows, { recursive: true, filter: (source) => !skip.includes(source) && !lstatSync(source).isSymbolicLink() })
    git(["init", "-q"], temp)
    const before = new Set(problemsOf(temp))
    const names = (dir) => all.filter((path) => path.startsWith(`${dir}/`)).map((path) => path.slice(dir.length + 1).replace(/\.(yaml|md)$/, ""))
    const old = new Map(names("flows").filter((name) => existsSync(join(flows, "flows", `${name}.yaml`))).map((name) => [name, openflow(["show", name], temp).out]))
    for (const path of all) {
      mkdirSync(dirname(join(flows, path)), { recursive: true })
      cpSync(join(draft.includes(path) ? DRAFT : ".flows", path), join(flows, path))
    }
    const loose = all.filter((path) => path.startsWith("tests/") && /["']?run["']?\s*:\s*["']?(true|yes)/i.test(readFileSync(join(flows, path), "utf8")))
    if (loose.length) refuse(`${loose.join(", ")}: a test written here may not run anything for real. Replace "run: true" with a stubbed "output".`)

    const found = problemsOf(temp).filter((line) => !before.has(line))
    const errors = found.filter((line) => !line.includes(": warning: "))
    if (errors.length) refuse(`openflow validate says:\n${errors.join("\n")}`)

    const source = (name) => readFileSync(join(flows, "flows", `${name}.yaml`), "utf8")
    const every = readdirSync(join(flows, "flows")).filter((f) => f.endsWith(".yaml")).map((f) => f.slice(0, -5))
    const written = names("flows")
    const mentions = [...all.filter((path) => path.startsWith("prompts/")).map((path) => path.slice(8)), ...written.map((name) => `flow: ${name}`), ...names("kinds").map((name) => `kind: ${name}`)]
    const tested = [...new Set([...written, ...names("tests"), ...every.filter((name) => mentions.some((text) => source(name).includes(text)) && existsSync(join(flows, "tests", `${name}.yaml`)))])]
    for (const name of tested) {
      if (!existsSync(join(flows, "tests", `${name}.yaml`))) refuse(`the flow ${name} has no test: write ${DRAFT}/tests/${name}.yaml`)
      const run = openflow(["test", name], temp)
      if (run.code !== 0) refuse(`openflow test ${name} says:\n${run.all.trim()}`)
      if (!written.includes(name)) continue
      const report = JSON.parse(openflow(["test", name, "--json"], temp).out)
      const missed = report.flows.flatMap((flow) => flow.coverage.nodes)
      if (missed.length) refuse(`the tests of ${name} never reach: ${missed.join(", ")}. Add a case for each.`)
    }
    return { ok: true, report: "", summary: summary(all, written, old, (name) => openflow(["show", name], temp).out, source, found) }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

/** What a person should know before accepting, read from the files and not from what the agent says. */
function summary(all, written, old, show, source, warnings) {
  const out = []
  const flagged = (pattern) => written.flatMap((name) => lines(source(name)).filter((line) => pattern.test(line)).map((line) => `${name}: ${line.trim()}`))
  for (const name of written) {
    if (old.has(name)) out.push(`### ${name}, as it was`, "```", old.get(name).trim(), "```", `### ${name}, as it would be`)
    else out.push(`### ${name}`)
    out.push("```", show(name).trim(), "```")
  }
  const flags = [
    ["Starts by itself", written.filter((name) => /^triggers:/m.test(source(name))).map((name) => `${name} has triggers, see the changes`)],
    ["Runs commands", flagged(/^\s*(-\s*\{.*)?\b(run|file):\s*\S/)],
    ["OUTSIDE THE SANDBOX", flagged(/sandbox:\s*false/)],
    ["Reaches outside services", flagged(/\bconnections?:\s*\S|\btype:\s*(http|tool)\b/)],
    ["Warnings", warnings],
  ]
  for (const [title, found] of flags) if (found.length) out.push(`${title}:`, ...found.map((line) => `- ${line}`))
  out.push(`Files: ${all.join(", ")}`)
  return cut(out.join("\n"), 12_000)
}

function check() {
  try { return checked(env.BASE) }
  catch (e) {
    if (!(e instanceof Refused)) throw e
    return { ok: false, report: cut(e.message, 8000), summary: "" }
  }
}

function commit() {
  const { draft, all } = changedFiles(env.BASE)
  for (const path of draft) {
    mkdirSync(dirname(join(".flows", path)), { recursive: true })
    cpSync(join(DRAFT, path), join(".flows", path))
  }
  rmSync(DRAFT, { recursive: true, force: true })
  git(["add", "--force", "--", ...all.map((path) => `.flows/${path}`)])
  if (exec("git", ["diff", "--cached", "--quiet"], process.cwd()).code !== 0) git(["commit", "-q", "-m", (env.MESSAGE || "flow: add").split("\n")[0].trim()])
  const range = `${env.BASE}..HEAD`
  if (!committed(range).length) refuse("there is nothing to commit")
  return { commit: git(["rev-parse", "HEAD"]).trim(), diff: cut(git(["diff", "--stat", "-p", range]).trim(), 12_000) }
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const look = (path) => { try { return lstatSync(path) } catch { return undefined } }
const nameOf = (link) => { try { return readlinkSync(link) } catch { return "" } }
const run = (...args) => exec("git", args, process.cwd())
const holds = (...args) => run(...args).code === 0

/** Tasks approved together merge one at a time: the lock of merge.sh, a link that names its holder. Only the same step of the same run takes over what a stop left behind. */
function locked(work) {
  const lock = join(git(["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim(), "openflow-merge.lock")
  const me = env.OPENFLOW_RUN ? `${env.OPENFLOW_RUN}.${env.OPENFLOW_NODE ?? "merge"}` : `by-hand-${process.pid}-${Date.now()}`
  for (let tries = 1; ; tries++) {
    try { symlinkSync(me, lock); break }
    catch {
      const held = nameOf(lock)
      if (held === me) break
      if (tries >= 60) refuse(`another merge${held && ` (${held})`} holds ${lock}: remove it if none is running, then retry`)
      pause(1000)
    }
  }
  try { return work() } finally { if (nameOf(lock) === me) rmSync(lock, { force: true }) }
}

/** As merge.sh of the template flows does it: that file says why each step is there. */
function merge() {
  const { BASE: base } = env
  if (!env.COMMIT) refuse("there is no commit to merge")
  return locked(() => {
    const dir = git(["rev-parse", "--absolute-git-dir"]).trim()
    for (let tries = 1; existsSync(join(dir, "index.lock")); tries++) {
      if (tries >= 10) refuse(`${join(dir, "index.lock")} is there: a git was cut off, or is still at work. When none runs, remove that file and look at 'git status'. What a cut-off merge left there is not yours to commit: put it aside with 'git stash -u', then retry`)
      pause(1000)
    }
    const commit = git(["rev-parse", "--verify", `${env.COMMIT}^{commit}`]).trim()
    const branch = run("symbolic-ref", "--quiet", "--short", "HEAD").out.trim()
    const mergeHead = () => { try { return readFileSync(join(dir, "MERGE_HEAD"), "utf8").trim() } catch { return "" } }
    const open = mergeHead()
    const local = holds("show-ref", "--verify", "--quiet", `refs/heads/${base}`)
    // The checkout may be on a branch that somebody made of this work to try it: the base branch is what counts.
    const into = local ? `refs/heads/${base}` : "HEAD"
    if (!local && (branch || !holds("merge-base", "--is-ancestor", base, "HEAD"))) refuse(`there is no branch '${base}' here: merge ${commit} by hand where it belongs`)
    const has = () => holds("merge-base", "--is-ancestor", commit, into)
    const clean = () => holds("diff", "--cached", "--quiet", "--ignore-submodules=none")
    if (has()) {
      if (open === commit && clean()) git(["merge", "--quit"])
      return { merged: commit }
    }
    if (local && branch !== base) refuse(`the checkout is on '${branch}', not on '${base}': check out '${base}' and retry`)
    if (open && open !== commit) refuse("another merge is open in the checkout: end it, or undo it with 'git merge --abort', then retry")
    committed(`HEAD...${commit}`)
    if (!clean()) endCutOff(dir, commit, open)
    else {
      if (open) refuse(`a merge of ${commit} is open in the checkout: undo it with 'git merge --abort', then retry`)
      const top = git(["rev-parse", "--show-toplevel"]).trim()
      for (const path of git(["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", `HEAD...${commit}`]).split("\0").filter(Boolean)) {
        for (let at = path; at !== "."; at = dirname(at)) {
          const there = look(join(top, at))
          if (there && (at === path || !there.isDirectory()) && !holds("-C", top, "ls-files", "--error-unmatch", "--", `:(literal)${at}`)) refuse(`${at} is in the checkout and not in git, and the commit brings ${path}: move yours away and retry`)
        }
      }
      const done = run("-c", "merge.autoStash=false", "-c", `branch.${base}.mergeOptions=`, "merge", "--no-ff", "--commit", "--no-squash", "--no-edit", commit)
      if (done.code !== 0 && !has()) {
        // Only a merge that was begun here is undone here.
        if (mergeHead() === commit && !holds("merge", "--abort") && mergeHead()) refuse(`git could not merge, and the merge is still open: undo it with 'git merge --abort'.\n${done.all.trim()}`)
        refuse(`git could not merge and nothing was changed. Merge ${commit} by hand.\n${done.all.trim()}`)
      }
    }
    if (!has()) refuse(`git ended without ${commit} in '${base}': look at 'git status' and 'git log' before you retry`)
    return { merged: commit }
  })
}

/** A stop can leave the files of this very merge staged with no commit. When they are all that is staged, the commit is made of exactly those. */
function endCutOff(dir, commit, open) {
  const index = join(dir, "openflow-merge.index")
  const inCopy = (...args) => exec("env", [`GIT_INDEX_FILE=${index}`, "git", ...args], process.cwd())
  try {
    rmSync(`${index}.lock`, { force: true })
    cpSync(join(dir, "index"), index)
    const from = git(["rev-parse", "HEAD"]).trim()
    const whole = run("merge-tree", "--write-tree", from, commit)
    if (whole.code !== 0 || inCopy("write-tree").out.trim() !== whole.out.trim()) {
      refuse(open ? `a merge of ${commit} is open in the checkout, and there is more in it: keep what is yours elsewhere, undo it with 'git merge --abort', then retry`
        : "the checkout has staged changes: put them aside with 'git stash', or commit them if they are yours, and retry")
    }
    const sign = run("config", "--type=bool", "commit.gpgsign").out.trim() === "true" ? ["-S"] : []
    const hook = run("hook", "run", "--ignore-missing", "pre-merge-commit")
    if (hook.code !== 0) refuse(`a merge of ${commit} was cut off, and the hook pre-merge-commit refuses it now: undo it with 'git reset --merge', then retry.\n${hook.all.trim()}`)
    // Not `git commit`: it would leave out the first parent, and run hooks that a merge does not run.
    const made = git(["commit-tree", ...sign, whole.out.trim(), "-p", from, "-p", commit, "-m", `Merge commit '${commit}'`]).trim()
    git(["update-ref", "-m", `merge ${commit}`, "HEAD", made, from])
    if (open) git(["merge", "--quit"])
  } finally { rmSync(index, { force: true }) }
}

try {
  const step = { ready, check, commit, merge }[process.argv[2]]
  process.stdout.write(JSON.stringify(step()))
} catch (e) {
  if (!(e instanceof Refused)) throw e
  process.stderr.write(e.message)
  process.exitCode = 1
}
