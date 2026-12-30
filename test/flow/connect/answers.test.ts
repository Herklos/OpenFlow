// What a service answers reaches the run as it was sent, or as a file: nothing is changed or dropped without a word.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { answerText, parseAnswer } from "../../../src/flow/connect/answer.ts"
import { runsDir } from "../../../src/flow/run/journal.ts"
import { finished, project, start } from "../run/helpers.ts"
import { FAKE, server } from "./helpers.ts"

test("text is read in the character set the server names", () => {
  assert.equal(answerText(Buffer.from("caf\xe9", "latin1"), "text/plain; charset=ISO-8859-1"), "café")
  assert.equal(answerText(Buffer.from("caf\xe9 \x80", "latin1"), "text/html"), "café €")
  assert.equal(answerText(Buffer.from("café"), "text/plain; charset=\"utf-8\""), "café")
  assert.equal(answerText(Buffer.from("\uFEFF{}"), "application/json"), "{}")
  assert.equal(answerText(Buffer.from("ok"), "text/plain; charset=made-up"), "ok")
  assert.equal(answerText(Buffer.from("ok"), null), "ok")
  assert.equal(answerText(Buffer.from([37, 80, 68, 70, 0, 255]), "application/pdf"), undefined)
  assert.equal(answerText(Buffer.from([1, 0, 2]), null), undefined)
})

test("a whole number that does not fit stays as it was written", () => {
  assert.deepEqual(parseAnswer('{"id":12345678901234567890,"n":-9007199254740993,"ok":9007199254740991,"part":0.12345678901234567,"s":"12345678901234567890"}'),
    { id: "12345678901234567890", n: "-9007199254740993", ok: 9007199254740991, part: 0.12345678901234567, s: "12345678901234567890" })
  assert.throws(() => parseAnswer("{1234567890123456"))
})

test("an answer that is no text is kept as a file, and a kept file may be large", async () => {
  const api = await server((seen, res) => {
    if (seen.url === "/big") return void res.end(Buffer.alloc(6 * 1024 * 1024, 65))
    if (seen.url === "/id") return void res.writeHead(200, { "content-type": "application/json" }).end('{"id":12345678901234567890}')
    res.writeHead(200, { "content-type": "application/pdf", "content-disposition": "attachment; filename=\"x.pdf\"; filename*=UTF-8''r%C3%A9%2F..%2Fa.pdf" }).end(Buffer.from([37, 80, 68, 70, 0, 255]))
  })
  const made = project({ f: `version: 1\nnodes:\n  pdf: { type: http, url: "${api.url}/pdf" }\n  big: { type: http, url: "${api.url}/big", output_as: file }\n  id: { type: http, url: "${api.url}/id" }\n` })
  const engine = await made.engine()
  const id = await start(engine, "f")
  const run = await finished(engine, id)
  assert.equal(run.status, "succeeded")
  const kept = run.nodes.pdf!.artifacts![0]!
  assert.deepEqual((run.nodes.pdf!.output as { body: unknown }).body, { name: kept.name, path: kept.path, size: 6, type: "application/pdf" })
  assert.equal(kept.path, "files/pdf/1/r_.._a.pdf")
  assert.deepEqual([...readFileSync(join(runsDir(made.root), id, kept.path))], [37, 80, 68, 70, 0, 255])
  assert.equal(run.nodes.big!.artifacts![0]!.size, 6 * 1024 * 1024)
  assert.deepEqual((run.nodes.id!.output as { body: unknown }).body, { id: "12345678901234567890" })
  assert.deepEqual(Object.keys(run.nodes.id!.output as object), ["status", "body", "headers"])
})

test("pictures and files in the answer of a tool are kept with the run", async () => {
  process.env.ANSWERS_TOKEN = "secret-in-a-file"
  const made = project({ f: "version: 1\nnodes:\n  t: { type: tool, connection: s, tool: files }\n" },
    `secrets: { key: { env: ANSWERS_TOKEN } }\nconnections:\n  s: { type: mcp, command: [${JSON.stringify(process.execPath)}, ${JSON.stringify(FAKE)}, new], env: { TOKEN: "\${{ secret.key }}" } }\n`)
  const engine = await made.engine()
  const id = await start(engine, "f")
  const run = await finished(engine, id)
  assert.equal(run.status, "succeeded", JSON.stringify(run.nodes.t!.error))
  const output = run.nodes.t!.output as { text: string; files: { name: string; path: string }[]; links: unknown; left_out?: unknown }
  assert.equal(output.text, "a chart")
  assert.deepEqual(output.files.map((file) => file.name), ["image-2.png", "r_sum_.txt", "resource-4"])
  assert.deepEqual(output.links, [{ name: "more", uri: "https://example.test/more" }])
  assert.equal(output.left_out, undefined)
  const at = (n: number) => readFileSync(join(runsDir(made.root), id, output.files[n]!.path))
  assert.deepEqual([...at(0)], [137, 80, 78, 71, 0])
  assert.equal(at(1).toString(), "inside ***")
  assert.deepEqual(run.nodes.t!.artifacts!.map((file) => file.name), ["image-2.png", "r_sum_.txt", "resource-4"])
})
