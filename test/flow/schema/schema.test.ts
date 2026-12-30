// The schema of a flow file and the parser say the same: each map of everything.yaml is given every key and value to both.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse, stringify } from "yaml"
import { flowSchema } from "../../../src/flow/schema/flow.ts"
import type { Schema } from "../../../src/flow/schema/shapes.ts"
import { parseSource } from "../../../src/flow/def/parse.ts"
import { project } from "../def/fixture.ts"
import { check, resolve, withoutNull } from "./validator.ts"

type Any = any
const ROOT = join(import.meta.dirname, "../../..")
const schema = flowSchema()
const everything = readFileSync(join(import.meta.dirname, "everything.yaml"), "utf8")
const { root, config } = project({
  "config.yaml": stringify({
    version: 1, default_provider: "mock", providers: { mock: { type: "mock" } }, secrets: { hook: { env: "HOOK" } },
    connections: { api: { type: "http", base_url: "https://example.org" }, notes: { type: "mcp", command: ["notes"] } },
    knowledge: { papers: { paths: ["docs/**"] } },
  }),
  "kinds/visit.yaml": stringify({ version: 1, title: "Visits", prefix: "V", statuses: [{ id: "open" }, { id: "done", done: true }], fields: { day: { type: "string", format: "date" }, every: { type: "string" }, series: { type: "link", kind: "visit" } }, repeat: { from: "day", every: "every" } }),
})
const problems = (flow: Any) => parseSource(stringify(flow), "demo", { root, config, flowNames: ["demo", "other"] }).flow.problems.filter((p) => p.severity === "error")

type Place = { schema: Schema; steps: (string | number)[]; path: string }
/** Every closed map of the sample, with the part of the schema that speaks of it. */
function places(part: Schema, value: Any, steps: (string | number)[] = [], path = ""): Place[] {
  part = resolve(schema, part)
  const next = (sub: Schema, key: string | number) => places(sub, value[key], [...steps, key], path ? `${path}.${key}` : String(key))
  const object = typeof value === "object" && value !== null && !Array.isArray(value)
  return [
    ...(object && part.additionalProperties === false ? [{ schema: part, steps, path }] : []),
    ...((part.anyOf as Schema[]) ?? []).filter((one) => !check(one, value, schema).length).slice(0, 1).flatMap((one) => places(one, value, steps, path)),
    ...((part.allOf as Schema[]) ?? []).filter((one) => !("if" in one) || !check(one.if as Schema, value, schema).length).flatMap((one) => places("if" in one ? (one.then as Schema) : one, value, steps, path)),
    ...(object ? Object.keys(value).flatMap((key) => {
      const own = (part.properties as Record<string, Schema> | undefined)?.[key]
      return own ? next(own, key) : part.additionalProperties ? next(part.additionalProperties as Schema, key) : []
    }) : []),
    ...(Array.isArray(value) && part.items ? value.flatMap((_, i) => next(part.items as Schema, i)) : []),
  ]
}
const all = places(schema, parse(everything))
const changed = (place: Place, change: (map: Any) => void) => {
  const flow = parse(everything)
  change(place.steps.reduce((at: Any, step) => at[step], flow))
  return flow
}
const closed = (part: Any, found = new Set<Schema>()): Set<Schema> => {
  if (typeof part !== "object" || part === null) return found
  if (part.additionalProperties === false) found.add(part)
  for (const one of Object.values(part)) closed(one, found)
  return found
}
const files = (dir: string) => (readdirSync(join(ROOT, dir), { recursive: true }) as string[]).map((name) => join(ROOT, dir, name))

test("the sample is a flow without a fault, and holds every map of the schema", () => {
  assert.deepEqual(problems(parse(everything)), [])
  assert.deepEqual(check(schema, parse(everything)), [])
  // `defaults` repeats the keys of a node: its maps are those of the node itself.
  const seen = new Set(all.map((place) => Object.keys(place.schema.properties as object).sort().join()))
  const missing = [...closed(schema)].map((part) => Object.keys(part.properties as object).sort().join()).filter((keys) => !seen.has(keys))
  assert.deepEqual([...new Set(missing)], [], "add these maps to everything.yaml")
})

