// `proposals:` on an agent node.
import { parseAttach } from "../../attach/parse.ts"
import { at, knownKeys, Reader } from "../../def/check.ts"
import { isObject } from "../../def/expr-eval.ts"
import { inline, skillNames, type NodeContext } from "../../def/nodes.ts"
import { checkExpression, checkTemplate } from "../../def/refs.ts"
import { roleAt } from "../../roles/apply.ts"
import { merge } from "../../roles/load.ts"
import type { AgentNode, Judge, Json, Proposals } from "../../types.ts"

export const MAX_PROPOSALS = 8
const PICKS = ["judge", "person", "first_valid"] as const
const JUDGE_KEYS = ["role", "model", "fallback_models", "system", "system_file", "prompt", "prompt_file", "skills", "attach"]

function judge(ctx: NodeContext, path: string, raw: Json | undefined, item: boolean, provider: string): Judge | undefined {
  if (!isObject(raw)) return void ctx.problems.error(path, "needs a map such as { prompt: \"Which one is clearest?\" }")
  knownKeys(ctx.problems, path, raw, JUDGE_KEYS)
  const role = roleAt(ctx, at(path, "role"), raw.role)
  const settings = role ? { ...raw, ...merge(role.settings, raw) } : raw
  const reader = new Reader(ctx.problems, path, settings)
  const prompt = inline(ctx, reader, "prompt") ?? ""
  if (!prompt && !role?.body) ctx.problems.error(at(path, "prompt"), "needs prompt, prompt_file or a role: what to judge the proposals by")
  const system = inline(ctx, reader, "system")
  for (const [key, value] of [["prompt", prompt], ["system", system]] as const) if (value) checkTemplate(ctx, at(path, key), value, { item })
  const found: Judge = {
    fallback_models: reader.strings("fallback_models") ?? [],
    skills: skillNames(ctx, reader),
    prompt,
  }
  const model = reader.string("model")
  if (model !== undefined) found.model = model
  const attach = parseAttach(ctx, at(path, "attach"), reader.get("attach"), provider, item)
  if (attach) found.attach = attach
  if (system !== undefined) found.system = system
  if (role) found.role = role.name
  if (role?.body) found.standing = role.body
  return found
}

export function parseProposals(ctx: NodeContext, node: Reader, agent: AgentNode, item: boolean): Proposals | undefined {
  const raw = node.get("proposals")
  if (raw === undefined) return
  const path = at(node.path, "proposals")
  const { problems } = ctx
  if (!isObject(raw)) return void problems.error(path, "needs a map such as { count: 3, pick: person }")
  knownKeys(problems, path, raw, ["count", "models", "pick", "check", "judge"])
  const reader = new Reader(problems, path, raw)
  const models = reader.strings("models")
  if (models && !models.length) problems.error(at(path, "models"), "names no model: give one or more, or leave it out")
  const count = reader.int("count", 2) ?? models?.length ?? 0
  if (raw.count === undefined && count < 2) problems.error(at(path, "count"), "is required: how many proposals, from 2")
  if (count > MAX_PROPOSALS) problems.error(at(path, "count"), `is at most ${MAX_PROPOSALS}`)
  if (models && models.length > count && count >= 2) problems.warn(at(path, "models"), `only the first ${count} models are used: raise count to use them all`)
  const pick = reader.oneOf("pick", PICKS) ?? (raw.judge === undefined ? undefined : "judge")
  if (!pick && raw.pick === undefined) problems.error(at(path, "pick"), `is required: ${PICKS.join(", ")}`)
  const found: Proposals = { count: Math.min(count, MAX_PROPOSALS), pick: pick ?? "person" }
  if (models?.length) found.models = models

  const check = reader.string("check")
  if (pick === "first_valid") {
    if (check === undefined) problems.error(at(path, "check"), 'is required with pick: first_valid, an expression over `output` such as "output.score > 3"')
    else {
      checkExpression(ctx, at(path, "check"), check, { edge: true, item })
      found.check = check
    }
  } else if (check !== undefined) problems.error(at(path, "check"), "goes with pick: first_valid")
  if (pick === "judge") found.judge = judge(ctx, at(path, "judge"), raw.judge, item, agent.provider)
  else if (raw.judge !== undefined) problems.error(at(path, "judge"), "goes with pick: judge")

  if (agent.for_each) problems.error(path, "cannot be used with for_each: put the fan-out in a flow of its own, and the proposals in that")
  if (agent.session === "continue") problems.error(at(node.path, "session"), "proposals work with session: new only, since each proposal starts fresh")
  const writes = agent.connections?.filter((grant) => grant.write === "allow").map((grant) => grant.name) ?? []
  if (writes.length) problems.error(at(node.path, "connections"), `every proposal would write to ${writes.join(", ")}: use write: ask or refuse, and write in a later step`)
  return found
}
