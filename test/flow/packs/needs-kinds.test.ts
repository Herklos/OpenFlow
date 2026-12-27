import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { project } from "./helpers.ts"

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
})
