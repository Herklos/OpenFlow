// A trigger that asks a service every so often what is new.
import type { ConnectionsPayload } from "../../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../../api/live.tsx"
import { useResource } from "../../../api/use-resource.ts"
import { Input, Select, Switch } from "../../../ui"
import type { Raw } from "../../model/doc.ts"
import { asText, type Bound } from "../controls"
import { PairsEditor } from "../lists"

export function Poll({ bound, i, trigger }: { bound: Bound; i: number; trigger: Raw }) {
  const { client } = useFlow()
  const found = useResource<ConnectionsPayload>(client, "/connections", "").data?.connections ?? []
  const at = (key: string) => ["triggers", i, key]
  const chosen = asText(trigger.connection)
  const connection = found.find((c) => c.name === chosen)
  const web = connection ? connection.type === "http" : trigger.get !== undefined
  const pick = (name: string) => {
    const http = found.find((c) => c.name === name)?.type === "http"
    const { tool, arguments: args, effect, get, query, ...rest } = trigger
    bound.set(["triggers", i], { ...rest, connection: name, ...(http ? { get: get ?? "/", ...(query ? { query } : {}) } : { tool: tool ?? "", ...(args ? { arguments: args } : {}), ...(effect ? { effect } : {}) }) })
  }
  const text = (key: string, label: string, placeholder?: string) => <Input label={label} placeholder={placeholder} mono value={asText(trigger[key])} onChange={(v) => bound.set(at(key), v || undefined)} />
  const names = [...found.map((c) => c.name), ...(chosen && !connection ? [chosen] : [])]
  return (
    <>
      <div className="of-ed-cols">
        <Select label="Connection to ask" value={chosen} options={[{ value: "", label: "Choose a connection" }, ...names.map((name) => ({ value: name, label: found.find((c) => c.name === name)?.title ?? name }))]} onChange={pick} />
        <Input label="How often" mono value={asText(trigger.every)} onChange={(v) => bound.set(at("every"), v)} />
      </div>
      {web ? <div className="of-ed-labelled"><span>Address to read</span>{text("get", "Address to read", "/tickets")}</div> : <div className="of-ed-labelled"><span>Tool to ask. It must only read.</span>{text("tool", "Tool to ask", "search")}</div>}
      <PairsEditor bound={bound} path={["triggers", i, web ? "query" : "arguments"]} title={web ? "Search values" : "What the tool is given"} add="Add a value" empty="None." base="name" />
      <div className="of-ed-labelled"><span>Where the list is in the answer</span>{text("items", "Where the list is in the answer", "result")}</div>
      <div className="of-ed-labelled"><span>What tells one item from another</span>{text("key", "What tells one item from another", "item.id")}</div>
      <div className="of-ed-labelled"><span>Only items where</span>{text("when", "Only items where", "item.unread")}</div>
      <PairsEditor bound={bound} path={["triggers", i, "inputs"]} title="Inputs it gets" add="Add an input" empty="None. A value can use {{ item }}." base="input" initial="{{ item.id }}" />
      <Switch label="Also start for what is there already" checked={trigger.backlog === true} onChange={(on) => bound.set(at("backlog"), on || undefined)} />
      <p className="of-ed-hint">One run starts for each item it has not seen before, at most 20 each time.</p>
    </>
  )
}
