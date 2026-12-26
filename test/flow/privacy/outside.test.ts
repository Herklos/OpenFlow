import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { buildDigest } from "../../../src/flow/ops/digest.ts"
import { documents } from "../../../src/flow/knowledge/sources.ts"
import { EMAIL, hiring, NAME } from "./fixture.ts"

test("personal values stay out of knowledge, digests and evaluation cases, and are marked in exports", (t) => {
  const p = hiring(t)
  assert.equal(p.cli(["run", "screen", "candidate=CAN-1", `contact=${EMAIL}`, "--title", `${NAME} screening`]).code, 3)

  const text = (fields?: string[]) => documents(p.root, { kind: "candidate", ...(fields ? { fields } : {}) }, []).map((d) => d.load().text).join()
  assert.equal(text(), "CAN-1\nrole: cook\n\n")
  assert.match(text(["email", "role"]), new RegExp(`email: ${EMAIL}`))

  const digest = buildDigest(p.root, "2000-01-01", new Date())!
  assert.ok(!digest.text.includes(NAME), digest.text)
  assert.match(digest.text, /\(personal\) screening.*Invite \(personal\)\?/)

  const csv = p.ok("records", "export", "candidate")
  assert.match(csv, /name \(personal\),email \(personal\),role/)
  p.write("back.csv", csv)
  assert.match(p.ok("records", "import", "back.csv", "--kind", "candidate", "--key", "id", "--dry-run"), /0 to change|same|unchanged/i)

  const [run] = readdirSync(join(p.root, ".flows/runs"))
  p.ok("decide", run!, "approve")
  const added = p.ok("eval", "add", run!, "think", "--omit", "read")
  assert.match(added, /left out: contact, read/)
  const file = readFileSync(join(p.root, ".flows/evals/screen-think.yaml"), "utf8")
  assert.ok(!file.includes(NAME) && !file.includes(EMAIL), file)
})
