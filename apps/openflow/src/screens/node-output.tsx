import { useState, type ReactNode } from "react"
import type { FlowNode, Json, NodeState, OutputSchema, RunState } from "../../../../src/flow/types.ts"
import { itemLine, itemNames, itemOrder, itemRows, type ItemRow } from "../data/items.ts"
import { isDiff, isObj } from "../data/shape.ts"
import { DataTable } from "../data/table"
import { Value } from "../data/value"
import { pretty } from "../model/format.ts"
import { choiceLabel } from "../model/node-text.ts"
import { useEvents } from "../replay/use-events.ts"
import { Button } from "../ui/button"
import { Status } from "../ui/status"
import { Code, Text } from "../ui/text"

/** What a person chose at a step, as its status line says it. Undefined for every other step. */
export function decided(node: FlowNode, state: NodeState): string | undefined {
  const choice = state.status === "succeeded" ? choiceLabel(node, state.output) : undefined
  return choice && `Decided: ${choice}`
}

const schemaOf = (node: FlowNode): OutputSchema | undefined => (node.type === "agent" || node.type === "script" ? node.output : undefined)

function Block({ label, text }: { label: string; text: string }) {
  return <div><Text size={12} tone="ink2">{label}</Text>{isDiff(text) ? <Value value={text} look={{ format: "diff" }} label={label} /> : <Code label={label}>{text}</Code>}</div>
}

/** What a step gave, in the way of its type. `list`: the outputs of every item of the step at once. */
export function outputView(node: FlowNode, value: Json, exit: number | undefined, label: string, list = false): ReactNode {
  if (list && Array.isArray(value)) return value.map((one, i) => (one === null ? null : <div key={i}><Text size={13} weight={600}>Item {i + 1}</Text>{outputView(node, one, undefined, `${label}, item ${i + 1}`)}</div>))
  if (node.type === "human" && isObj(value) && typeof value.choice === "string") {
    const fields = isObj(value.fields) ? value.fields : {}
    // The fields asked for carry their own titles and formats.
    const schema = { type: "object", properties: node.fields } as unknown as OutputSchema
    return (
      <>
        <Text size={15} weight={600}>Decision: {choiceLabel(node, value)}</Text>
        {typeof value.note === "string" && value.note ? <><Text size={12} tone="ink2">Note</Text><Value value={value.note} label="Note" /></> : null}
        {typeof value.by === "string" && value.by ? <Text size={13} tone="ink2">Decided by {value.by}</Text> : null}
        {Object.keys(fields).length ? <Value value={fields} schema={schema} label="Fields" /> : null}
      </>
    )
  }
  // What a record node keeps to notice later changes says nothing to a reader, and the kind is in the step itself.
  if (node.type === "record") {
    const plain = (one: Json): Json => { if (!isObj(one) || typeof one.hash !== "string") return one; const { hash: _hash, kind: _kind, ...rest } = one; return rest }
    return <Value value={Array.isArray(value) ? value.map(plain) : plain(value)} label={label} />
  }
  // The headers of a reply are rarely what is looked for: they stay under Show raw.
  if (node.type === "http" && isObj(value) && "headers" in value && "status" in value) {
    const { headers: _, ...reply } = value
    return <Value value={reply} label={label} />
  }
  // The choice is in the status line, and the talk is above: what is left is what the agent wrote.
  if (node.type === "chat" && isObj(value)) {
    const { choice: _choice, turns: _turns, ...written } = value
    return Object.keys(written).length ? <Value value={written} schema={node.output} label={label} /> : <Text size={13} tone="ink2">Ended with: {choiceLabel(node, value)}</Text>
  }
  const shown = <Value value={value} schema={schemaOf(node)} label={label} />
  if (node.type !== "script") return shown
  const streams = isObj(value) && typeof value.stdout === "string" && typeof value.stderr === "string" ? value : undefined
  const code = typeof streams?.exit_code === "number" ? streams.exit_code : exit
  return (
    <>
      {code === undefined ? null : <Text size={13}>Exit code {code}</Text>}
      {streams ? ["stdout", "stderr"].map((name) => (streams[name] ? <Block key={name} label={name} text={String(streams[name])} /> : null)) : shown}
    </>
  )
}

