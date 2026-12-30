// `people`: who answers questions, and the keys they sign in with.
import { userInfo } from "node:os"
import { CliError, oneLine, parse, projectConfig, projectRoot, USAGE, type Command } from "../cli/common.ts"
import { didYouMean } from "../def/check.ts"
import { dropPersonKey, keysMade, makePersonKey } from "./keys.ts"
import { whoTypes } from "./me.ts"

const EXAMPLE = "people:\n    ana: { name: Ana Ruiz, groups: [finance], login: LOGIN }\n    ben: { groups: [finance] }"

export const people: Command = (context, argv) => {
  const args = parse(argv, { json: "boolean", remove: "boolean" }, 0, 2, USAGE.people)
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const [action, id] = args.args
  const all = config.people ?? {}
  if (action !== undefined && (action !== "key" || id === undefined)) throw new CliError(`usage: openflow ${USAGE.people}`)
  if (id !== undefined) {
    if (args.flag("remove")) {
      context.out(dropPersonKey(root, id) ? `the key of ${id} no longer works` : `${id} had no key`)
      return 0
    }
    if (!Object.hasOwn(all, id)) throw new CliError(`nobody is called "${id}"${didYouMean(id, Object.keys(all))}: write them under \`people:\` in .flows/config.yaml first`)
    const key = makePersonKey(root, id)
    context.out([
      `the key of ${all[id]!.name ?? id}. It is shown once, and one made before no longer works.`,
      `  on the page: http://127.0.0.1:${config.web.port ?? "<port>"}/#t=${key}`,
      `  in a terminal: OPENFLOW_KEY=${key}`,
      ...(config.web.port ? [] : ["set `web: { port: 4747 }` in .flows/config.yaml, so that the page keeps its address"]),
    ].join("\n"))
    return 0
  }
  const keys = keysMade(root)
  const me = whoTypes(root, config.people)
  if (args.flag("json")) {
    context.out(JSON.stringify({ me: me ?? null, people: Object.entries(all).map(([one, person]) => ({ id: one, ...person, key_made: keys[one]?.made ?? null })) }, null, 2))
    return 0
  }
  const login = userInfo().username
  if (!config.people) {
    context.out(`one owner answers everything. To tell people apart, write them in .flows/config.yaml:\n  ${EXAMPLE.replace("LOGIN", login)}`)
    return 0
  }
  for (const [one, { name, groups, manage }] of Object.entries(all)) {
    context.out(`${one}  ${[name && oneLine(name), groups.join(", "), manage ? "manages" : "", keys[one] ? `key made ${keys[one]!.made.slice(0, 10)}` : "no key"].filter(Boolean).join("  ")}`)
  }
  context.out(me ? `you are ${me}` : `OpenFlow does not know who you are: add \`login: ${login}\` to one of them, or set OPENFLOW_KEY to the key of openflow people key <id>`)
  return 0
}
