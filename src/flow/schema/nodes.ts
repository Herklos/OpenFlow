// The nodes of a flow file as JSON Schema: a shape for each key of NODE_KEYS.
import { NODE_KEYS, NODE_TYPES } from "../def/nodes.ts"
import { MAX_PAGES } from "../connect/pages.ts"
import { ACTIONS as FILE_ACTIONS, FORMATS as FILE_FORMATS } from "../files/parse.ts"
import { ACTIONS as RECORD_ACTIONS } from "../records/node.ts"
import { JUDGE_KEYS, MAX_PROPOSALS } from "../run/proposals/parse.ts"
import { WAIT_KEYS } from "../waits/parse.ts"
import { any, byType, either, flag, list, map, mapOf, money, object, oneOf, pick, ref, type Schema, span, text, texts, whole } from "./shapes.ts"

const env = mapOf({ type: ["string", "number", "boolean"] })
const oneOrMore = either(text, texts)
const oneOrSome = either(text, list(text, 1))

const SHAPES: Record<string, Schema> = {
  id: text, title: text, description: text,
  join: oneOf("all", "any"),
  retry: either(whole(0), object("retry", { max: whole(0), delay: span, delay_ms: whole(0), backoff: { type: "number", minimum: 1 } })),
  timeout: span, timeout_ms: whole(0), idle_timeout: span, idle_timeout_ms: whole(0), finish_after: span, finish_after_ms: whole(0), duration: span, duration_ms: whole(0),
  on_interrupt: oneOf("rerun", "ask", "fail"),
  for_each: either(text, object("for_each", { items: text, max_parallel: whole(1), on_error: oneOf("continue", "stop"), allow_failed: flag, key: text, needs: text, when: text, once: text }, ["items"])),
  ui: { type: "object", properties: { x: { type: "number" }, y: { type: "number" } }, required: ["x", "y"] },
  artifacts: texts,
  provider: text, model: text, effort: text, fallback_models: texts, agent: text, role: text,
  system: text, system_file: text, prompt: text, prompt_file: text, skills: texts,
  knowledge: either(ref("knowledge"), list(ref("knowledge"))),
  output: ref("output"),
  isolation: oneOf("none", "worktree"),
  worktree: object("worktree", { repository: text, from: text, branch: text }),
  worktree_of: text,
  access: either(oneOf("write", "read", "none"), object("access", { files: list(text, 1) }, ["files"])),
  independent_of: either(oneOrMore, object("independent_of", { nodes: oneOrSome, at_least: oneOf("maker", "model") }, ["nodes"])),
  session: oneOf("new", "continue"),
  env, options: map,
  connections: list(ref("grant")),
  max_tool_calls: whole(1), max_cost_usd: money,
  attach: ref("attach"),
  run: text, file: text, args: texts, shell: text, cwd: text, stdin: text,
  output_as: oneOf("text", "json"),
  ok_codes: list({ type: "integer" }, 1),
  sandbox: flag,
  fields: mapOf(ref("field")),
  show: oneOrSome, uncertain: oneOrSome, assignee: text, except: text, due: text, remind: text, on_due: text, phone: flag,
  flow: text, inputs: map, values: map, save: texts,
  until: text, up_to: text,
}
SHAPES.proposals = object("proposals", {
  count: { ...whole(2), maximum: MAX_PROPOSALS }, models: list(text, 1), pick: oneOf("judge", "person", "first_valid"), check: text, judge: object("judge", pick(JUDGE_KEYS, SHAPES)),
})

const ask: Record<string, Schema> = { connection: text, get: text, query: map, tool: text, arguments: map, effect: oneOf("read"), every: span, every_ms: whole(1000), when: text }
const waitFor: Record<string, Schema> = {
  record: object("wait_record", pick(WAIT_KEYS.record, { kind: text, id: text, when: text }), ["kind"]),
  check: object("wait_check", pick(WAIT_KEYS.check, ask), ["connection", "when"]),
  files: object("wait_files", pick(WAIT_KEYS.files, { paths: oneOrSome, when: text }), ["paths"]),
}

/** Keys that mean something of their own in one type. */
const OWN: Partial<Record<(typeof NODE_TYPES)[number], Record<string, Schema>>> = {
  human: { options: list(ref("option"), 1) },
  chat: { options: list(ref("option"), 1), opens: oneOf("agent", "person"), max_turns: whole(1) },
  wait: { for: { ...object("wait_for", waitFor), minProperties: 1, maxProperties: 1 } },
  record: {
    action: oneOf(...RECORD_ACTIONS), kind: text, record: text, fields: map, body: text, key: text, text, where: text, sort: text, limit: whole(1), required: flag, add: map, with: text,
  },
  file: {
    action: oneOf(...FILE_ACTIONS), path: text, glob: text, format: oneOf(...FILE_FORMATS), content: any, to: text, columns: ref("columns"), header: flag,
    delimiter: { enum: [",", ";", "\t"] }, template: text, required: flag, lang: text, ocr: { enum: ["on", "off", true, false] },
  },
  search: { in: oneOrSome, query: text, limit: whole(1), max_chars: whole(1) },
  http: {
    connection: text, method: { type: "string", pattern: "^([Gg][Ee][Tt]|[Hh][Ee][Aa][Dd]|[Pp][Oo][Ss][Tt]|[Pp][Uu][Tt]|[Pp][Aa][Tt][Cc][Hh]|[Dd][Ee][Ll][Ee][Tt][Ee])$" },
    url: text, query: map, headers: env, body: any, files: { type: "object", minProperties: 1 }, body_file: text, output_as: oneOf("json", "text", "file"), ok_status: list({ type: "integer", minimum: 100, maximum: 599 }, 1),
    pages: object("pages", { items: text, next: text, query: mapOf(text), max: { ...whole(1), maximum: MAX_PAGES } }, ["items"]),
  },
  tool: { connection: text, tool: text, arguments: map, effect: oneOf("read", "write") },
}

const node = (type: (typeof NODE_TYPES)[number], keys: string[]) => object(type, pick(keys, { ...SHAPES, ...OWN[type], type: { const: type } }))

export const nodes = (): Schema => byType("node", Object.fromEntries(NODE_TYPES.map((type) => [type, node(type, NODE_KEYS[type])])))

/** What `defaults` may give every node of a type. */
export const defaults = (): Schema => object("defaults", Object.fromEntries(NODE_TYPES.map((type) => [type, node(type, NODE_KEYS[type].filter((key) => key !== "id" && key !== "type"))])))
