// What the connections list works out before it draws. Pure, so it is tested without a page.
import type { ConnectionRow, ConnectionState, ConnectionTool } from "../../../../src/flow/web/contract-settings.ts"

export const CONNECTION_STATES: Record<ConnectionState, { word: string; mark: string }> = {
  ok: { word: "Works", mark: "succeeded" },
  unchecked: { word: "Not checked yet", mark: "pending" },
  missing: { word: "Needs a secret", mark: "interrupted" },
  failed: { word: "Failed", mark: "failed" },
}

export const EFFECTS: Record<ConnectionTool["effect"], string> = { read: "Reads", write: "Changes things", unknown: "Not known" }

const RANK: Record<ConnectionState, number> = { failed: 0, missing: 1, unchecked: 2, ok: 3 }
/** What needs a person comes first. */
export const orderConnections = (list: ConnectionRow[]): ConnectionRow[] => [...list].sort((a, b) => RANK[a.state] - RANK[b.state])

export const replaceConnection = (list: ConnectionRow[], row: ConnectionRow): ConnectionRow[] => list.map((old) => (old.name === row.name ? row : old))

export function testedText(row: ConnectionRow): string {
  const name = row.title ?? row.name
  return `Tested ${name}: ${CONNECTION_STATES[row.state].word.toLowerCase()}.`
}

export const EXAMPLE_YAML = `secrets:
  helpdesk: { env: HELPDESK_TOKEN }
connections:
  helpdesk:
    type: http
    base_url: "https://help.example.com/api"
    headers: { authorization: "Bearer \${{ secret.helpdesk }}" }
`
