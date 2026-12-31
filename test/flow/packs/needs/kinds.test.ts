import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { MANIFEST, pack, project } from "../helpers.ts"

const CONTACT = ".flows/kinds/contact.yaml"

describe("needs_kinds", () => {
  test("init writes the contact kind once for the packs that need it, and no pack owns it", async (t) => {
    const p = project(t)
    const start = await p.start("init", "--pack", "support", "--pack", "sales", "--provider", "mock")
    assert.equal(start.code, 0, start.out + start.err)
    assert.equal(start.out.match(/kinds\/contact\.yaml/g)?.length, 1, start.out)
    assert.doesNotMatch(readFileSync(join(p.dir, ".flows/packs.lock"), "utf8"), /contact\.yaml/)
    assert.equal(p.cli("validate").code, 0)
    const made = p.cli("record", "new", "contact", "name=Zoé Durand", "email=zoe@example.org")
    assert.equal(made.code, 0, made.err)
    assert.equal(p.cli("record", "new", "ticket", "title=leak", "person=CON-1").code, 0)
    assert.equal(p.cli("packs", "remove", "sales", "--yes").code, 0)
    assert.ok(p.has(CONTACT))
  })

  test("a contact kind of the project's own is left as it is", (t) => {
    const p = project(t)
    assert.equal(p.cli("init", "--provider", "mock").code, 0)
    const own = "version: 1\nprefix: PPL\nstatuses: [ok]\nfields: {}\n"
    p.write(CONTACT, own)
    const added = p.cli("add", "support", "--yes")
    assert.equal(added.code, 0, added.err + added.out)
    assert.equal(readFileSync(join(p.dir, CONTACT), "utf8"), own)
    assert.equal(p.cli("validate").code, 0)
  })

  const PLANS = MANIFEST + "needs_kinds: [task]\n"
  const ADDS_TASK = "version: 1\nnodes:\n  add: { type: record, action: create, kind: task, fields: { title: Send the quote, due: 2027-01-08 } }\n"
  const kind = (name: string) => `.flows/kinds/${name}.yaml`

  test("a kind brings the shipped ones it links to, when a pack is added and when it is updated", (t) => {
    const p = project(t)
    p.init()
    const from = pack(t)
    assert.equal(p.cli("add", from.dir, "--yes").code, 0)
    assert.equal(p.has(kind("task")), false)
    from.write("pack.yaml", PLANS.replace("1.0.0", "1.1.0"))
    from.write("flows/one.yaml", ADDS_TASK)
    const updated = p.cli("packs", "update", "demo", "--yes")
    assert.equal(updated.code, 0, updated.err)
    for (const name of ["task", "milestone", "project"]) {
      assert.ok(p.has(kind(name)), name)
      assert.equal(updated.out.split(kind(name)).length, 2, `${name} is named once: ${updated.out}`)
      assert.doesNotMatch(p.read(".flows/packs.lock"), new RegExp(`kinds/${name}`))
    }
    assert.doesNotMatch(updated.out + updated.err, /lacks/)
    assert.equal(p.cli("validate").code, 0)

    const other = project(t)
    other.init()
    assert.equal(other.cli("add", from.dir, "--yes").code, 0)
    for (const name of ["task", "milestone", "project"]) assert.ok(other.has(kind(name)), name)
  })

  test("a task kind of the project's own stays, brings nothing, and add and update say which fields it lacks for which flow", (t) => {
    const p = project(t)
    p.init()
    const own = "version: 1\nprefix: TODO\nstatuses: [ok]\nfields: { who: { type: string } }\n"
    p.write(kind("task"), own)
    const from = pack(t, { "pack.yaml": PLANS, "flows/one.yaml": ADDS_TASK })
    const lacks = /keep +\.flows\/kinds\/task\.yaml: your own kind; it lacks due, which the flow one writes: that flow does not run until you add it/
    const dry = p.cli("add", from.dir, "--dry-run")
    assert.match(dry.out, lacks)
    const added = p.cli("add", from.dir, "--yes")
    assert.equal(added.code, 0, added.err)
    assert.match(added.err, /flows\/one\.yaml.*kind "task" has no field "due"/)
    assert.equal(p.read(kind("task")), own)
    assert.equal(p.has(kind("milestone")), false)
    assert.equal(p.cli("run", "one").code, 1)
    assert.equal(p.cli("run", "two").code, 0, "the other flows of the pack work")
    from.write("flows/two.yaml", ADDS_TASK)
    assert.match(p.cli("packs", "update", "--yes").out, /it lacks due, which the flows one, two write: those flows do not run until you add it/)

    p.write(kind("task"), own.replace("fields: {", "fields: { due: { type: string, format: date },"))
    assert.equal(p.cli("validate").code, 0)
    assert.equal(p.cli("run", "one").code, 0)
    assert.match(p.cli("records", "task").out, /TODO-1/)
  })

  test("a milestone kind of the project's own is what a shipped task links to", (t) => {
    const p = project(t)
    p.init()
    const own = "version: 1\nprefix: GOAL\nstatuses: [open]\nfields: {}\n"
    p.write(kind("milestone"), own)
    assert.equal(p.cli("add", pack(t, { "pack.yaml": PLANS }).dir, "--yes").code, 0)
    assert.equal(p.read(kind("milestone")), own)
    assert.equal(p.cli("validate").code, 0)
    assert.equal(p.cli("record", "new", "milestone", "title=Launch").code, 0)
    assert.equal(p.cli("record", "new", "task", "title=Book the hall", "milestone=GOAL-1").code, 0)
  })

  test("a shipped kind whose prefix another kind has is not written over it", (t) => {
    const p = project(t)
    p.init()
    p.write(kind("todo"), "version: 1\nprefix: TASK\nstatuses: [open]\nfields: {}\n")
    const from = pack(t, { "pack.yaml": PLANS })
    const refused = p.cli("add", from.dir, "--yes")
    assert.equal(refused.code, 1)
    assert.match(refused.err, /the kind "task".*prefix TASK.*your kind "todo"/)
    assert.equal(p.has(kind("task")), false)
    assert.equal(p.cli("validate").code, 0)
  })
})

