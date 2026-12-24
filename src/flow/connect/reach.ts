// Asks a connection whether it works, and remembers the answer for the lists that show it.
import type { Connection, FlowsConfig } from "../types.ts"
import { ConnectError } from "./error.ts"
import { mask } from "./mask.ts"
import { connectMcp, type Tool } from "./mcp/client.ts"
import { open, readBody } from "./request.ts"
import { secretStates } from "./secrets.ts"
import { connectionList, remember, toolItem } from "./status.ts"
import { renderSecret } from "./template.ts"

const TIMEOUT = 60_000

export async function askTools(root: string, config: FlowsConfig, name: string, connection: Connection & { type: "mcp" }, signal: AbortSignal): Promise<{ revision: string; tools: Tool[] }> {
  const client = await connectMcp(connection, { root, config, signal, timeoutMs: connection.timeout_ms ?? TIMEOUT })
  try {
    const tools = await client.tools()
    remember(root, name, connection, { tools: tools.map(toolItem) })
    return { revision: client.revision, tools }
  } finally {
    await client.close()
  }
}

async function askHttp(root: string, config: FlowsConfig, connection: Connection & { type: "http" }, signal: AbortSignal): Promise<string> {
  const states = secretStates(root, config)
  const headers = Object.fromEntries(Object.entries(connection.headers).map(([key, value]) => [key, String(renderSecret(value, {}, states))]))
  const opened = await open({ url: new URL(connection.base_url), method: "GET", headers, signal, timeoutMs: connection.timeout_ms ?? TIMEOUT, pinned: true })
  const { status } = opened.response
  await readBody(opened.response).catch(() => {})
  opened.done()
  if (status === 401 || status === 403) throw new ConnectError("auth", `${connection.base_url} refused the credentials (${status}): check the headers and secrets`)
  if (status >= 500) throw new ConnectError("http_status", `${connection.base_url} answered ${status}`)
  return `answered ${status}${status >= 400 ? " to a GET of base_url (reachable; that path may simply not exist)" : ""}`
}

/** One line on what answered. Throws when it does not work; both are remembered. */
export async function reach(root: string, config: FlowsConfig, name: string, connection: Connection, signal: AbortSignal): Promise<string> {
  const item = connectionList(root, config).find((i) => i.name === name)
  if (item?.missing.length) throw new ConnectError("secret_missing", item.note!)
  try {
    if (connection.type === "http") {
      const answer = await askHttp(root, config, connection, signal)
      remember(root, name, connection, {})
      return answer
    }
    const { revision, tools } = await askTools(root, config, name, connection, signal)
    return `revision ${revision}, ${tools.length} tool${tools.length === 1 ? "" : "s"}`
  } catch (e) {
    if (!signal.aborted) remember(root, name, connection, { error: mask((e as Error).message).slice(0, 500) })
    throw e
  }
}
