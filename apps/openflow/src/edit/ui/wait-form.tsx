// The settings of a step that waits: for a time, until a date, or for something outside.
import { useState } from "react"
import type { ConnectionsPayload } from "../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"
import { Segmented } from "../../ui"
import { references } from "../model/available.ts"
import { isRaw, type Plain } from "../model/doc.ts"
import { setField } from "../model/fields.ts"
import { CommonSettings } from "./common-settings"
import { asText, ChoiceSetting, LongSetting, More, TextSetting, type Bound } from "./controls"
import { PairsEditor } from "./lists"
import { useKinds } from "./steps/record-trigger"

type Mode = "duration" | "until" | "for"
const KEYS: Mode[] = ["duration", "until", "for"]
type What = "record" | "check" | "files"
const START: Record<What, Plain> = {
  record: { kind: "", when: "" },
  check: { connection: "", get: "/", every: "1m", when: "" },
  files: { paths: "inbox/*.eml" },
}

function Record({ bound }: { bound: Bound }) {
  const { options } = useKinds(asText(bound.get(["for", "record", "kind"])))
  return (
    <>
      <ChoiceSetting bound={bound} path={["for", "record", "kind"]} label="Record" options={options} />
      <TextSetting bound={bound} path={["for", "record", "id"]} label="Which one" mono placeholder="{{ inputs.order }}" hint="The id of one record. Leave it empty to take the first that fits below." />
      <LongSetting bound={bound} path={["for", "record", "when"]} label="Goes on when" rows={2} mono placeholder="record.status == 'paid'" hint="A flow that a mail, a web hook or a payment starts can change the record: this run then goes on." />
    </>
  )
}

function Check({ bound }: { bound: Bound }) {
  const { client } = useFlow()
  const found = useResource<ConnectionsPayload>(client, "/connections", "").data?.connections ?? []
  const chosen = asText(bound.get(["for", "check", "connection"]))
  const connection = found.find((c) => c.name === chosen)
  const web = connection ? connection.type === "http" : bound.get(["for", "check", "tool"]) === undefined
  const names = [...found.map((c) => c.name), ...(chosen && !connection ? [chosen] : [])]
  // A web connection is read at an address, any other through one of its tools.
  const pick = (name: string) => {
    const http = found.find((c) => c.name === name)?.type !== "mcp"
    const now = bound.get(["for", "check"])
    const { tool, arguments: args, get, query, ...rest } = isRaw(now) ? now : {}
    bound.set(["for", "check"], { ...rest, connection: name, ...(http ? { get: get ?? "/", ...(query ? { query } : {}) } : { tool: tool ?? "", ...(args ? { arguments: args } : {}) }) })
  }
  return (
    <>
      <ChoiceSetting bound={{ ...bound, set: (_, value) => pick(asText(value)) }} path={["for", "check", "connection"]} label="Connection to ask" options={[{ value: "", label: "Choose a connection" }, ...names.map((name) => ({ value: name, label: found.find((c) => c.name === name)?.title ?? name }))]} />
      {web ? <TextSetting bound={bound} path={["for", "check", "get"]} label="Address to read" mono placeholder="/runs/{{ inputs.run }}" /> : <TextSetting bound={bound} path={["for", "check", "tool"]} label="Tool to ask" mono hint="It must only read." />}
      <PairsEditor bound={bound} path={["for", "check", web ? "query" : "arguments"]} title={web ? "Search values" : "What the tool is given"} add="Add a value" empty="None." base="name" />
      <TextSetting bound={bound} path={["for", "check", "every"]} label="How often" placeholder="1m" />
      <LongSetting bound={bound} path={["for", "check", "when"]} label="Goes on when" rows={2} mono placeholder="result.status == 'completed'" />
    </>
  )
}

function Files({ bound }: { bound: Bound }) {
  return (
    <>
      <TextSetting bound={bound} path={["for", "files", "paths"]} label="Files to look for" mono placeholder="inbox/*.eml" />
      <LongSetting bound={bound} path={["for", "files", "when"]} label="Only a file where" rows={2} mono placeholder="inputs.message_id in file.data.references" hint="file.path, file.name and file.data, what is in it. Empty takes the first file." />
    </>
  )
}

export function WaitForm({ bound }: { bound: Bound }) {
  const [mode, setMode] = useState<Mode>(KEYS.find((key) => bound.get([key]) !== undefined) ?? "duration")
  const waits = bound.get(["for"])
  const what = (isRaw(waits) ? (Object.keys(waits)[0] as What | undefined) : undefined) ?? "record"
  const refs = references(bound.editor.model!, bound.target.kind === "node" ? bound.target.id : "")
  // Writing in one removes the others.
  const only = (keep: Mode): Bound => ({
    ...bound,
    set: (path, value) => {
      const gone = [...KEYS.filter((key) => key !== keep), ...(keep === "for" ? [] : ["up_to"])]
      bound.editor.apply((text) => setField(gone.reduce((left, key) => setField(left, bound.target, [key], undefined), text), bound.target, path, value), "Edit the wait", `${keep}:${bound.target.kind === "node" ? bound.target.id : ""}`)
    },
  })
  const choose = (next: Mode) => {
    setMode(next)
    if (next === "for" && waits === undefined) only("for").set(["for"], { record: START.record })
  }
  return (
    <>
      <Segmented label="Wait" value={mode} onChange={choose} options={[{ value: "duration", label: "For a time" }, { value: "until", label: "Until a date" }, { value: "for", label: "For something" }]} />
      {mode === "duration" ? <TextSetting bound={only("duration")} path={["duration"]} label="How long" hint="Such as 30s, 5m, 2h or 1d." placeholder="5m" /> : null}
      {mode === "until" ? <LongSetting bound={only("until")} path={["until"]} label="Until" rows={2} mono refs={refs} hint="A date such as 2027-01-31, with a time if needed, or a value that gives one. A past date goes on at once." /> : null}
      {mode === "for" ? (
        <>
          <Segmented label="What it waits for" value={what} onChange={(next) => { if (next !== what) bound.set(["for"], { [next]: START[next] }) }} options={[{ value: "record", label: "A record" }, { value: "check", label: "A service" }, { value: "files", label: "A file" }]} />
          {what === "record" ? <Record bound={bound} /> : what === "check" ? <Check bound={bound} /> : <Files bound={bound} />}
          <TextSetting bound={bound} path={["up_to"]} label="At most" placeholder="14d" hint="Such as 3d, 2wd for working days, 4wh for working hours, or a date. Then it goes on with arrived: false. Empty waits for ever." />
        </>
      ) : null}
      <More><CommonSettings bound={bound} refs={refs} /></More>
    </>
  )
}
