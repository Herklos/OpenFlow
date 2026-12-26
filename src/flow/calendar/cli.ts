// `openflow calendar`: the address a calendar program subscribes to.
import { CliError, parse, projectRoot, USAGE, type Command } from "../cli/common.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import { loadDomains } from "../def/domain/load.ts"
import { dropKey, keyMade, makeKey } from "./key.ts"

export const calendar: Command = (context, argv) => {
  const args = parse(argv, {}, 0, 1, USAGE.calendar)
  const root = projectRoot(context.cwd)
  const [action] = args.args
  if (action !== undefined && action !== "key" && action !== "off") throw new CliError(`usage: openflow ${USAGE.calendar}`)
  if (action === "off") {
    dropKey(root)
    context.out("the calendar address is off: no key opens it")
    return 0
  }
  const config = loadConfig(root).config
  const domains = loadDomains(root, loadFlows(root, config)).flatMap((one) => (one.def ? [one.name] : []))
  if (action === undefined) {
    const made = keyMade(root)
    context.out(made ? `on, with the key made ${made.slice(0, 10)}; openflow calendar key makes a new one, openflow calendar off turns it off` : "off: openflow calendar key makes a key and prints the addresses")
    return 0
  }
  const before = keyMade(root)
  const key = makeKey(root)
  const port = config.web.port
  context.out(`${before ? "a new key: the old addresses no longer work" : "the calendar address is on"}. The key is shown only now.`)
  if (!domains.length) context.out("there is no domain yet: write .flows/domains/<name>.yaml, then use the address below with its name")
  for (const name of domains.length ? domains : ["<domain>"]) context.out(`http://127.0.0.1:${port ?? "<port>"}/calendar/${name}.ics?key=${key}`)
  context.out("`openflow up` or `openflow web` serves it, to this machine only. It lists titles and dates of records, no other field.")
  if (port === undefined) context.out("set `web: { port: 4400 }` in .flows/config.yaml, so the address stays the same")
  return 0
}
