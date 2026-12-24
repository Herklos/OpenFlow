// GET /api/flow/connections and POST /api/flow/connections/:name/test.
import { reach } from "../connect/reach.ts"
import { connectionList } from "../connect/status.ts"
import { loadConfig, loadFlows } from "../def/index.ts"
import type { LoadedFlow } from "../types.ts"
import type { ConnectionRow, ConnectionsPayload } from "./contract.ts"
import { HttpError, ok, type Reply } from "./http.ts"

const TEST_MS = 20_000

function usedBy(flows: LoadedFlow[], name: string): ConnectionRow["used_by"] {
  return flows.flatMap(({ name: flow, def }) => {
    const nodes = (def?.nodes ?? []).filter((n) => (n.type === "http" || n.type === "tool") && n.connection === name).map((n) => n.id)
    return nodes.length ? [{ flow, ...(def?.title ? { title: def.title } : {}), nodes }] : []
  })
}

export function connectionRows(root: string): ConnectionsPayload {
  const { config } = loadConfig(root)
  const flows = loadFlows(root, config)
  return { connections: connectionList(root, config).map((item) => ({ ...item, used_by: usedBy(flows, item.name) })) }
}

/** A connection that does not work is an answer, not an error: the row says why. */
export async function testConnection(root: string, name: string): Promise<Reply> {
  const { config } = loadConfig(root)
  const all = config.connections ?? {}
  if (!Object.hasOwn(all, name)) throw new HttpError(404, "unknown_connection", "No such connection.")
  await reach(root, config, name, all[name]!, AbortSignal.timeout(TEST_MS)).catch(() => {})
  return ok(connectionRows(root).connections.find((row) => row.name === name)!)
}
