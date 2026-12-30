// `type: poll`: which connection is asked how often, and how its answer becomes runs.
import type { Json, PollTrigger, Trigger } from "../../types.ts"
import { at, didYouMean, duration, type Reader } from "../check.ts"
import { isObject } from "../expr-eval.ts"
import type { RefContext } from "../refs.ts"
import type { NodeContext } from "../nodes.ts"
import { segments } from "../template.ts"
import { references } from "../expr-parse.ts"
import { checkEventInputs, checkScoped } from "./triggers.ts"

export const POLL_KEYS = ["type", "every", "every_ms", "connection", "tool", "arguments", "effect", "get", "query", "items", "key", "when", "inputs", "max", "backlog"]
export const POLL_MAX = 20

/** What is sent may use functions such as `today()`, and no name: there is no run yet. */
function checkSent(ctx: RefContext, path: string, value: Json): void {
  if (Array.isArray(value)) return value.forEach((item, i) => checkSent(ctx, at(path, i), item))
  if (isObject(value)) return Object.entries(value).forEach(([key, item]) => checkSent(ctx, at(path, key), item))
  if (typeof value !== "string" || !value.includes("{{")) return
  try {
    for (const part of segments(value)) if ("expr" in part && references(part.expr).length) ctx.problems.error(path, "a poll sends no names, only values and functions such as {{ today() }}: secrets belong in the connection's headers")
  } catch (e) {
    ctx.problems.error(path, (e as Error).message)
  }
}

/** Which connection is asked, and what: a reading tool of an mcp server, or a GET. */
export function checkConnection(ctx: NodeContext, path: string, reader: Reader): Pick<PollTrigger, "connection" | "tool" | "arguments" | "effect" | "get" | "query"> {
  const { problems } = ctx
  const connection = reader.string("connection") ?? ""
  const tool = reader.string("tool")
  const get = reader.string("get")
  const all = ctx.config.connections ?? {}
  const found = Object.hasOwn(all, connection) ? all[connection] : undefined
  const where = at(path, "connection")
  if (!connection) problems.error(where, "is required: the name of an entry under `connections:` in .flows/config.yaml")
  else if (!found) problems.error(where, `unknown connection "${connection}"${didYouMean(connection, Object.keys(all))}: declare it under \`connections:\` in .flows/config.yaml`)
  else if (found.type === "mcp" && (tool === undefined || get !== undefined)) problems.error(path, `"${connection}" is an mcp connection: name a \`tool\` that only reads, not \`get\``)
  else if (found.type === "http" && (get === undefined || tool !== undefined)) problems.error(path, `"${connection}" is an http connection: give the path under \`get\`, not \`tool\``)
  const effect = reader.oneOf("effect", ["read"] as const)
  for (const key of ["arguments", "query"] as const) {
    if (reader.get(key) !== undefined && (key === "arguments") !== (tool !== undefined)) problems.error(at(path, key), key === "arguments" ? "goes with `tool`" : "goes with `get`")
  }
  return {
    connection,
    ...(tool === undefined ? {} : { tool, arguments: reader.object("arguments") ?? {} }),
    ...(get === undefined ? {} : { get, query: reader.object("query") ?? {} }),
    ...(effect ? { effect } : {}),
  }
}

export function onPoll(ctx: NodeContext, path: string, reader: Reader): Trigger {
  const { problems } = ctx
  const every = duration(reader, "every")
  if (every === undefined && reader.get("every") === undefined) problems.error(at(path, "every"), "is required, such as 5m")
  else if (every !== undefined && every < 1000) problems.error(at(path, "every"), "must be at least 1s")
  const given = checkConnection(ctx, path, reader)
  const trigger: PollTrigger = { type: "poll", every_ms: every ?? 0, ...given, items: reader.string("items") ?? "result", key: reader.string("key") ?? "", inputs: reader.object("inputs") ?? {}, max: reader.int("max", 1) ?? POLL_MAX }
  for (const key of ["arguments", "query", "get"] as const) {
    const sent = reader.get(key)
    if (sent !== undefined) checkSent(ctx, at(path, key), sent)
  }
  if (reader.boolean("backlog")) trigger.backlog = true
  if (!trigger.key) problems.error(at(path, "key"), "is required: what tells items apart, such as item.id")
  else checkScoped(ctx, at(path, "key"), trigger.key, "item")
  checkScoped(ctx, at(path, "items"), trigger.items, "result")
  const when = reader.string("when")
  if (when !== undefined) {
    checkScoped(ctx, at(path, "when"), when, "item")
    trigger.when = when
  }
  checkEventInputs(ctx, path, trigger.inputs, "item")
  return trigger
}
