import { useState, type ReactNode } from "react"
import type { FlowNode, Json, NodeState } from "../../../../src/flow/types.ts"
import { pretty } from "../model/format.ts"
import { choiceLabel } from "../model/node-text.ts"
import { Button } from "../ui/button"
import { Code, Text } from "../ui/text"

type Map = { [key: string]: Json }
const isMap = (value: Json | undefined): value is Map => Boolean(value) && typeof value === "object" && !Array.isArray(value)

/** What a person chose at a step, as its status line says it. Undefined for every other step. */
export function decided(node: FlowNode, state: NodeState): string | undefined {
  const choice = state.status === "succeeded" ? choiceLabel(node, state.output) : undefined
  return choice && `Decided: ${choice}`
}

function Block({ label, text }: { label: string; text: string }) {
  return <div><Text size={12} tone="ink2">{label}</Text><Code label={label}>{text}</Code></div>
}

/** Fields of a value under their names: short ones in line, long text as text, nested data as JSON. */
function Values({ value, label }: { value: Json; label: string }) {
  if (!isMap(value)) return <Code label={label}>{pretty(value)}</Code>
  return (
    <dl className="of-values">
      {Object.entries(value).map(([name, item]) => {
        const long = typeof item === "string" ? item.length > 80 || item.includes("\n") : typeof item === "object" && item !== null
        return <div key={name}><dt>{name}</dt><dd>{long ? <Code label={name}>{pretty(item)}</Code> : item === "" ? "Empty" : String(item)}</dd></div>
      })}
    </dl>
  )
}

function view(node: FlowNode, value: Json, exit: number | undefined): ReactNode {
  if (node.type === "human" && isMap(value) && typeof value.choice === "string") {
    const fields = isMap(value.fields) ? value.fields : {}
    return (
      <>
        <Text size={15} weight={600}>Decision: {choiceLabel(node, value)}</Text>
        {typeof value.note === "string" && value.note ? <Values label="Note" value={{ Note: value.note }} /> : null}
        {typeof value.by === "string" && value.by ? <Values label="Decided by" value={{ "Decided by": value.by }} /> : null}
        {Object.keys(fields).length ? <Values label="Fields" value={fields} /> : null}
      </>
    )
  }
  if (node.type !== "script") return <Values label={`Output of ${node.id}`} value={value} />
  const streams = isMap(value) && typeof value.stdout === "string" && typeof value.stderr === "string" ? value : undefined
  const code = typeof streams?.exit_code === "number" ? streams.exit_code : exit
  return (
    <>
      {code === undefined ? null : <Text size={13}>Exit code {code}</Text>}
      {streams
        ? ["stdout", "stderr"].map((name) => (streams[name] ? <Block key={name} label={name} text={String(streams[name])} /> : null))
        : <Values label={`Output of ${node.id}`} value={value} />}
    </>
  )
}

export function NodeOutput({ node, state }: { node: FlowNode; state: NodeState }) {
  const [raw, setRaw] = useState(false)
  const output = state.output!
  // A step that loops keeps its last output until the new visit ends.
  const stale = !["succeeded", "failed", "skipped", "cancelled"].includes(state.status) && state.visit > 1
  const exit = state.attempts[state.attempts.length - 1]?.exit_code
  return (
    <section>
      <h3>{stale ? "Output of the visit before" : "Output"}</h3>
      {raw ? <Code label={`Raw output of ${node.id}`}>{pretty(output)}</Code>
        : node.for_each && Array.isArray(output)
          ? output.map((item, i) => <div key={i} className="of-stack" style={{ gap: 8 }}><Text size={13} weight={600}>Item {i + 1}</Text>{view(node, item, undefined)}</div>)
          : view(node, output, exit)}
      <Button kind="quiet" small pressed={raw} onPress={() => setRaw(!raw)}>Show raw</Button>
    </section>
  )
}
