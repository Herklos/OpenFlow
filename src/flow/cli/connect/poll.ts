// `openflow poll <flow>`: what the poll triggers of a flow would start now. It starts and remembers nothing.
import { mask } from "../../connect/mask.ts"
import { loadFlows } from "../../def/index.ts"
import { previewPoll } from "../../host/poll/poller.ts"
import { CliError, clean, oneLine, parse, projectConfig, projectRoot, USAGE, type Command } from "../common.ts"
import { interruptible } from "./connections.ts"

export const poll: Command = async (context, argv) => {
  const args = parse(argv, { json: "boolean" }, 1, 1, USAGE.poll)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const name = args.args[0]!
  const flows = loadFlows(root, config)
  const flow = flows.find((f) => f.name === name)
  if (!flow) throw new CliError(`no flow "${name}": openflow list names them`)
  if (!flow.def) throw new CliError(`"${name}" does not load: openflow validate ${name}`)
  if (!flow.def.triggers.some((t) => t.type === "poll")) throw new CliError(`"${name}" has no trigger of type poll`)
  return interruptible(async (signal) => {
    const found = await previewPoll(root, config, flow, signal).catch((error) => { throw new CliError(mask((error as Error).message)) })
    if (args.flag("json")) context.out(mask(JSON.stringify(found, null, 2)))
    else for (const one of found) {
      context.out(`${one.connection}: ${one.items} item(s), ${one.seen} seen before`)
      if (one.noting) context.out("  the first poll only notes what is there, so it would start nothing (`backlog: true` starts them)")
      else if (!one.start.length) context.out("  nothing to start")
      for (const { key, inputs } of one.start) context.out(clean(mask(`  would start ${name} for ${oneLine(key, 60)}  ${oneLine(JSON.stringify(inputs), 120)}`)))
      if (one.later) context.out(`  ${one.later} more would wait for a later poll (max)`)
      for (const problem of one.problems) context.out(clean(mask(`  item ${problem}`)))
    }
    return found.some((one) => one.problems.length) ? 1 : 0
  })
}
