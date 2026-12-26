import { useRef, useState } from "react"
import type { ConnectionRow, ConnectionsPayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { dateText } from "../data/format.ts"
import { Empty, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Secrets, Tools } from "./connection-detail"
import { CONNECTION_STATES, EXAMPLE_YAML, orderConnections, replaceConnection, testedText } from "./connections.ts"
import { CopyLine } from "./kit/copy-line"
import { Disclosure } from "./kit/disclosure"
import { FlowLinks } from "./kit/flow-links"
import { StateWord } from "./kit/state-word"
import { Converters } from "./project/converters"
import { useFresh } from "./use-fresh.ts"

function Test({ connection, onTested }: { connection: ConnectionRow; onTested: (row: ConnectionRow) => void }) {
  const flow = useFlow()
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState("")
  const test = async () => {
    setBusy(true)
    setSaid("")
    try {
      const row = await flow.client.post<ConnectionRow>(`/connections/${encodeURIComponent(connection.name)}/test`, {})
      onTested(row)
      setSaid(testedText(row))
    } catch (problem) {
      const failed = problem as ApiError
      setSaid(["Test failed.", failed.message, failed.next].filter(Boolean).join(" "))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="of-actions">
      <Button small busy={busy} disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} label={`Test ${connection.title ?? connection.name}`} onPress={() => void test()}>Test</Button>
      <span className="of-result" role="status">{said}</span>
    </div>
  )
}

function Row({ connection, onTested }: { connection: ConnectionRow; onTested: (row: ConnectionRow) => void }) {
  const checked = connection.checked_at ? dateText(connection.checked_at, "datetime") : undefined
  return (
    <Disclosure
      summary={
        <>
          <span className="title">{connection.title ?? connection.name}</span>
          <StateWord {...CONNECTION_STATES[connection.state]} />
          <span className="sub target">{connection.target}</span>
          {connection.note ? <span className="note">{connection.note}</span> : null}
        </>
      }
      aside={<FlowLinks flows={connection.used_by} />}
    >
      <p className="of-settings-note">
        {connection.type === "mcp" ? "An MCP server" : "A web address (HTTP)"}, named {connection.name} in your flows.{checked ? ` Last checked ${checked}.` : ""}
      </p>
      <Test connection={connection} onTested={onTested} />
      <Secrets secrets={connection.secrets} />
      <Tools connection={connection} />
    </Disclosure>
  )
}

export function ConnectionsSection() {
  const flow = useFlow()
  const found = useResource<ConnectionsPayload>(flow.client, "/connections", `${flow.live.all}.${flow.live.flows}`)
  const [data, setData] = useFresh(found.data)
  const first = useRef<string[] | undefined>(undefined)
  if (!data) return found.error ? <LoadError error={found.error} /> : <Loading />
  // The order is that of the first look: a row stays where it is when a test changes its state.
  first.current ??= orderConnections(data.connections).map((c) => c.name)
  const place = (name: string) => (first.current!.indexOf(name) + 1 || Number.MAX_SAFE_INTEGER)
  const list = [...data.connections].sort((a, b) => place(a.name) - place(b.name))
  return (
    <>
      {found.error ? <LoadError error={found.error} /> : null}
      {list.length ? (
        <>
          <div className="of-settings-intro"><p>Outside services your flows read from or write to.</p></div>
          <ul className="of-list">
            {list.map((connection) => (
              <li key={connection.name}>
                <Row connection={connection} onTested={(row) => setData({ connections: replaceConnection(data.connections, row) })} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <Empty title="No connections yet" body="A connection lets a flow read from or write to an outside service, such as a help desk or a notes app. To add one, put this in .flows/config.yaml with your own address, then give the secret a value." />
          <CopyLine block text={EXAMPLE_YAML} label="the example connection" />
        </>
      )}
      <Converters />
    </>
  )
}
