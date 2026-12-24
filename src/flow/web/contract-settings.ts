// What the settings page reads and writes: spending caps, providers and connections (docs/NEXT.md, F and P).

export type LimitLevel = "all" | "provider" | "domain" | "flow"
export type LimitRow = {
  level: LimitLevel
  /** Empty for `all`. */
  name: string
  title?: string
  /** No cap when absent. */
  day_cost_usd?: number
  spent_usd: number
  /** Attempts today whose model has no known price: they are not in `spent_usd`. */
  unpriced: number
  /** Runs paused by this cap now. */
  paused: number
  /** Hash of the file the cap is written in. */
  base: string
}
/** GET /api/flow/limits. `all` first, then providers, domains and flows, by name. */
export type LimitsPayload = { rows: LimitRow[]; unpriced: "ask" | "allow"; /** When the day ends, local midnight. */ resets_at: string; /** Paid providers that no cap covers. */ uncovered: string[] }
/** PUT /api/flow/limits, answered with LimitsPayload; 409 `changed` when the file is no longer `base`. */
export type LimitBody = { level: LimitLevel; name: string; day_cost_usd: number | null; base: string }

export type CatalogModel = { id: string; name?: string; context?: number; /** USD for a million tokens. */ input_usd?: number; output_usd?: number }
export type CatalogProvider = {
  id: string
  name: string
  signed_in: boolean
  /** Stopped after repeated account or quota errors, with what it said. */
  suspended?: { since: string; message: string }
  /** What to do when it is not signed in: a command to copy, or a variable to set. */
  next?: { command?: string; env?: string }
  models: CatalogModel[]
  /** Flows that use it. */
  flows: string[]
}
/** GET /api/flow/catalog. `error` when opencode could not be asked. */
export type CatalogPayload = { providers: CatalogProvider[]; error?: string }
/** POST /api/flow/catalog/:id/check and /resume */
export type CatalogCheck = { ok: boolean; message: string }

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