describe("the shipped project, milestone and task", () => {
  test("hold an action from a meeting and a change to software, and read well in a list", (t) => {
    const p = project(t)
    p.init()
    assert.equal(p.cli("add", pack(t, { "pack.yaml": MANIFEST + "needs_kinds: [task]\n" }).dir, "--yes").code, 0)
    const make = (...args: string[]) => {
      const made = p.cli("record", "new", ...args)
      assert.equal(made.code, 0, made.err)
    }
    make("project", "title=New shop", "goal=Sell online", "owner=Ann", "starts=2027-01-04", "ends=2027-06-30", "budget=12000", "currency=USD", "budget_hours=300")
    make("milestone", "title=Shop is open", "project=PROJ-1", "done_when=A stranger can buy a book", "due=2027-03-31")
    make("task", "title=Send the quote", "owner=Ann", "due=2027-01-08")
    make("task", "title=Keep the cart after signing in", "project=PROJ-1", "milestone=MIL-1", "done_when=The cart test passes", "estimate=6", "needs=TASK-1", "--body", "It is emptied now.")
    assert.equal(p.cli("record", "set", "TASK-2", "waits_for=the quote", "--status", "blocked").code, 0)
    assert.equal(p.cli("record", "set", "TASK-1", "done_on=2027-01-07", "result=Accepted", "--status", "done").code, 0)
    assert.equal(p.cli("record", "set", "PROJ-1", "--status", "on_hold").code, 0)
    const list = p.cli("records", "task").out
    assert.match(list, /^TASK-1 +done +Send the quote {2}\(owner=Ann due=2027-01-08 priority=normal/m)
    assert.match(list, /^TASK-2 +blocked +Keep the cart after signing in/m)
    assert.equal(p.cli("records", "check").code, 0)
    assert.equal(p.cli("record", "new", "project", "title=x", "budget=-1").code, 1)
  })
})
