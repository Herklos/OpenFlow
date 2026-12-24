// What the page reads about connections (docs/NEXT.md, F).

export type ConnectionTool = { name: string; title?: string; description?: string; effect: "read" | "write" | "unknown"; arguments: { name: string; type?: string; required: boolean; description?: string }[] }
export type ConnectionState = "ok" | "unchecked" | "missing" | "failed"
export type ConnectionRow = {
  name: string
  title?: string
  type: "http" | "mcp"
  /** The address or the command, never a header or a variable's value. */
  target: string
  state: ConnectionState
  /** Why it is not ok. */
  note?: string
  checked_at?: string
  /** Secrets it reads, and whether each has a value. */
  secrets: { name: string; env: string; set: boolean }[]
  /** Known once it was reached, for `mcp`. */
  tools?: ConnectionTool[]
  used_by: { flow: string; title?: string; nodes: string[] }[]
}
/** GET /api/flow/connections */
export type ConnectionsPayload = { connections: ConnectionRow[] }
/** POST /api/flow/connections/:name/test answers with the ConnectionRow as it is now. */
