// What an agent said and did, in the order it did it.
import { useId, useState } from "react"
import { markdown } from "../../ui/markdown.ts"
import { plural } from "../../model/format.ts"
import { callParts, grouped, withoutAnswer, type LogEntry } from "../model/agent-log.ts"
import "../../styles/runs/agent-log.css"

/** The newest are what a person looks for: the ones before them open on demand. */
const SHOWN = 3

function Calls({ calls }: { calls: string[] }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const more = calls.length - SHOWN
  const shown = open || more < 2 ? calls : calls.slice(-SHOWN)
  return (
    <>
      {more < 2 ? null : <button type="button" className="of-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? `Show the last ${SHOWN}` : `Show ${plural(more, "earlier tool call")}`}</button>}
      <ul id={id}>
        {shown.map((call, i) => {
          const { tool, what } = callParts(call)
          return <li key={calls.length - shown.length + i}><b>{tool}</b> <code title={what}>{what}</code></li>
        })}
      </ul>
    </>
  )
}

/** `answered`: the JSON at the end is shown as the output already. */
export function AgentLog({ entries, answered }: { entries: LogEntry[]; answered: boolean }) {
  const groups = grouped(entries.map((e) => (answered && e.kind === "text" ? { ...e, text: withoutAnswer(e.text) } : e)).filter((e) => e.text))
  return (
    <ol className="of-agent-log">
      {groups.map((group, i) => (
        <li key={i} className={group.kind}>
          {group.kind === "tools" ? <Calls calls={group.calls} /> : group.kind === "text" ? <div className="of-md">{markdown(group.text)}</div> : <p>{group.text}{group.times ? ` (${group.times} times)` : ""}</p>}
        </li>
      ))}
    </ol>
  )
}
