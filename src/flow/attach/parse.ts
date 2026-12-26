// `attach:` of an agent, a chat and a judge: files sent with the prompt.
import { at, type Problems } from "../def/check.ts"
import type { NodeContext } from "../def/nodes.ts"
import { checkTemplate } from "../def/refs.ts"
import type { Json } from "../types.ts"

/** Claude Code has no option for a local file (`claude --help` 2.1: `--file` takes ids of files uploaded before), so none is named. */
const whyNot = (bin: string) => (/(^|\/)claude$/.test(bin)
  ? "the claude command has no option that takes a local file (its --file takes ids of files uploaded before). Read the file with a `file` node and put the text in the prompt, or use an opencode provider for this node"
  : "put {files} in its command, or use an opencode provider")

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
    problems.error(path, `provider "${provider}" can not take files: ${whyNot(settings.command[0] ?? "")}`)
  }
  return list as string[]
}
