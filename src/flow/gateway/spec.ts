// `connections:` on an agent node (and on any other node that talks to a model).
import { at, didYouMean, ID, knownKeys, Reader } from "../def/check.ts"
import { isObject } from "../def/expr-eval.ts"
import type { NodeContext } from "../def/nodes.ts"
import type { ConnectionGrant, Json } from "../types.ts"
import { matches } from "./names.ts"

const WRITE = ["refuse", "ask", "allow"] as const
/** Their tools would take the names of the flow_* and board_* tools. */
const RESERVED = ["flow", "board"]

function toolsProblem(ctx: NodeContext, provider: string): string | undefined {
  const found = ctx.config.providers[provider]
  if (found?.type !== "command") return
  if ([...found.command, ...(found.resume_args ?? [])].some((arg) => arg.includes("{mcp_config}"))) return
  return `provider "${provider}" cannot be given tools: add an argument with {mcp_config} to its command (claude: --mcp-config, "{mcp_config}"), or use an opencode provider`
}

export function parseGrants(ctx: NodeContext, path: string, raw: Json | undefined, provider: string | undefined): ConnectionGrant[] | undefined {
  if (raw === undefined || raw === null) return
  const { problems, config } = ctx
  if (!Array.isArray(raw)) return void problems.error(path, "must be a list, such as [notes, { name: helpdesk, tools: [search], write: ask }]")
  const all = config.connections ?? {}
  const grants = raw.flatMap((entry, i): ConnectionGrant[] => {
    const where = at(path, i)
    const value: Json = typeof entry === "string" ? { name: entry } : entry
    if (!isObject(value)) return (problems.error(where, "must be a connection name or a map with `name`"), [])
    knownKeys(problems, where, value, ["name", "tools", "write"])
    const reader = new Reader(problems, where, value)
    const name = reader.string("name")
    const write = reader.oneOf("write", WRITE) ?? "refuse"
    const tools = reader.strings("tools")
    if (name === undefined) return (problems.error(at(where, "name"), "is required"), [])
    const connection = Object.hasOwn(all, name) && ID.test(name) ? all[name]! : undefined
    if (!connection) return (problems.error(where, `unknown connection "${name}"${didYouMean(name, Object.keys(all))}: declare it under \`connections:\` in .flows/config.yaml`), [])
    if (RESERVED.includes(name)) problems.error(where, `an agent cannot be given a connection called "${name}": rename it`)
    if (connection.type === "http") {
      const declared = (connection.tools ?? []).map((t) => t.name)
      if (!declared.length) problems.error(where, `"${name}" declares no tools: add \`tools:\` to the connection in .flows/config.yaml (name, method, path, arguments)`)
      else for (const pattern of tools ?? []) {
        if (!declared.some((tool) => matches(pattern, tool))) problems.error(at(where, "tools"), `"${name}" has no tool "${pattern}"${didYouMean(pattern, declared)}`)
      }
    }
    if (write === "allow") problems.warn(at(where, "write"), `the agent writes to ${name} without anyone being asked: use write: ask unless every such write is harmless`)
    return [{ name, write, ...(tools ? { tools } : {}) }]
  })
  if (new Set(grants.map((g) => g.name)).size < grants.length) problems.error(path, "names a connection twice: give it one entry")
  const refused = grants.length && provider !== undefined ? toolsProblem(ctx, provider) : undefined
  if (refused) problems.error(path, refused)
  return grants
}
