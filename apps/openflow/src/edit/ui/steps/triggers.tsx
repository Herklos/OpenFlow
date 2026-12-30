// What starts a flow by itself, and the most it may spend in a day.
import { useState } from "react"
import { Button, Input, Menu, Select } from "../../../ui"
import { isRaw, type Plain, type Raw } from "../../model/doc.ts"
import { asText, Setting, type Bound } from "../controls"
import { PairsEditor, Problem } from "../lists"
import { Occurrence } from "./occurrence"
import { RecordTrigger } from "./record-trigger"
import { Poll } from "./poll"

export function MoneySetting({ bound, path, label, hint }: { bound: Bound; path: string[]; label: string; hint: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Setting label={label} name={path.join(".")} hint={hint} problems={bound.problems(path.join("."))} onBlur={() => { setDraft(null); bound.editor.seal() }}>
      <Input inputMode="decimal" value={draft ?? asText(bound.get(path))} onChange={(text) => {
        if (!/^\d*\.?\d*$/.test(text)) return
        setDraft(text)
        bound.set(path, Number(text) > 0 ? Number(text) : undefined)
      }} />
    </Setting>
  )
}

const NEW: Record<string, Raw> = {
  schedule: { type: "schedule", every: "1d" },
  files: { type: "files", paths: ["inbox/**"], on: "added" },
  webhook: { type: "webhook", secret: "webhook" },
  poll: { type: "poll", every: "5m", connection: "", tool: "", items: "result", key: "item.id" },
  occurrence: { type: "occurrence", kind: "" },
  record: { type: "record", kind: "", on: "becomes", when: "" },
}
const NAMES: Record<string, string> = { schedule: "Schedule", files: "New files", webhook: "Web hook", poll: "New items in a service", occurrence: "Dates that repeat", record: "A record changes" }

function Schedule({ bound, i, trigger }: { bound: Bound; i: number; trigger: Raw }) {
  const key = trigger.cron !== undefined ? "cron" : "every"
  const { cron: _cron, every: _every, ...rest } = trigger
  return (
    <div className="of-ed-cols">
      <Select label="Kind of schedule" value={key} options={[{ value: "every", label: "Every" }, { value: "cron", label: "Cron" }]} onChange={(v) => bound.set(["triggers", i], { ...rest, ...(v === "cron" ? { cron: "0 9 * * 1" } : { every: "1d" }) })} />
      <Input label="Schedule" mono value={asText(trigger[key])} onChange={(v) => bound.set(["triggers", i, key], v)} />
    </div>
  )
}

function Files({ bound, i, trigger }: { bound: Bound; i: number; trigger: Raw }) {
  const [draft, setDraft] = useState<string | null>(null)
  const paths = Array.isArray(trigger.paths) ? trigger.paths.map(asText).join(", ") : asText(trigger.paths)
  return (
    <>
      <div className="of-ed-cols" onBlur={() => setDraft(null)}>
        <Input label="Folders and files to watch, separated by commas" mono value={draft ?? paths} onChange={(text) => { setDraft(text); bound.set(["triggers", i, "paths"], text.split(",").map((s) => s.trim()).filter(Boolean)) }} />
        <Select label="Start for" value={asText(trigger.on) || "added"} options={[{ value: "added", label: "New files" }, { value: "changed", label: "New and changed files" }]} onChange={(v) => bound.set(["triggers", i, "on"], v)} />
      </div>
      <PairsEditor bound={bound} path={["triggers", i, "inputs"]} title="Inputs it gets" add="Add an input" empty="None. A value can use {{ file.path }} and {{ file.name }}." base="input" initial="{{ file.path }}" />
    </>
  )
}

function Webhook({ bound, i, trigger }: { bound: Bound; i: number; trigger: Raw }) {
  return (
    <>
      <p className="of-ed-url">POST /hook/{bound.editor.name}</p>
      <Input label="Name of the secret that callers sign with" mono value={asText(trigger.secret)} onChange={(v) => bound.set(["triggers", i, "secret"], v)} />
      <p className="of-ed-hint">The secret is listed under secrets in the project settings. The address is on this computer only.</p>
      <PairsEditor bound={bound} path={["triggers", i, "inputs"]} title="Inputs it gets" add="Add an input" empty="None. A value can use {{ request.body }} and {{ request.query }}." base="input" initial="{{ request.body }}" />
    </>
  )
}

export function Triggers({ bound }: { bound: Bound }) {
  const value = bound.get(["triggers"])
  const list: Plain[] = Array.isArray(value) ? value : []
  return (
    <section className="of-ed-section" onBlur={bound.editor.seal}>
      <div className="of-ed-head"><h3>Starts by itself</h3><code aria-hidden="true">triggers</code></div>
      {list.length ? null : <p className="of-ed-hint">Runs only when someone starts it.</p>}
      {list.map((item, i) => {
        const trigger = isRaw(item) ? item : {}
        const type = asText(trigger.type)
        const Form = type === "schedule" ? Schedule : type === "files" ? Files : type === "webhook" ? Webhook : type === "poll" ? Poll : type === "occurrence" ? Occurrence : type === "record" ? RecordTrigger : null
        return (
          <div className="of-ed-item" key={i}>
            {/* Other kinds of trigger are shown as they are and left as written. */}
            {Form ? <Form bound={bound} i={i} trigger={trigger} /> : <p className="of-ed-hint">Starts from a {type} trigger. Edit it in the YAML tab.</p>}
            <div className="of-ed-between">
              <span className="of-ed-hint">{NAMES[type] ?? type}</span>
              <Button kind="quiet" small label={`Remove trigger ${i + 1}`} onPress={() => bound.set(["triggers"], list.filter((_, at) => at !== i), "Remove a trigger")}>Remove</Button>
            </div>
          </div>
        )
      })}
      <Problem bound={bound} path="triggers" />
      <Menu label="Add a trigger" items={Object.keys(NEW).map((type) => ({ label: NAMES[type]!, onSelect: () => bound.set(["triggers"], [...list, NEW[type]!], "Add a trigger") }))} />
    </section>
  )
}
