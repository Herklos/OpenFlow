import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { after, test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { findChrome, ROOT } from "../../helpers.ts"
import { openChrome } from "../../ui/chrome-page.ts"
import { project, serve } from "./helpers.ts"

const chrome = findChrome()
const FLOW = `version: 1
title: Ship it
inputs:
  topic: { type: string, required: true }
nodes:
  draft: { type: agent, prompt: "Write about {{ inputs.topic }}" }
  ask: { type: human, prompt: "Ship {{ inputs.topic }}?" }
edges:
  - draft -> ask
`

test("the page starts a run, follows it, answers it and saves the flow", { skip: !chrome && "no Chrome" }, async () => {
  execFileSync(process.execPath, [join(ROOT, "scripts/build-app.mjs"), "--app=openflow"], { cwd: ROOT, stdio: "pipe" })
  const p = project({ ship: FLOW })
  mkdirSync(join(p.root, "mock"), { recursive: true })
  writeFileSync(join(p.root, "mock/steps.json"), JSON.stringify([{ match: "draft", delay_ms: 1500, reply: "drafted" }]))
  p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock, script: mock/steps.json } }\n")
  const host = await startHost({ root: p.root })
  after(() => host.close())
  const web = await serve(p.root)
  const page = await openChrome(chrome!, "flowweb")
  after(() => page.close())

  const q = JSON.stringify
  const shows = async (text: string) => assert.ok(await page.until(`document.body.innerText.includes(${q(text)})`), `no "${text}" on the page`)
  const node = async (id: string, status: string) => assert.ok(await page.until(`(document.querySelector('[data-testid="node-${id}"]')?.innerText ?? "").includes(${q(status)})`), `${id} is not ${status}`)
  const click = async (label: string) => assert.ok(await page.until(`(() => {
    const el = [...document.querySelectorAll("button,[role=button],[role=tab],[role=radio]")].filter((e) => e.getClientRects().length && !e.disabled && e.getAttribute("aria-disabled") !== "true" && [e.getAttribute("aria-label"), e.innerText.trim()].includes(${q(label)})).at(-1)
    el?.click()
    return !!el
  })()`), `no button "${label}"`)
  const type = async (selector: string, value: string) => assert.ok(await page.until(`(() => {
    const el = document.querySelector(${q(selector)})
    if (!el) return false
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${q(value)})
    el.dispatchEvent(new Event("input", { bubbles: true }))
    return true
  })()`), `no field ${selector}`)

  await page.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await page.send("Page.navigate", { url: web.url })
  await shows("Ship it")
  assert.equal(await page.read("location.hash"), "")
  await click("Run ship")
  await type('[aria-label="topic"]', "owls")
  await click("Start run")
  await node("draft", "Running")
  // Nothing is reloaded from here on: the changes arrive over the stream.
  await node("draft", "Succeeded")
  await node("ask", "Waiting")
  await shows("Ship owls?")
  await click("Approve")
  await node("ask", "Succeeded")

  await page.read(`document.querySelector('a[aria-label="OpenFlow, flows"]').click()`)
  await shows("Last run")
  await page.read(`document.querySelector('a[href="/flow?name=ship"]').click()`)
  await click("YAML")
  await type("textarea", FLOW.replace("Ship it", "Shipped from the page"))
  await click("Save")
  await shows("Shipped from the page")
  await shows("Saved.")
  assert.match(readFileSync(join(p.root, ".flows/flows/ship.yaml"), "utf8"), /Shipped from the page/)
  assert.deepEqual(await page.read("[window.__obRuntimeErrors, window.__obScriptErrors]"), [[], []])
})
