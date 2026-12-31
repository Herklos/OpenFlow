// The JSON Schema of a flow file, for editors. The keys come from the lists the parser reads; test/flow/schema holds the two together.
// It says less than the parser: what depends on other files, or on two keys at once, is left to `openflow validate`.
import { FIGURES_MAX, FIGURES_SCREEN_KEYS } from "../def/domain/figures.ts"
import { SCREEN_KEYS, STATUSES } from "../def/domain/screens.ts"
import { FLOW_KEYS } from "../def/parse.ts"
import { POLL_KEYS } from "../def/auto/poll.ts"
import { TRIGGER_KEYS } from "../def/auto/triggers.ts"
import { FORMATS } from "../def/value/look.ts"
import { RECORDS_SCREEN_KEYS } from "../records/screen.ts"
import { defaults, nodes } from "./nodes.ts"
import { byType, either, flag, list, map, mapOf, money, object, oneOf, pick, ref, type Schema, shared, span, text, texts, whole } from "./shapes.ts"

const TRIGGER_ON: Record<string, Schema> = { flow: oneOf("succeeded", "failed", "finished"), files: oneOf("added", "changed"), record: oneOf("becomes", "created", "changed") }
const TRIGGER: Record<string, Schema> = {
  every: span, every_ms: whole(1), cron: { type: "string", pattern: "^\\s*\\S+(\\s+\\S+){4}\\s*$" }, inputs: map, flow: text, flows: list(text, 1), when: text, branch: text, paths: list(text, 1), secret: text, kind: text, before: text,
  connection: text, tool: text, arguments: map, effect: oneOf("read"), get: text, query: map, items: text, key: text, max: whole(1), backlog: flag, while_waiting: oneOf("start"),
}
const TRIGGER_NEEDS: Record<string, string[]> = { files: ["paths"], webhook: ["secret"], poll: ["connection", "key"], occurrence: ["kind"], record: ["kind"] }

const triggers = byType("trigger", Object.fromEntries(Object.entries({ ...TRIGGER_KEYS, poll: POLL_KEYS }).map(([type, keys]) =>
  [type, object(`on_${type}`, pick(keys, { ...TRIGGER, type: { const: type }, ...(TRIGGER_ON[type] ? { on: TRIGGER_ON[type]! } : {}) }), TRIGGER_NEEDS[type])])))

const measure = { of: text, as: oneOf("count", "sum", "average", "min", "max") }
const days = { ...whole(1), maximum: 366 }
const SCREEN: Record<string, Record<string, Schema>> = {
  graph: { flow: text },
  board: { columns: list(object("board_column", { id: text, title: text, status: list(oneOf(...STATUSES)), nodes: texts, when: text }, ["id"])), card: { ...list(ref("value"), 1), maxItems: 6 } },
  timeline: { days }, metrics: { days },
  table: { columns: list(ref("value"), 1) },
  form: { flow: text, intro: text, submit: text },
  documents: { value: text, name: text, format: oneOf(...FORMATS) },
  calendar: { date: text },
  dashboard: { blocks: list(object("block", { screen: text, width: oneOf("full", "half", "third") }, ["screen"]), 1) },
  records: pick(RECORDS_SCREEN_KEYS, { kind: text, view: oneOf("board", "table", "calendar", "tree"), group_by: text, date_field: text, until: text, columns: texts, where: text }),
  figures: pick(FIGURES_SCREEN_KEYS, {
    kind: text, where: text, figures: { ...list(object("figure", { title: text, ...measure, where: text }, ["title"])), maxItems: FIGURES_MAX },
    by: either(text, object("by", { field: text, every: oneOf("week", "month", "quarter", "year") }, ["field"])), measure: object("measure", measure),
  }),
}
/** `flows` is a key of a domain's screens: in a flow the parser refuses it. */
const screens = byType("screen", Object.fromEntries(Object.entries(SCREEN_KEYS).map(([type, keys]) =>
  [type, object(`screen_${type}`, { id: text, type: { const: type }, title: text, ...pick(keys, SCREEN[type] ?? {}) })])))

const loop = either(whole(1), object("loop", { max: whole(1), renew: flag }, ["max"]))
const edge = either({ type: "string", pattern: "^[^>]*\\S\\s*->\\s*\\S" }, object("edge", { from: text, to: text, on: oneOf("success", "failure", "always", "exhausted"), when: text, label: text, loop }, ["from", "to"]))

export function flowSchema(): Schema {
  const shapes: Record<string, Schema> = {
    version: { const: 1 }, name: text, title: text, description: text,
    inputs: mapOf(ref("input")),
    concurrency: whole(1), timeout: span, timeout_ms: whole(0),
    triggers: list(triggers), screens: list(screens, 1),
    budget: { ...object("budget", { cost_usd: money, tokens: whole(1), day_cost_usd: money, on_over: oneOf("stop", "finish") }), minProperties: 1 },
    one_at_a_time: either(text, object("one_at_a_time", { key: text, else: oneOf("wait", "skip") }, ["key"])),
    outputs: map,
    nodes: either({ type: "object", minProperties: 1, propertyNames: { pattern: "^[a-z][a-z0-9_-]*$" }, additionalProperties: ref("node") }, list({ allOf: [ref("node")], required: ["id"] }, 1)),
    edges: list(edge), defaults: defaults(),
  }
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "OpenFlow flow",
    description: "A file of .flows/flows/. `openflow validate` checks more than an editor can.",
    ...object("flow_file", pick(FLOW_KEYS, shapes), ["version", "nodes"]),
    definitions: { ...shared, node: nodes() },
  }
}
