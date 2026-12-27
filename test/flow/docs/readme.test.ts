// The README of OpenFlow: its examples load, its commands exist, its links lead somewhere.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { parse, stringify } from "yaml"
import { USAGE } from "../../../src/flow/cli/common.ts"

const ROOT = join(import.meta.dirname, "../../..")
const readme = readFileSync(join(ROOT, "README.md"), "utf8")
const blocks = [...readme.matchAll(/^```(\w+)\n([\s\S]*?)^```$/gm)].map((m) => ({ lang: m[1]!, text: m[2]! }))
const openflow = (cwd: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [join(ROOT, "src/flow/cli/main.ts"), ...args], { cwd, encoding: "utf8" })
  return { code: r.status, out: r.stdout + r.stderr }
}

test("the examples of the README are valid and its test cases pass", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "openflow-readme-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const init = openflow(dir, "init", "--provider", "mock")
  assert.equal(init.code, 0, init.out)
  const configFile = join(dir, ".flows/config.yaml")
  let config = parse(readFileSync(configFile, "utf8"))
  const names: string[] = []
  for (const { lang, text } of blocks) {
    const path = text.match(/^# (\.flows\/\S+\.yaml)\n/)?.[1]
    if (lang !== "yaml") continue
    assert.ok(path, `a yaml block does not name its file: ${text.slice(0, 80)}`)
    if (path === ".flows/config.yaml") config = { ...config, ...parse(text), default_provider: "mock" }
    else {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text)
      names.push(path)
    }
  }
  writeFileSync(configFile, stringify(config))
  assert.ok(names.length >= 7, names.join(", "))
  const validate = openflow(dir, "validate")
  assert.equal(validate.code, 0, validate.out)
  assert.doesNotMatch(validate.out, /error:/)
  const cases = openflow(dir, "test", "triage")
  assert.equal(cases.code, 0, cases.out)
  assert.match(cases.out, /2 passed, 0 failed/)
})

test("the commands and options in the README exist", () => {
  const code = [...blocks.filter((b) => b.lang === "sh").map((b) => b.text), ...[...readme.matchAll(/`(openflow [^`]+)`/g)].map((m) => m[1]!)].join("\n")
  const seen = new Set<string>()
  for (const [, name, rest] of code.matchAll(/\bopenflow ([a-z]+)([^\n#]*)/g)) {
    seen.add(name!)
    const usage = (USAGE as Record<string, string>)[name!]
    assert.ok(usage, `openflow has no command ${name}`)
    for (const [flag] of rest!.replace(/"[^"]*"/g, "").matchAll(/(?<=\s)--[a-z][a-z-]*/g)) assert.ok(usage.includes(flag), `openflow ${name} has no ${flag}`)
  }
  assert.ok(seen.size > 20)
})

test("the links, pictures and counts of the README are right", () => {
  const anchors = new Set([...readme.matchAll(/^#+ (.+)$/gm)].map((m) => m[1]!.toLowerCase().replace(/[^a-z0-9 -]/g, "").replaceAll(" ", "-")))
  for (const [, target] of readme.matchAll(/\]\(([^)]+)\)/g)) {
    if (target!.startsWith("#")) assert.ok(anchors.has(target!.slice(1)), target)
    else if (!target!.startsWith("https://")) assert.ok(existsSync(join(ROOT, target!)), target)
  }
  const packs = readdirSync(join(ROOT, "templates/packs"))
  for (const name of packs) assert.ok(readme.includes(`\`${name}\``), `the README does not name the pack ${name}`)
  assert.ok(readme.includes(`${packs.length} ready-made packs`))
  const flows = readdirSync(join(ROOT, "templates/flows/flows"))
  for (const file of flows) assert.ok(readme.includes(`\`${file.replace(".yaml", "")}\``), `the README does not name the flow ${file}`)
  assert.ok(readme.includes(`installs ${flows.length} flows`))
})
