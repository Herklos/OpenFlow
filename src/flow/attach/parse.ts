// `attach:` of an agent, a chat and a judge: files sent with the prompt.
import { at, type Problems } from "../def/check.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkTemplate } from "../def/refs.ts"
import type { Json } from "../types.ts"

export function parseAttach(ctx: NodeContext, path: string, raw: Json | undefined, provider: string, item: boolean): string[] | undefined {
  if (raw === undefined) return
  const list = typeof raw === "string" ? [raw] : raw
  const problems: Problems = ctx.problems
  if (!Array.isArray(list) || !list.length || !list.every((entry) => typeof entry === "string" && entry)) {
    return void problems.error(path, 'needs a list of files, such as ["{{ inputs.photo }}"]')
  }
  list.forEach((entry, i) => checkTemplate(ctx, at(path, i), entry, { item }))
  const settings = ctx.config.providers[provider]
  if (settings?.type === "command" && !settings.command.some((arg) => arg.includes("{files}"))) {
    problems.error(path, `provider "${provider}" can not take files: put {files} in its command, or use an opencode provider`)
  }
  return list as string[]
}
