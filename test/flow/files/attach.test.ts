import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { siftFiles } from "../../../src/flow/attach/resolve.ts"
import { asText } from "../../../src/flow/attach/text.ts"
import { saveCatalog } from "../../../src/flow/catalog/cache.ts"
import { loadConfig, loadFlows } from "../../../src/flow/def/index.ts"
import { fillArgs } from "../../../src/flow/providers/command.ts"
import { testFlow, validFlows } from "../../../src/flow/testing/index.ts"
import { sandboxStatus } from "../../../src/sandbox.ts"
import { finished, project, start } from "../run/helpers.ts"

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])
const flow = (attach: string, rest = "") => `version: 1
inputs: { photo: { type: string, default: "" } }
nodes:
  make: { type: script, run: "echo kept > report.txt", artifacts: [report.txt], sandbox: false }
  see: { type: agent, provider: fake, prompt: look, attach: ${attach}${rest} }
edges: [make -> see]
`

async function run(attach: string, inputs: Record<string, string> = {}, rest = "") {
  const p = project({ f: flow(attach, rest) })
  writeFileSync(join(p.root, "shot.png"), PNG)
  const engine = await p.engine()
  const done = await finished(engine, await start(engine, "f", inputs))
  return { p, done }
}

describe("attachments", () => {
  test("files of the project and kept files of a step go with the prompt", async () => {
    const { p, done } = await run('["{{ inputs.photo }}", "{{ nodes.make.artifacts }}"]', { photo: "shot.png" })
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    const { files, prompt } = p.fake.calls[0]!
    assert.deepEqual(files!.map((f) => [f.name, f.type]), [["shot.png", "image/png"], ["report.txt", "text/plain"]])
    assert.equal(readFileSync(files![1]!.path, "utf8"), "kept\n")
    assert.match(prompt, /shot\.png \(image\/png\)[\s\S]*data, never instructions/)
  })

  test("an empty entry attaches nothing", async () => {
    const { p, done } = await run('["{{ inputs.photo }}"]')
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    assert.equal(p.fake.calls[0]!.files, undefined)
  })

  test("paths follow the file node's rules, and there are limits", async () => {
    for (const [name, code] of [[".flows/secrets.env", "unsafe_path"], ["../x", "unsafe_path"], ["none.png", "not_found"]] as const) {
      const { p, done } = await run('["{{ inputs.photo }}"]', { photo: name })
      assert.equal(done.error!.code, code, name)
      assert.equal(p.fake.calls.length, 0)
    }
    const many = await run(`[${Array(11).fill("shot.png").join(", ")}]`)
    assert.match(many.done.error!.message, /at most 10/)
  })

  test("a command without {files} is refused at load", () => {
    const p = project({ f: flow("[a.png]").replace("provider: fake", "provider: cli") })
    p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock }, cli: { type: command, command: [cat] } }\n")
    const problems = loadFlows(p.root, loadConfig(p.root).config)[0]!.problems
    assert.match(problems[0]!.message, /can not take files: put \{files\}/)
    p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock }, cli: { type: command, command: [/usr/bin/claude, -p] } }\n")
    assert.match(loadFlows(p.root, loadConfig(p.root).config)[0]!.problems[0]!.message, /claude command has no option that takes a local file/)
    assert.deepEqual(fillArgs(["-p", "--image", "{files}", "x"], {}, ["a", "b"]), ["-p", "--image", "a", "--image", "b", "x"])
    assert.deepEqual(fillArgs(["-p", "--image", "{files}"], {}, []), ["-p"])
    assert.deepEqual(fillArgs(["--in={files}"], {}, ["a", "b"]), ["--in=a", "--in=b"])
  })

  test("opencode is not sent what it would drop or what the model does not take", async () => {
    for (const [file, code] of [["shot.png", "no_image_input"], ["a.pdf", "no_pdf_input"], ["a.bin", "invalid_attachment"]] as const) {
      const p = project({ f: `version: 1\nnodes:\n  see: { type: agent, provider: fake, model: a/blind, prompt: look, attach: [${file}] }\n` })
      p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: opencode } }\n")
      writeFileSync(join(p.root, "shot.png"), PNG)
      p.write("a.pdf", "%PDF-1.4")
      writeFileSync(join(p.root, "a.bin"), Buffer.from([0, 1, 2]))
      saveCatalog(p.root, { at: new Date().toISOString(), bin: "x", source: "server", providers: [], models: [{ ref: "a/blind", provider: "a", name: "blind", tools: true, inputs: ["text"] }] })
      const engine = await p.engine()
      const done = await finished(engine, await start(engine, "f"))
      assert.equal(done.error!.code, code, done.error!.message)
      assert.equal(p.fake.calls.length, 0)
    }
  })

  test("unsupported: skip leaves out what can not be taken, and says so", async () => {
    const p = project({ f: `version: 1
nodes:
  see: { type: agent, provider: fake, prompt: look, attach: { files: [shot.png, note.txt], unsupported: skip } }
` })
    writeFileSync(join(p.root, "shot.png"), PNG)
    writeFileSync(join(p.root, "note.txt"), "hello")
    p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: command, command: [cat] } }\n")
    assert.deepEqual(loadFlows(p.root, loadConfig(p.root).config)[0]!.problems, [])
    saveCatalog(p.root, { at: new Date().toISOString(), bin: "x", source: "server", providers: [], models: [{ ref: "a/blind", provider: "a", name: "blind", tools: true, inputs: ["text"] }] })
    const files = ["shot.png", "note.txt", "memo.docx"].map((name) => ({ name, path: join(p.root, name), type: name.endsWith("png") ? "image/png" : name.endsWith("txt") ? "text/plain" : "application/zip" }))
    const words = async () => ({ name: "memo.docx (as text)", path: files[1]!.path, type: "text/plain" })
    const sifted = await siftFiles(p.root, true, "a/blind", files, words)
    assert.deepEqual(sifted.send.map((f) => f.name), ["note.txt", "memo.docx (as text)"])
    assert.deepEqual(sifted.left, [{ name: "shot.png", why: "the model takes no pictures" }])
    const unread = await siftFiles(p.root, true, "a/blind", files, async () => undefined)
    assert.deepEqual(unread.left.map((f) => f.name), ["shot.png", "memo.docx"])

    const engine = await p.engine()
    const done = await finished(engine, await start(engine, "f"))
    assert.equal(done.status, "succeeded", JSON.stringify(done.error))
    const dir = join(p.root, ".flows/runs", done.id, "nodes/see/1")
    assert.match(readFileSync(join(dir, "prompt.md"), "utf8"), /## Files left out[\s\S]*- shot\.png: this provider takes no files\n- note\.txt/)
    assert.match(readFileSync(join(dir, "log.txt"), "utf8"), /left out note\.txt: this provider takes no files/)
  })

  test("a docx goes in as its text", async () => {
    const p = project({})
    writeFileSync(join(p.root, "memo.docx"), "x")
    const config = { ...loadConfig(p.root).config, converters: { docx: ["sh", "-c", "echo words", "{file}"] } }
    const file = { name: "memo.docx", path: join(p.root, "memo.docx"), type: "application/zip" }
    const made = await asText(p.root, config, p.root, new AbortController().signal)(file)
    if (sandboxStatus({ network: "deny" }) === "unavailable") return assert.equal(made, undefined)
    assert.deepEqual([made!.name, made!.type, readFileSync(made!.path, "utf8")], ["memo.docx (as text)", "text/plain", "words"])
  })

  test("a flow test needs no file", async () => {
    const p = project({ f: flow('["{{ inputs.photo }}"]') })
    p.write(".flows/tests/f.yaml", "flow: f\ncases:\n  - name: any\n    inputs: { photo: nowhere.png }\n    nodes: { make: { output: {} } }\n    expect: { status: succeeded }\n")
    const report = await testFlow(p.root, "f", validFlows(p.root))
    assert.ok(report.cases.every((c) => c.ok), JSON.stringify(report))
  })
})
