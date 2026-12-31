// Shows OpenFlow's own page, for the `proof` command of build-task: a small project is made in a temporary folder, and
// each address is taken at phone and desktop width, light and dark, into $PROOF_DIR. The mock provider answers.
//   node scripts/proof.mjs [--empty] [--pack <name>]... [address]...      such as "/records?kind=task"
//   node scripts/proof.mjs --pages <folder>     the HTML files of a folder instead, as for the designs of `design-options`
// It prints what a picture does not say, and fails on it: an address that shows nothing, errors of the page, and a page
// wider than its window.
// Needs `npm run build` and Chrome (CHROME names one).
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import { launchChrome, metrics, png } from "./readme-shots/chrome.mjs"

const { values, positionals } = parseArgs({ allowPositionals: true, options: { empty: { type: "boolean" }, pages: { type: "string" }, pack: { type: "string", multiple: true } } })
const bin = join(import.meta.dirname, "../bin/openflow")
const out = process.env.PROOF_DIR || mkdtempSync(join(tmpdir(), "openflow-proof-"))
const dir = mkdtempSync(join(tmpdir(), "openflow-proof-project-"))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function cli(...args) {
  const r = spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: "utf8" })
  // 3: a run that waits for a person.
  if (r.status !== 0 && r.status !== 3) throw new Error(`openflow ${args.join(" ")} ended with ${r.status}: ${r.stdout}${r.stderr}`)
}

// What a pack is shown with: records to make, and a flow to run up to its question.
const SEED = {
  development: { records: [["task", "title=Say in the help how to undo", "priority=high", "done_when=The help names the command"], ["task", "title=A task with a long title, to see where the line breaks on a narrow screen", "due=2020-01-31", "--body", "Something to do."], ["milestone", "title=Release v1.2.0", "version=v1.2.0", "status=active", "done_when=People can export their list"]], run: "development-next" },
  product: { records: [["idea", "title=Export to a file", "mentions=4"], ["feedback", "title=The total is cut off on a phone", "status=defect", "severity=high"], ["persona", "title=Bookkeeper of a small firm", "goal=Close the month by the fifth", "assumptions=2", "review_on=2020-01-31", "--body=- Exports each month (FBK-1)\n- Works on a phone (assumption)"], ["brief", "title=Export to a file", "idea=IDEA-1"]], run: "persona-review", inputs: ["persona=PSA-1"], reply: { situation: "Keeps the books of three small firms, mostly in the evening.", goal: "Close the month by the fifth.", statements: [{ text: "Checks totals on a phone", feedback: ["FBK-1"] }, { text: "Exports to a spreadsheet each month", feedback: [] }] } },
}

function seed() {
  cli("init", "--provider", "mock")
  const packs = values.pack ?? ["development"]
  for (const pack of packs) cli("add", pack, "--yes")
  if (values.empty) return
  cli("run", "hello")
  for (const pack of packs) {
    for (const record of SEED[pack]?.records ?? []) cli("record", "new", ...record)
    const { run, inputs = [], reply } = SEED[pack] ?? {}
    if (reply) {
      writeFileSync(join(dir, "replies.json"), JSON.stringify([{ reply }]))
      const config = join(dir, ".flows/config.yaml")
      writeFileSync(config, readFileSync(config, "utf8").replace(/^( *)type: mock$/m, "$1type: mock\n$1script: replies.json"))
    }
    if (run) cli("run", run, ...inputs)
  }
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
  if (!values.pages) seed()
  server = values.pages ? undefined : spawn(process.execPath, [bin, "web", "--port", "0"], { cwd: dir, stdio: ["ignore", "pipe", "inherit"] })
  const address = server && await new Promise((resolve, reject) => {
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
  if (address) {
    await session.send("Page.navigate", { url: address.href })
    await settled(session)
  }
  const pages = values.pages && readdirSync(values.pages).filter((name) => name.endsWith(".html")).sort()
  for (const path of pages || (positionals.length ? positionals : ["/", "/domain?name=development", "/records?kind=task", "/flow?name=development-task", "/runs"])) {
    for (const [width, height] of [[390, 844], [1280, 800]]) for (const theme of ["light", "dark"]) {
      const name = `${path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "overview"}-${width}-${theme}`
      await metrics(session.send, width, height, 1)
      await session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] })
      await session.send("Page.navigate", { url: address ? new URL(path, address.origin).href : pathToFileURL(resolve(values.pages, path)).href })
      const still = await settled(session)
      if (!still) wrong.push(`${name}: the page stays empty or never comes to rest`)
      const refused = address && /Could not load this.*|There is no kind called.*|Page not found/.exec(String(await session.evalJs("document.body.innerText")))?.[0]
      if (refused) wrong.push(`${path}: ${refused}`)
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
