// The reference: docs/FLOWS.md names every page of docs/flows/, and each link in them leads to a heading that is there.
import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

const DOCS = join(import.meta.dirname, "../../../docs")
const pages = [join(DOCS, "FLOWS.md"), ...readdirSync(join(DOCS, "flows")).map((f) => join(DOCS, "flows", f))]
const prose = (file: string) => readFileSync(file, "utf8").replace(/^```[\s\S]*?^```$/gm, "")
const anchors = (file: string) => [...prose(file).matchAll(/^#+ (.*)$/gm)].map((m) => m[1]!.toLowerCase().replace(/[^\p{L}\p{N}_\- ]/gu, "").replaceAll(" ", "-"))

test("FLOWS.md names every page of the reference", () => {
  const index = prose(pages[0]!)
  for (const f of readdirSync(join(DOCS, "flows"))) assert.ok(index.includes(`](flows/${f})`), f)
})

test("the links of the reference lead somewhere", () => {
  let seen = 0
  for (const page of pages) {
    for (const [, target] of prose(page).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https?:/.test(target!)) continue
      const [path, anchor] = target!.split("#")
      const file = path ? resolve(dirname(page), path) : page
      assert.ok(existsSync(file), `${page}: ${target}`)
      if (anchor) assert.ok(anchors(file).includes(anchor), `${page}: ${target} has no such heading`)
      seen++
    }
  }
  assert.ok(seen > 30, String(seen))
})
