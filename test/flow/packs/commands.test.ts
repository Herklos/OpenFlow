import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmodSync, mkdirSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { pathToFileURL } from "node:url"
import { readLock } from "../../../src/flow/packs/lock.ts"
import { readPack } from "../../../src/flow/packs/manifest.ts"
import { apply, planAdd } from "../../../src/flow/packs/plan.ts"
import { flow, MANIFEST, pack, project, temp } from "./helpers.ts"

describe("openflow add", () => {
  test("shows what it writes and needs, and writes nothing on a dry run or without a terminal", (t) => {
    const p = project(t)
    p.init()
    const from = pack(t, { "flows/two.yaml": "version: 1\ntriggers: [ { type: schedule, every: 1d } ]\nnodes:\n  a: { type: script, run: echo hi, sandbox: false }\n", "scripts/x.sh": "echo", "README.md": "hi" })
    const dry = p.cli("add", from.dir, "--dry-run")
    assert.equal(dry.code, 0, dry.err)
    for (const line of [/write +\.flows\/flows\/one\.yaml/, /ok +model +writer/, /MISSING +model +critic/, /brings scripts: scripts\/x\.sh/, /two starts by itself/, /two\.a runs echo hi WITHOUT the sandbox/, /not copied: "README\.md"/]) assert.match(dry.out, line)
    const asked = p.cli("add", from.dir)
    assert.equal(asked.code, 1)
    assert.match(asked.out, /^nothing will be written: there is no terminal/)
    assert.match(asked.err, /no terminal.*--yes/)
    assert.equal(p.has(".flows/flows"), false)
    assert.equal(p.has(".flows/packs.lock"), false)
  })

  test("packs add is the same command", (t) => {
    const p = project(t)
    p.init()
    assert.equal(p.cli("packs", "add", pack(t).dir, "--yes").code, 0)
    assert.equal(p.has(".flows/flows/one.yaml"), true)
  })

  test("openflow domain finds a domain by its name, title or pack", (t) => {
    const p = project(t)
    p.init()
    const from = pack(t, { "domains/crew.yaml": "version: 1\ntitle: Night Shift\nflows: [one]\n" })
    assert.equal(p.cli("add", from.dir, "--yes").code, 0)
    for (const asked of ["crew", "night shift", "demo"]) assert.match(p.cli("domain", asked).out, /^crew: Night Shift/, asked)
    assert.match(p.cli("domain", "nothing").err, /no domain nothing: see openflow domains/)
  })

  test("a different file is a conflict until --replace names it", (t) => {
    const p = project(t)
    p.init()
    p.write(".flows/flows/one.yaml", flow("mine"))
    const from = pack(t)
    const refused = p.cli("add", from.dir, "--yes")
    assert.equal(refused.code, 1)
    assert.match(refused.out, /CONFLICT {2}\.flows\/flows\/one\.yaml/)
    assert.match(refused.err, /--replace flows\/one\.yaml/)
    assert.equal(p.has(".flows/flows/two.yaml"), false)
    assert.equal(p.cli("add", from.dir, "--yes", "--replace", ".flows/flows/one.yaml").code, 0)
    assert.equal(p.read(".flows/flows/one.yaml"), flow("one"))
    assert.match(p.cli("add", from.dir, "--yes").err, /already installed/)
    assert.match(p.cli("packs").out, /installed:\n {2}demo +1\.0\.0/)
    assert.match(p.cli("packs").out, /^  finance +Check and approve the invoices that land in inbox\/invoices\/, chase late payers and sum up the month\.$/m)
  })

  test("update replaces what you did not change and writes .new beside what you did; remove keeps changed files", (t) => {
    const p = project(t)
    p.init()
    const from = pack(t, { "flows/gone.yaml": flow("gone") })
    assert.equal(p.cli("add", from.dir, "--yes").code, 0)
    assert.match(p.cli("packs", "update").out, /up to date/)
    p.write(".flows/flows/two.yaml", flow("mine"))
    from.write("pack.yaml", MANIFEST.replace("1.0.0", "1.1.0"))
    from.write("flows/one.yaml", flow("one better"))
    from.write("flows/two.yaml", flow("two better"))
    from.write("flows/three.yaml", flow("three"))
    rmSync(join(from.dir, "flows/gone.yaml"))
    const updated = p.cli("packs", "update", "demo", "--yes")
    assert.equal(updated.code, 0, updated.err)
    assert.equal(p.read(".flows/flows/one.yaml"), flow("one better"))
    assert.equal(p.read(".flows/flows/two.yaml"), flow("mine"))
    assert.equal(p.read(".flows/flows/two.yaml.new"), flow("two better"))
    assert.equal(p.has(".flows/flows/three.yaml"), true)
    assert.equal(p.has(".flows/flows/gone.yaml"), false)
    assert.match(p.cli("packs", "update").out, /up to date/)
    const removed = p.cli("packs", "remove", "demo")
    assert.match(removed.out, /keep {6}\.flows\/flows\/two\.yaml: you changed it/)
    assert.equal(p.has(".flows/flows/one.yaml"), false)
    assert.equal(p.read(".flows/flows/two.yaml"), flow("mine"))
    assert.doesNotMatch(p.read(".flows/packs.lock"), /demo/)
  })

  test("refuses links, too much, other places and hostile addresses", (t) => {
    const p = project(t)
    p.init()
    const linked = pack(t)
    symlinkSync("/etc/hostname", join(linked.dir, "flows/three.yaml"))
    assert.match(p.cli("add", linked.dir, "--yes").err, /holds a link/)
    const many = pack(t, Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`prompts/${i}.md`, "x"])))
    assert.match(p.cli("add", many.dir, "--yes").err, /more than 500 files/)
    assert.match(p.cli("add", pack(t, { "prompts/big.md": "x".repeat(11 * 1024 * 1024) }).dir, "--yes").err, /larger than 10 MB/)
    // Folders a pack has no business in are left out.
    const extra = pack(t, { "config.yaml": "version: 1", "state/watch.json": "{}", "flows/.hidden": "x" })
    assert.match(p.cli("add", extra.dir, "--dry-run").out, /not copied: "config\.yaml", "flows\/\.hidden", "state\/watch\.json"/)
    for (const address of ["ext::sh -c id", "http://example.test/p.git", "git://example.test/p.git", "https://me:token@example.test/p.git"]) {
      assert.equal(p.cli("add", address, "--yes").code, 1, address)
    }
    assert.match(p.cli("add", "--yes", "--", "--upload-pack=id").err, /cannot start with "-"/)
    assert.match(p.cli("add", "financ").err, /no pack "financ".*finance/)

    const outside = temp(t)
    symlinkSync(outside.dir, join(p.dir, ".flows/flows"))
    assert.match(p.cli("add", pack(t).dir, "--yes").err, /\.flows\/flows is a link/)
    assert.equal(outside.has("one.yaml"), false)
  })

  test("a lock that names a path outside is not acted on", (t) => {
    const p = project(t)
    p.init()
    p.write("keep.txt", "")
    p.write(".flows/packs.lock", JSON.stringify({ version: 1, packs: { demo: { version: "1", title: "", source: { type: "folder", location: "." }, files: { "flows/../../keep.txt": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" } } } }))
    assert.match(p.cli("packs", "remove", "demo").err, /packs\.lock cannot be read/)
    assert.equal(p.has("keep.txt"), true)
  })

  test("installs from a git address and runs no hook of it", (t) => {
    const p = project(t)
    p.init()
    const from = pack(t)
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", ...args], { cwd: from.dir, stdio: "pipe" })
    git("init", "-q")
    git("add", "-A")
    git("commit", "-qm", "pack")
    // A hook the user's own config would run on every clone.
    const hooks = temp(t, { "post-checkout": `#!/bin/sh\ntouch "${join(p.dir, "hooked")}"\n` })
    chmodSync(join(hooks.dir, "post-checkout"), 0o755)
    const home = temp(t, { ".gitconfig": `[core]\n\thooksPath = ${hooks.dir}\n` })
    const before = process.env.HOME
    process.env.HOME = home.dir
    t.after(() => { process.env.HOME = before })
    const added = p.cli("add", pathToFileURL(from.dir).href, "--yes")
    assert.equal(added.code, 0, added.err)
    assert.equal(p.has("hooked"), false)
    assert.equal(p.read(".flows/flows/one.yaml"), flow("one"))
    assert.match(p.read(".flows/packs.lock"), /"type": "git"/)
  })

  test("a pack from git stays at its tag until it is moved, and the lock says which commit", (t) => {
    const p = project(t)
    p.init()
    const from = pack(t)
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.email=a@b", "-c", "user.name=a", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { cwd: from.dir, encoding: "utf8" }).trim()
    git("init", "-q")
    git("add", "-A")
    git("commit", "-qm", "one")
    git("tag", "-a", "v1", "-m", "v1")
    const first = git("rev-parse", "HEAD")
    from.write("flows/one.yaml", flow("newer"))
    git("commit", "-qam", "two")
    const second = git("rev-parse", "HEAD")
    const address = pathToFileURL(from.dir).href
    const locked = () => JSON.parse(p.read(".flows/packs.lock")).packs.demo
    assert.equal(p.cli("add", `${address}#v1`, "--yes").code, 0)
    assert.deepEqual([locked().source, locked().commit], [{ type: "git", location: address, ref: "v1" }, first])
    assert.match(p.cli("packs").out, new RegExp(`from ${address} at v1 \\(${first.slice(0, 12)}\\)`))
    assert.match(p.cli("packs", "update", "demo").out, /up to date/)
    const seen = p.cli("packs", "update", "demo", "--to", second, "--diff", "--dry-run")
    assert.match(seen.out, /replace {3}\.flows\/flows\/one\.yaml/)
    assert.match(seen.out, /^-.*text: "one"[\s\S]*^\+.*text: "newer"/m)
    assert.equal(p.read(".flows/flows/one.yaml"), flow("one"))
    assert.equal(p.cli("packs", "update", "demo", "--to", second, "--yes").code, 0)
    assert.deepEqual([locked().source.ref, locked().commit, p.read(".flows/flows/one.yaml")], [second, second, flow("newer")])
    assert.match(p.cli("packs", "update", "demo", "--to", "nothing").err, /has a tag, branch or commit "nothing"/)
    for (const ref of ["--upload-pack=x", "a..b", ""]) assert.match(p.cli("add", `${address}#${ref}`).err, /not a tag, branch or commit/)
  })

  test("a bad pack.yaml says where", (t) => {
    const p = project(t)
    p.init()
    const from = pack(t, { "pack.yaml": "name: Bad Name\nversion: 1\n" })
    const bad = p.cli("add", from.dir)
    assert.match(bad.err, /pack\.yaml:1:1: name:/)
    assert.match(bad.err, /version/)
    mkdirSync(join(p.dir, "empty"))
    assert.match(p.cli("add", "./empty").err, /no pack\.yaml/)
  })
})

test("a plan is not applied over what changed while the person was asked", (t) => {
  const p = project(t)
  p.init()
  const read = (name: string) => readPack(pack(t, { "pack.yaml": MANIFEST.replace("name: demo", `name: ${name}`), [`flows/${name}.yaml`]: flow(name) }).dir)
  const plan = (name: string) => planAdd(p.dir, readLock(p.dir), read(name), { type: "folder", location: name }, [])
  // Two terminals plan, then both say yes.
  const [first, second] = [plan("first"), plan("second")]
  apply(p.dir, first)
  assert.throws(() => apply(p.dir, second), /changed/)
  assert.deepEqual([...readLock(p.dir).keys()], ["first"])
  // A file written meanwhile by hand is not replaced.
  const third = plan("third")
  p.write(".flows/flows/third.yaml", flow("mine"))
  assert.throws(() => apply(p.dir, third), /changed/)
  assert.equal(p.read(".flows/flows/third.yaml"), flow("mine"))
})