type ItemsProps = { run: RunState; node: FlowNode; state: NodeState; at: number | null; log?: (index: number) => ReactNode }

/** The items of a `for_each` step: a short table with what failed first, and one item open at a time. */
function Items({ run, node, state, at, log }: ItemsProps) {
  const journal = useEvents(run)
  const ended = ["succeeded", "failed", "cancelled", "skipped"].includes(state.status)
  const rows = itemOrder(itemRows(journal.events, node.id, state.visit, state.items!.total, ended && journal.events.length > 0, at))
  // Until the person picks one, the first item that needs a look is open.
  const [picked, setPicked] = useState<number | null | undefined>(undefined)
  const first = rows[0] && ["failed", "waiting", "interrupted", "running"].includes(rows[0].status) ? rows[0].index : null
  const open = picked === undefined ? first : picked
  const row = rows.find((r) => r.index === open)
  const names = itemNames(run, node)
  const nameOf = (index: number) => names[index] || `Item ${index + 1}`
  const output = (r: ItemRow) => r.output ?? (Array.isArray(state.output) ? state.output[r.index] : undefined) ?? undefined
  if (!journal.events.length) {
    return journal.error
      ? <><Text size={13} tone="failed" alert>Could not load the items. {journal.error}</Text><Button small onPress={journal.retry}>Try again</Button></>
      : <Text size={13} tone="ink2">Loading the items.</Text>
  }
  const value = row && output(row)
  return (
    <>
      <DataTable
        label={`Items of ${node.id}`}
        columns={[{ title: "Item" }, { title: "Result" }]}
        rows={rows.map((r) => {
          const line = itemLine({ ...r, output: output(r) })
          return {
            key: String(r.index),
            cells: [
              <button type="button" className="of-item" aria-expanded={r.index === open} onClick={() => setPicked(r.index === open ? null : r.index)}><span className="name">{nameOf(r.index)}</span><Status status={r.status} /></button>,
              <span className="of-compact" title={line}>{line}</span>,
            ],
            sort: [names[r.index] || r.index + 1, line || null],
          }
        })}
      />
      {row ? (
        <div className="of-item-open">
          <Text size={13} weight={800}>{nameOf(row.index)}</Text>
          {row.error ? <Text size={13} tone="failed">{row.error}</Text> : null}
          {value === undefined ? (row.error ? null : <Text size={13} tone="ink2">No output yet.</Text>) : outputView(node, value, undefined, `Output of item ${row.index + 1}`)}
          {log && row.status !== "pending" && row.status !== "skipped" ? log(row.index) : null}
        </div>
      ) : null}
    </>
  )
}

export function NodeOutput({ run, node, state, at, log }: ItemsProps) {
  const [raw, setRaw] = useState(false)
  const output = state.output
  const each = Boolean(node.for_each && state.items?.total)
  // A step that loops keeps its last output until the new visit ends.
  const stale = !each && !["succeeded", "failed", "skipped", "cancelled"].includes(state.status) && state.visit > 1
  const exit = state.attempts[state.attempts.length - 1]?.exit_code
  return (
    <section>
      <h3>{each ? "Items" : stale ? "Output of the visit before" : "Output"}</h3>
      {raw && output !== undefined ? <Code label={`Raw output of ${node.id}`}>{pretty(output)}</Code>
        : each ? <Items run={run} node={node} state={state} at={at} log={log} />
          : outputView(node, output!, exit, `Output of ${node.id}`)}
      {output === undefined ? null : <Button kind="quiet" small pressed={raw} onPress={() => setRaw(!raw)}>Show raw</Button>}
    </section>
  )
}
