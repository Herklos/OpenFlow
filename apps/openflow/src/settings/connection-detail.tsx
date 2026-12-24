import type { ConnectionRow, ConnectionTool } from "../../../../src/flow/web/contract-settings.ts"
import { DataTable } from "../data/table"
import { EFFECTS } from "./connections.ts"
import { CopyLine } from "./kit/copy-line"
import { StateWord } from "./kit/state-word"

export function Secrets({ secrets }: { secrets: ConnectionRow["secrets"] }) {
  if (!secrets.length) return <p className="of-settings-note">It needs no secret.</p>
  return (
    <section className="of-secrets" aria-label="Secrets">
      <h3>Secrets</h3>
      <ul>
        {secrets.map((secret) => (
          <li key={secret.name}>
            <span className="title">{secret.name}</span>
            <StateWord mark={secret.set ? "succeeded" : "interrupted"} word={secret.set ? "Set" : "Missing"} />
            <p>{secret.set ? "To change it, edit" : "Add"} this line, with your value after the sign, in .flows/secrets.env. Or set {secret.env} in the environment where openflow runs.</p>
            <CopyLine text={`${secret.env}=`} label={`the line for ${secret.env}`} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ToolName({ tool }: { tool: ConnectionTool }) {
  return (
    <details className="of-tool">
      <summary>{tool.name}</summary>
      {tool.arguments.length ? (
        <ul aria-label={`Arguments of ${tool.name}`}>
          {tool.arguments.map((arg) => (
            <li key={arg.name}>
              <code>{arg.name}</code>
              <span>{[arg.type, arg.required ? "required" : "optional"].filter(Boolean).join(", ")}</span>
              {arg.description ? <span>{arg.description}</span> : null}
            </li>
          ))}
        </ul>
      ) : <p>Takes no arguments.</p>}
    </details>
  )
}

export function Tools({ connection }: { connection: ConnectionRow }) {
  const { tools } = connection
  if (connection.type !== "mcp") return null
  if (!tools) return <p className="of-settings-note">Press Test to reach the server and list its tools.</p>
  if (!tools.length) return <p className="of-settings-note">The server offers no tools.</p>
  return (
    <section className="of-tools" aria-label="Tools">
      <h3>Tools</h3>
      <p className="of-settings-note">Open a name to see what it takes.</p>
      <DataTable
        label={`Tools of ${connection.title ?? connection.name}`}
        columns={[{ title: "Name" }, { title: "What it does" }, { title: "Effect" }]}
        rows={tools.map((tool) => {
          const what = tool.description ?? tool.title ?? ""
          return {
            key: tool.name,
            cells: [<ToolName tool={tool} />, what ? <span className="of-tool-what">{what}</span> : <span className="of-none">Not described</span>, EFFECTS[tool.effect]],
            sort: [tool.name, what, EFFECTS[tool.effect]],
          }
        })}
      />
    </section>
  )
}
