// `call`: try one tool by hand. A tool that may write needs `--write`.
import { mask, maskData } from "../../connect/mask.ts"
import { connectMcp } from "../../connect/mcp/client.ts"
import { isObject } from "../../def/expr-eval.ts"
import { findTool, TOOL_TIMEOUT, toolOutput } from "../../run/exec/tool.ts"
import type { Json } from "../../types.ts"
import { CliError, pairs, parse, projectConfig, projectRoot, USAGE, type Command } from "../common.ts"
import { interruptible, pickConnection } from "./connections.ts"

/** Text stays text where the tool wants a string; otherwise JSON is read when it is JSON. */
function typed(values: Record<string, string>, schema: Json | undefined): Record<string, Json> {
  const properties = isObject(schema) && isObject(schema.properties) ? schema.properties : {}
  return Object.fromEntries(Object.entries(values).map(([name, text]) => {
    const spec = Object.hasOwn(properties, name) ? properties[name] : undefined
    if (isObject(spec) && spec.type === "string") return [name, text]
    try { return [name, JSON.parse(text) as Json] } catch { return [name, text] }
  }))
}

export const call: Command = async (context, argv) => {
  const args = parse(argv, { write: "boolean" }, 2, 100, USAGE.call)
  const [name, wanted, ...rest] = args.args
  const root = projectRoot(context.cwd)
  const config = projectConfig(root)
  const connection = pickConnection(config, name!)
  if (connection.type !== "mcp") throw new CliError(`"${name}" is an http connection: call tries the tools of mcp connections; use an http node for this one`)
  const values = pairs(rest, "call")
  return interruptible(async (signal) => {
    const client = await connectMcp(connection, { root, config, signal, timeoutMs: connection.timeout_ms ?? TOOL_TIMEOUT })
    try {
      const tool = findTool(await client.tools(), wanted!, name!)
      if (!tool.readOnly && !args.flag("write")) throw new CliError(`${tool.name} may write (the server does not say it only reads): add --write to call it`)
      const result = await client.call(tool, typed(values, tool.inputSchema))
      context.out(mask(JSON.stringify(maskData(toolOutput(result)), null, 2)))
      if (result.isError !== true) return 0
      context.err(`openflow: ${tool.name} failed`)
      return 1
    } finally {
      await client.close()
    }
  })
}