test("each map takes the keys that the parser takes, and no other", () => {
  // Every word in quotes in the parsers is offered as a key, so one that only the parser knows is found too.
  const parsers = ["src/flow/def", "src/flow/waits", "src/flow/attach", "src/flow/gateway", "src/flow/files", "src/flow/records", "src/flow/talk", "src/flow/knowledge", "src/flow/run/proposals", "src/flow/trees", "src/flow/connect", "src/flow/roles", "src/flow/people", "src/flow/run/exec"]
  const words = new Set(parsers.flatMap(files).filter((file) => file.endsWith(".ts")).flatMap((file) => [...readFileSync(file, "utf8").matchAll(/"([a-z][a-z_]*)"/g)].map((m) => m[1]!)))
  const keys = (place: Place) => Object.keys(place.schema.properties as object).sort()
  // A key without a value changes nothing, so several maps are tried in one reading; a file may hold 50 000 values.
  const refused = new Set<string>()
  for (let i = 0; i < all.length; i += 10) {
    const flow = parse(everything)
    for (const place of all.slice(i, i + 10)) {
      const map = place.steps.reduce((at: Any, step) => at[step], flow)
      // Of the maps of `for:` there is one, and even an empty second one is too many.
      const own = place.schema.maxProperties === 1 ? keys(place) : []
      for (const word of [...words, ...keys(place)]) if (!Object.hasOwn(map, word) && !own.includes(word)) map[word] = null
    }
    for (const { path, message } of problems(flow)) if (message.startsWith("unknown key")) refused.add(path)
  }
  for (const place of all) {
    const at = (word: string) => (place.path ? `${place.path}.${word}` : word)
    // `flows` is only for the screens of a domain, which the parser says in words of its own.
    const taken = [...new Set([...words, ...keys(place)])].filter((word) => !refused.has(at(word)) && !(word === "flows" && place.path.startsWith("screens."))).sort()
    assert.deepEqual(keys(place), taken, `keys of ${place.path || "the file"}`)
  }
})

test("choices and smallest numbers are those of the parser", () => {
  let choices = 0, numbers = 0
  const same = (place: Place, key: string) => (value: Any) => problems(changed(place, (map) => { map[key] = value })).filter((p) => p.path === (place.path ? `${place.path}.${key}` : key)).map((p) => p.message)
  for (const place of all) {
    for (const [key, raw] of Object.entries(place.schema.properties as Record<string, Schema>)) {
      if (key === "type" || place.path.startsWith("defaults")) continue
      const say = same(place, key)
      const parts = [raw, ...((raw.anyOf as Schema[]) ?? [])]
      const options = parts.flatMap((part) => (part.enum as Any[]) ?? [])
      if (options.length) {
        const no = say("zzz").find((message) => /must be|unknown format|is `off`/.test(message))
        assert.ok(no, `${place.path}.${key} takes "zzz", and the schema does not`)
        const listed = /(?:must be one of|: use) (.*)$/.exec(no)?.[1]?.split(", ")
        if (listed) assert.deepEqual(listed.sort(), options.map(String).sort(), `${place.path}.${key}`)
        else for (const option of options) assert.ok(!say(option).includes(no), `${place.path}.${key} refuses ${option}: ${no}`)
        choices++
      }
      const least = parts.find((part) => part.type === "integer" && part.minimum !== undefined)?.minimum as number | undefined
      if (least !== undefined) {
        const low = say(least - 1).find((message) => /must be|at most/.test(message))
        if (!low && key.endsWith("_ms")) continue
        assert.ok(low, `${place.path}.${key} takes ${least - 1}, and the schema does not`)
        assert.ok(!say(least).includes(low), `${place.path}.${key} refuses ${least}: ${low}`)
        numbers++
      }
    }
  }
  assert.ok(choices > 40 && numbers > 30, `${choices} choices, ${numbers} numbers`)
})

test("no template, pack or example is underlined", () => {
  const flows = [...files("templates"), ...files(".flows/flows")].filter((file) => /[/\\]flows[/\\][^/\\]+\.yaml$/.test(file) && !file.endsWith("config.yaml"))
  assert.ok(flows.length > 100, `${flows.length} flows`)
  const written = flows.map((file) => [file.slice(ROOT.length), readFileSync(file, "utf8")] as const)
  const examples = ["README.md", "docs/FLOWS.md", ...readdirSync(join(ROOT, "docs/flows")).map((name) => `docs/flows/${name}`)].flatMap((file) =>
    [...readFileSync(join(ROOT, file), "utf8").matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map((m) => [file, m[1]!] as const).filter(([, text]) => /^nodes:/m.test(text) && /^version:/m.test(text)))
  assert.ok(examples.length > 3, `${examples.length} examples`)
  for (const [name, text] of [...written, ...examples]) assert.deepEqual(check(schema, withoutNull(parse(text))), [], name)
})

test("a wrong key, choice, duration and edge are underlined", () => {
  const flow = { version: 1, nodes: { a: { type: "agent", promt: "x", join: "some", timeout: "5 minutes" }, b: { type: "agnt" } }, edges: ["a > b"] }
  const found = check(schema, flow).join("\n")
  for (const wrong of [/a\.promt: unknown key/, /a\.join: not one of all, any/, /a\.timeout: does not match/, /b\.type: not one of/, /edges\.0/]) assert.match(found, wrong)
})

test("`openflow schema` prints it, and --write puts it where the first line of a flow finds it", () => {
  const { root } = project({ "config.yaml": "version: 1\n" })
  mkdirSync(join(root, ".flows/flows"))
  const openflow = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, "src/flow/cli/main.ts"), "schema", ...args], { cwd: root, encoding: "utf8" })
  assert.deepEqual(JSON.parse(openflow().stdout), schema)
  const written = openflow("--write").stdout
  assert.match(written, /# yaml-language-server: \$schema=\.\.\/flow\.schema\.json/)
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".flows/flow.schema.json"), "utf8")), schema)
})
