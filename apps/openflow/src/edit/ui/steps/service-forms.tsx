// Calling a web service, and using one tool of a connected server.
import type { ConnectionRow, ConnectionsPayload } from "../../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../../api/live.tsx"
import { useResource } from "../../../api/use-resource.ts"
import { references } from "../../model/available.ts"
import { isRaw } from "../../model/doc.ts"
import { METHODS } from "../../model/steps.ts"
import { CommonSettings } from "../common-settings"
import { asText, ChoiceSetting, LongSetting, More, TextSetting, type Bound } from "../controls"
import { PairsEditor, ShapeEditor } from "../lists"
import { BodySetting, CodesSetting, Pick, TypedSetting, Unapproved } from "./parts"

/** The connections of one type. None when the list cannot be read, and the name is typed instead. */
function useConnections(type: ConnectionRow["type"]): ConnectionRow[] {
  const { client } = useFlow()
  const data = useResource<ConnectionsPayload>(client, "/connections", "").data
  return (data?.connections ?? []).filter((c) => c.type === type)
}

const named = (rows: ConnectionRow[]) => rows.map((c) => ({ value: c.name, label: c.title ? `${c.title} (${c.name})` : c.name }))
const refsOf = (bound: Bound) => references(bound.editor.model!, bound.target.kind === "node" ? bound.target.id : "")

export function HttpForm({ bound }: { bound: Bound }) {
  const refs = refsOf(bound)
  const connections = useConnections("http")
  const json = (asText(bound.get(["output_as"])) || "json") === "json"
  return (
    <>
      <Pick bound={bound} path={["connection"]} label="Connection" hint="Where to call and how to sign in, from the project settings." names={named(connections)} none="No connection" />
      <ChoiceSetting bound={bound} path={["method"]} label="Method" options={METHODS.map((m) => ({ value: m, label: m }))} />
      <LongSetting bound={bound} path={["url"]} label="Address or path" rows={2} mono refs={refs} hint="A full https address, or a path such as /tickets on the connection." />
      <Unapproved bound={bound} />
      <PairsEditor bound={bound} path={["query"]} title="Query" add="Add a query value" empty="None." />
      <BodySetting bound={bound} path={["body"]} label="Body" hint="Fields as YAML or JSON, or plain text." />
      <PairsEditor bound={bound} path={["files"]} title="Files to send" add="Add a file" empty="None. The name is the field of the form, the value a path or a file of an earlier step." base="file" />
      <ChoiceSetting bound={bound} path={["output_as"]} label="Read the reply as" fallback="json" options={[{ value: "json", label: "JSON" }, { value: "text", label: "Text" }, { value: "file", label: "A file of the run" }]} />
      {json ? <ShapeEditor bound={bound} path={["output"]} title="Check the reply body" /> : null}
      <More>
        <PairsEditor bound={bound} path={["headers"]} title="Headers" add="Add a header" empty="Only those of the connection." base="x-name" />
        <TextSetting bound={bound} path={["body_file"]} label="Send one file as the body" placeholder="{{ nodes.report.artifacts }}" hint="In place of a body and a form." mono />
        <CodesSetting bound={bound} path={["ok_status"]} label="Status codes that count as success" hint="Such as 200, 404. Empty means any 2xx." />
        <CommonSettings bound={bound} refs={refs} />
      </More>
    </>
  )
}

export function ToolForm({ bound }: { bound: Bound }) {
  const refs = refsOf(bound)
  const connections = useConnections("mcp")
  const connection = connections.find((c) => c.name === bound.get(["connection"]))
  const tools = connection?.tools ?? []
  const tool = tools.find((t) => t.name === bound.get(["tool"]))
  const known = tool?.arguments.map((a) => a.name) ?? []
  const written = bound.get(["arguments"])
  const extra = isRaw(written) ? Object.keys(written).filter((name) => !known.includes(name)) : []
  return (
    <>
      <Pick bound={bound} path={["connection"]} label="Connection" hint="A server from the project settings." names={named(connections)} none="Choose a connection" />
      <Pick bound={bound} path={["tool"]} label="Tool" hint={tool?.description} names={tools.map((t) => ({ value: t.name, label: t.title ? `${t.title} (${t.name})` : t.name }))} none="Choose a tool" />
      <Unapproved bound={bound} effect={tool?.effect} />
      {tool?.arguments.map((a) => (
        <TypedSetting key={`${tool.name}.${a.name}`} bound={bound} path={["arguments", a.name]} type={a.type} label={a.required ? `${a.name} (required)` : a.name} hint={a.description} />
      ))}
      <PairsEditor bound={bound} path={["arguments"]} hide={known} title={known.length ? "Other arguments" : "Arguments"} add="Add an argument" empty={extra.length || known.length ? "None." : "What the tool is given."} />
      <ChoiceSetting bound={bound} path={["effect"]} label="What it does" options={[{ value: "", label: tool && tool.effect !== "unknown" ? `As the server says: ${tool.effect === "read" ? "only reads" : "changes data"}` : "Taken to change data" }, { value: "read", label: "Only reads" }, { value: "write", label: "Changes data" }]} />
      <More>
        <ShapeEditor bound={bound} path={["output"]} title="Check the answer" />
        <CommonSettings bound={bound} refs={refs} />
      </More>
    </>
  )
}
