// The definition of a `chat` node.
import { parseAccess } from "../run/exec/access.ts"
import { parseAttach } from "../attach/parse.ts"
import { parseGrants } from "../gateway/spec.ts"
import { knowledgeUses } from "../knowledge/node.ts"
import { DURATION } from "../def/auto/timing.ts"
import { at, duration, type Reader } from "../def/check.ts"
import { amount } from "../def/config.ts"
import { inline, providerName, skillNames, type NodeContext } from "../def/nodes.ts"
import { checkTemplate } from "../def/refs.ts"
import { humanOptions, outputSchema } from "../def/spec.ts"
import { parseWhen } from "../def/functions/dates.ts"
import type { ChatNode, HumanOption, Json, NodeBase } from "../types.ts"

export const CHAT_KEYS = ["provider", "model", "fallback_models", "agent", "system", "system_file", "prompt", "prompt_file", "skills", "output", "opens", "options", "max_turns", "assignee", "due", "remind", "access", "worktree_of", "env", "idle_timeout", "idle_timeout_ms", "knowledge", "connections", "max_tool_calls", "role", "attach", "max_cost_usd"]
export const CHAT_TURNS = 40

function options(ctx: NodeContext, reader: Reader): HumanOption[] {
  if (reader.get("options") === undefined) return [{ id: "done", label: "Done" }]
  const found = humanOptions(reader)
  found.forEach((option, i) => {
    for (const key of ["when", "requires", "approvals"] as const) {
      if (option[key] !== undefined) ctx.problems.error(at(reader.path, `options.${i}.${key}`), "a chat option takes id, label, description and recommended: use a human node after the chat for this")
    }
  })
  return found
}

export function parseChat(ctx: NodeContext, reader: Reader, base: NodeBase, item: boolean): ChatNode {
  const { path } = reader
  const template = <T extends Json | undefined>(key: string, value: T): T => {
    if (value !== undefined) checkTemplate(ctx, at(path, key), value, { item })
    return value
  }
  const prompt = inline(ctx, reader, "prompt")
  if (prompt === undefined && reader.get("prompt") === undefined) ctx.problems.error(at(path, "prompt"), "needs prompt or prompt_file: the instructions of the agent")
  const node: ChatNode = {
    ...base,
    type: "chat",
    provider: providerName(ctx, reader),
    fallback_models: reader.strings("fallback_models") ?? [],
    prompt: template("prompt", prompt ?? ""),
    skills: skillNames(ctx, reader),
    opens: reader.oneOf("opens", ["agent", "person"] as const) ?? "agent",
    max_turns: reader.int("max_turns", 1) ?? CHAT_TURNS,
    options: options(ctx, reader),
    env: template("env", reader.env("env")),
  }
  const when = (key: "due" | "remind") => {
    const value = reader.string(key)?.trim()
    if (value === undefined) return
    if (value.includes("{{")) return template(key, value)
    if (!DURATION.test(value) && !parseWhen(value)) ctx.problems.error(at(path, key), 'must be a duration such as "2d", or a date')
    return value
  }
  const optional = {
    ...parseAttach(ctx, at(path, "attach"), reader.get("attach"), node.provider, item),
    role: reader.string("role"),
    model: reader.string("model"),
    agent: reader.string("agent"),
    system: template("system", inline(ctx, reader, "system")),
    output: reader.get("output") === undefined ? undefined : outputSchema(ctx.problems, at(path, "output"), reader.get("output")!),
    knowledge: knowledgeUses(ctx, at(path, "knowledge"), reader.get("knowledge"), item),
    connections: parseGrants(ctx, at(path, "connections"), reader.get("connections"), node.provider),
    max_tool_calls: reader.int("max_tool_calls", 1),
    max_cost_usd: amount(reader, "max_cost_usd"),
    access: parseAccess(ctx, reader, node.provider, item),
    worktree_of: reader.string("worktree_of"),
    assignee: template("assignee", reader.string("assignee")),
    due: when("due"),
    remind: when("remind"),
    idle_timeout_ms: duration(reader, "idle_timeout"),
  }
  if (optional.output && optional.output.type !== "object") ctx.problems.error(at(path, "output"), "the output of a chat is an object: its keys stand beside `choice` and `turns`")
  for (const key of ["choice", "turns"]) {
    if (optional.output?.properties && Object.hasOwn(optional.output.properties, key)) ctx.problems.error(at(path, `output.properties.${key}`), `the chat gives "${key}" itself: use another name`)
  }
  for (const [key, value] of Object.entries(optional)) if (value !== undefined) (node as Record<string, unknown>)[key] = value
  return node
}
