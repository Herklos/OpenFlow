// `attach:` of an agent, a chat and a judge: files sent with the prompt.
import { at, didYouMean, knownKeys, type Problems } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkTemplate } from "../def/refs.ts"
import { isTemplated } from "../def/spec.ts"
import type { InputSpec, Json } from "../types.ts"

/** Claude Code has no option for a local file (`claude --help` 2.1: `--file` takes ids of files uploaded before), so none is named. */
const whyNot = (bin: string) => (/(^|\/)claude$/.test(bin)
  ? "the claude command has no option that takes a local file (its --file takes ids of files uploaded before). Read the file with a `file` node and put the text in the prompt, or use an opencode provider for this node"
  : "put {files} in its command, or use an opencode provider")

export type AttachSpec = { attach?: string[]; /** Leave out what can not be sent, instead of failing. */ attach_skip?: true }

export function parseAttach(ctx: NodeContext, path: string, raw: Json | undefined, provider: string, item: boolean): AttachSpec {
  if (raw === undefined) return {}
  const problems: Problems = ctx.problems
  let given = raw
  let where = path
  let skip = false
  if (isObject(raw)) {
    knownKeys(problems, path, raw, ["files", "unsupported"])
    if (raw.unsupported !== undefined && raw.unsupported !== "skip") problems.error(at(path, "unsupported"), "must be `skip`, or left out to fail instead")
    skip = raw.unsupported === "skip"
    given = raw.files ?? null
    where = at(path, "files")
  }
  const list = typeof given === "string" ? [given] : given
  if (!Array.isArray(list) || !list.length || !list.every((entry) => typeof entry === "string" && entry)) {
    problems.error(where, 'needs a list of files, such as ["{{ inputs.photo }}"]')
    return {}
  }
  list.forEach((entry, i) => checkTemplate(ctx, at(where, i), entry, { item }))
  const settings = ctx.config.providers[provider]
  if (!skip && settings?.type === "command" && !settings.command.some((arg) => arg.includes("{files}"))) {
    problems.error(path, `provider "${provider}" can not take files: ${whyNot(settings.command[0] ?? "")}. \`unsupported: skip\` goes on without them`)
  }
  return { attach: list as string[], ...(skip ? { attach_skip: true as const } : {}) }
}

export const MAX_SHOW = 12

/** `show:` of a question. */
export function parseShow(ctx: NodeContext, path: string, raw: Json | undefined, item: boolean): { show?: string[] } {
  if (raw === undefined) return {}
  const list = typeof raw === "string" ? [raw] : raw
  if (!Array.isArray(list) || !list.length || !list.every((entry) => typeof entry === "string" && entry)) {
    ctx.problems.error(path, 'needs a list of files, such as ["{{ inputs.scan }}"]')
    return {}
  }
  if (list.length > MAX_SHOW) ctx.problems.error(path, `has ${list.length} entries: at most ${MAX_SHOW}. One entry may give a list of files`)
  list.forEach((entry, i) => checkTemplate(ctx, at(path, i), entry, { item }))
  return { show: list as string[] }
}

/** `uncertain:` of a question. */
export function parseUncertain(ctx: NodeContext, path: string, raw: Json | undefined, fields: Record<string, InputSpec>, item: boolean): { uncertain?: string[] } {
  if (raw === undefined) return {}
  const list = typeof raw === "string" ? [raw] : raw
  if (!Array.isArray(list) || !list.length || !list.every((entry) => typeof entry === "string" && entry)) {
    ctx.problems.error(path, 'needs names of fields, or a template giving them, such as "{{ nodes.read.output.uncertain }}"')
    return {}
  }
  const names = list as string[]
  names.forEach((entry, i) => {
    if (isTemplated(entry)) checkTemplate(ctx, at(path, i), entry, { item })
    else if (!Object.hasOwn(fields, entry)) ctx.problems.error(at(path, i), `no field "${entry}"${didYouMean(entry, Object.keys(fields))}: add it under \`fields\``)
  })
  return { uncertain: names }
}
