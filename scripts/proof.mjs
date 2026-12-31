// Shows OpenFlow's own page, for the `proof` command of build-task: a small project is made in a temporary folder, and
// each address is taken at phone and desktop width, light and dark, into $PROOF_DIR. The mock provider answers.
//   node scripts/proof.mjs [--empty] [--pack <name>]... [address]...      such as "/records?kind=task"
// It prints what a picture does not say, and fails on it: errors of the page, and a page wider than its window.
// Needs `npm run build` and Chrome (CHROME names one).
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { launchChrome, metrics, png } from "./readme-shots/chrome.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: { empty: { type: "boolean" }, pack: { type: "string", multiple: true } } })
const bin = join(import.meta.dirname, "../bin/openflow")
const out = process.env.PROOF_DIR || mkdtempSync(join(tmpdir(), "openflow-proof-"))
const dir = mkdtempSync(join(tmpdir(), "openflow-proof-project-"))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function cli(...args) {
  const r = spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: "utf8" })
  // 3: a run that waits for a person.
  if (r.status !== 0 && r.status !== 3) throw new Error(`openflow ${args.join(" ")} ended with ${r.status}: ${r.stdout}${r.stderr}`)
}

function seed() {
  cli("init", "--provider", "mock")
  for (const pack of values.pack ?? ["development"]) cli("add", pack, "--yes")
  if (values.empty) return
  cli("run", "hello")
  if (values.pack) return
  cli("record", "new", "task", "title=Say in the help how to undo", "priority=high", "done_when=The help names the command")
  cli("record", "new", "task", "title=A task with a long title, to see where the line breaks on a narrow screen", "due=2020-01-31", "--body", "Something to do.")
  cli("run", "development-next")
}

/** Waits until the page has text and has stopped changing, so that no picture shows half a page. */
async function settled(session) {
  let last = ""
  for (let same = 0, tries = 0; same < 3; tries++) {
    if (tries > 100) return false
    await sleep(100)
    const now = String(await session.evalJs("document.body.innerText"))
    same = now.trim() && now === last ? same + 1 : 0
    last = now
  }
  return true
}

let server
let session
const wrong = []
try {
  seed()
  server = spawn(process.execPath, [bin, "web", "--port", "0"], { cwd: dir, stdio: ["ignore", "pipe", "inherit"] })
  const address = await new Promise((resolve, reject) => {
    let said = ""
    server.stdout.on("data", (chunk) => { const url = /http:\/\/\S+/.exec(said += chunk)?.[0]; if (url) resolve(new URL(url)) })
    server.on("exit", (code) => reject(new Error(`openflow web ended with ${code}: ${said}`)))
  })
  session = await launchChrome()
  session.ws.addEventListener("message", (event) => {
    const { method, params } = JSON.parse(event.data)
    if (method === "Runtime.exceptionThrown") wrong.push(`error of the page: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`)
    if (method === "Runtime.consoleAPICalled" && params.type === "error") wrong.push(`error in the console: ${params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 300)}`)
  })
  mkdirSync(out, { recursive: true })
  await session.send("Page.navigate", { url: address.href })
  await settled(session)
  for (const path of positionals.length ? positionals : ["/", "/domain?name=development", "/records?kind=task", "/flow?name=development-task", "/runs"]) {
    for (const [width, height] of [[390, 844], [1280, 800]]) for (const theme of ["light", "dark"]) {
      const name = `${path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "overview"}-${width}-${theme}`
      await metrics(session.send, width, height, 1)
      await session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] })
      await session.send("Page.navigate", { url: new URL(path, address.origin).href })
      const still = await settled(session)
      if (!still) wrong.push(`${name}: the page stays empty or never comes to rest`)
      const wide = await session.evalJs("document.documentElement.scrollWidth - window.innerWidth")
      if (wide > 0) wrong.push(`${name}: the page is ${wide} px wider than its window`)
      writeFileSync(join(out, `${name}.png`), await png(session.send))
      if (width === 390 && theme === "light") console.log(`${path}: "${String(await session.evalJs("(document.querySelector('h1,[role=heading]') ?? document.body).innerText")).split("\n")[0]}"`)
    }
  }
  console.log(`pictures at 390 and 1280 px, light and dark${process.env.PROOF_DIR ? "" : `: ${out}`}`)
} finally {
  await session?.stop()
  server?.kill()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
for (const line of new Set(wrong)) console.error(line)
process.exitCode = wrong.length ? 1 : 0
