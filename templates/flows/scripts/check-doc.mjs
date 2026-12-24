// Checks the Markdown on stdin: relative links resolve, `Depends on:` names exist and form no cycle,
// Uses scripts/graph.mjs (named here so that `openflow init --template` copies it).
// `Date:` lines are real dates in dependency order, and every epic states its acceptance.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { order } from "./graph.mjs"

const text = readFileSync(0, "utf8")
const problems = []
if (!text.trim()) problems.push("the document is empty")

for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
  if (/^([a-z][a-z0-9+.-]*:|#)/i.test(target)) continue
  const path = target.split("#")[0]
  // A saved document lives two folders down (docs/<kind>/), so both readings of a link count.
  if (!existsSync(path) && !existsSync(join("docs/any", path)) && !existsSync(path.replace(/^(\.\.\/)+/, ""))) {
    problems.push(`link does not resolve: ${target}`)
  }
}

const items = []
for (const block of text.split(/^## +/m).slice(1)) {
  const [title, ...lines] = block.split("\n")
  const field = (name) => lines.map((line) => new RegExp(`^[-* ]*${name}: *(.*)$`, "i").exec(line)?.[1]?.trim()).find((v) => v !== undefined)
  const name = title.trim().replace(/^epic: */i, "")
  if (/^epic:/i.test(title.trim()) && !field("Acceptance")) problems.push(`epic "${name}" has no "Acceptance:" line`)
  const date = field("Date")
  if (date !== undefined) {
    const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date)
    if (!real) problems.push(`"${name}" has an invalid date: ${date}`)
  }
  const depends = (field("Depends on") ?? "").split(",").map((d) => d.trim()).filter((d) => d && !/^(none|nothing|-)$/i.test(d))
  items.push({ name, date, depends })
}

if (items.some((item) => item.depends.length)) {
  try {
    order(items, (item) => item.name, (item) => item.depends)
  } catch (error) {
    problems.push(error.message)
  }
  for (const item of items) {
    for (const other of items.filter((o) => item.depends.includes(o.name))) {
      if (item.date && other.date && item.date < other.date) problems.push(`"${item.name}" is dated before "${other.name}", which it depends on`)
    }
  }
}

if (problems.length) {
  console.error(problems.join("\n"))
  process.exit(1)
}
