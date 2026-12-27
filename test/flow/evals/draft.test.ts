import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { casePath, nameError, parts } from "../../../apps/openflow/src/screens/model/keep-case.ts"
import type { CaseDraftPayload } from "../../../src/flow/web/contract.ts"
import { agent, finished, project, start } from "../run/helpers.ts"
import { call, serve } from "../web/helpers.ts"

test("the page sees the case before it is written, without what is personal or left out", async () => {
  const p = project({ one: `version: 1\ninputs:\n  who: { type: string, personal: true }\n  topic: { type: string }\nnodes:\n  work: ${agent()}\n` })
  const engine = await p.engine()
  const id = await start(engine, "one", { who: "Ann Smithson", topic: "owls" })
  await finished(engine, id)
  const web = await serve(p.root)
  const read = (name = "", omit: string[] = []) => call(web, `/api/flow${casePath(id, "work", name, omit)}`)
  const first: CaseDraftPayload = (await read()).json
  assert.deepEqual([first.name, first.left_out, first.evals, first.created], ["one-work", ["who"], [], true])
  assert.deepEqual(parts(first).map((x) => [x.what, x.name, x.value]), [["input", "topic", "owls"]])
  assert.deepEqual((await read("", ["topic"])).json.holds.inputs, {})
  assert.ok(!existsSync(join(p.root, ".flows/evals")), "a draft writes nothing")

  const kept = await engine.apply({ type: "eval_add", run: id, node: "work", eval: "owls" })
  assert.ok(kept.ok, JSON.stringify(kept))
  assert.match(readFileSync(join(p.root, ".flows/evals/owls.yaml"), "utf8"), /topic: owls/)
  assert.deepEqual((await read()).json.evals, ["owls"])
  const refused = await read("", ["nothing"])
  assert.deepEqual([refused.status, refused.json.error], [422, "invalid_eval"])
  assert.equal((await call(web, `/api/flow/runs/${id}/case/nobody`)).status, 422)
  assert.deepEqual([nameError("a-b"), nameError("a b") !== ""], ["", true])
})
