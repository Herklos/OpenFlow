import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { after, test } from "node:test"
import { startHost } from "../../../src/flow/host/index.ts"
import { findChrome, ROOT } from "../../helpers.ts"
import { openChrome } from "../../ui/chrome-page.ts"
import { FLOW, project, serve } from "./helpers.ts"

const chrome = findChrome()
const NOTES = `version: 1
title: Notes
nodes:
  check: { type: script, run: "exit 1" }
screens:
  - { id: queue, type: board, title: Queue }
`
const DOMAIN = `version: 1
title: Release train
flows: [ship, notes]
screens:
  - { id: work, type: board, title: Work }
  - { id: map, type: graph, title: Map }
  - { id: steps, type: graph, title: Steps, flow: ship }
  - { id: history, type: timeline, title: History }
  - { id: rows, type: table, title: Rows, columns: [{ title: Topic, value: inputs.topic }] }
  - { id: needs, type: needs, title: Needs }
  - { id: links, type: connectors, title: Links }
  - { id: numbers, type: metrics, title: Numbers }
`
/** A screen, the id its view is marked with and a text that shows its data arrived. */
const SCREENS: [string, string, string][] = [
  ["work", "board", "At ask"], ["map", "graph", "Notes"], ["steps", "graph", "1 waiting"], ["history", "timeline", "Now"],
  ["rows", "table", "owls"], ["needs", "needs", "Ship owls?"], ["links", "connectors", "Providers"], ["numbers", "metrics", "Success rate"],
]

test("every screen of a domain draws at desk and phone width, light and dark", { skip: !chrome && "no Chrome" }, async () => {
  execFileSync(process.execPath, [join(ROOT, "scripts/build-app.mjs"), "--app=openflow"], { cwd: ROOT, stdio: "pipe" })
  const p = project({ ship: FLOW, notes: NOTES })
  p.write(".flows/config.yaml", "version: 1\nproviders: { fake: { type: mock } }\n")
  p.write(".flows/domains/release.yaml", DOMAIN)
  const host = await startHost({ root: p.root })
  after(() => host.close())
  const web = await serve(p.root)
  const page = await openChrome(chrome!, "flowscreens")
  after(() => page.close())

  const q = JSON.stringify
  const shows = async (text: string) => assert.ok(await page.until(`document.body.innerText.includes(${q(text)})`), `no "${text}" on the page`)
  const click = async (selector: string, label: string) => assert.ok(await page.until(`(() => {
    const el = [...document.querySelectorAll(${q(selector)})].find((e) => e.getClientRects().length && e.textContent.trim() === ${q(label)})
    el?.click()
    return !!el
  })()`), `no "${label}"`)
  const size = (width: number, height: number) => page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false })
  const origin = new URL(web.url).origin
  const go = (path: string) => page.send("Page.navigate", { url: `${origin}${path}` })

  await size(1280, 800)
  await page.send("Page.navigate", { url: web.url })
  await shows("Domains")
  // Two runs that wait, through the page's own API, and one that fails.
  for (const [flow, inputs] of [["ship", { topic: "owls" }], ["notes", {}]] as const) {
    const res = await fetch(`${origin}/api/flow/gesture`, { method: "POST", headers: { authorization: `Bearer ${web.token}`, origin, "content-type": "application/json" }, body: q({ gesture: { type: "start", flow, inputs } }) })
    assert.equal(res.status, 200, await res.text())
  }
  await shows("Ship owls?")

  const axe = readFileSync(join(ROOT, "node_modules/axe-core/axe.min.js"), "utf8")
  for (const scheme of ["light", "dark"]) {
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }, { name: "prefers-reduced-motion", value: "reduce" }] })
    for (const [width, height] of [[1280, 800], [390, 844]] as const) {
      await size(width, height)
      for (const [id, type, text] of SCREENS) {
        const where = `${id} ${scheme} ${width}`
        await go(`/domain?name=release&screen=${id}`)
        assert.ok(await page.until(`!!document.querySelector('[data-testid="screen-${type}"]') && document.body.innerText.includes(${q(text)})`), `${where} did not draw`)
        const [wide, errors] = await page.read(`[document.documentElement.scrollWidth > innerWidth, [...window.__obRuntimeErrors, ...window.__obScriptErrors]]`) as [boolean, string[]]
        assert.equal(wide, false, `${where} scrolls sideways`)
        assert.deepEqual(errors, [], where)
        await page.read(axe)
        // Left out: the stage's stops name themselves with commas and the provider, which this rule takes as a mismatch.
        const found = await page.read(`axe.run(document, { resultTypes: ["violations"], rules: { "label-content-name-mismatch": { enabled: ${type !== "graph"} } } }).then((r) => r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id + " " + v.nodes.map((n) => n.target.join(" ")).join(", ")))`) as string[]
        assert.deepEqual(found, [], `${where}: ${found.join("; ")}`)
      }
    }
  }

  await size(1280, 800)
  // A declared screen of a flow sits in its tab strip.
  await go("/flow?name=notes")
  await click('[role="radio"]', "Queue")
  assert.ok(await page.until(`!!document.querySelector('[data-testid="screen-board"]')`))

  // Go to finds a screen of a domain.
  await page.read(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))`)
  assert.ok(await page.until(`document.activeElement?.getAttribute("role") === "combobox"`))
  await page.send("Input.insertText", { text: "train history" })
  await click('[role="option"] .label', "Release train: History")
  assert.ok(await page.until(`!!document.querySelector('[data-testid="screen-timeline"]')`))

  // A waiting card is answered where it stands.
  await go("/domain?name=release&screen=work")
  await click(".of-card.waiting button", "Answer")
  await shows("Ship owls?")
  await click('[role="dialog"] button', "Approve")
  assert.ok(await page.until(`!document.querySelector(".of-card.waiting") && !document.querySelector('[role="dialog"]')`), "the card still waits")
})
