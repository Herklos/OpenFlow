import { Link } from "expo-router"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { useRunStates } from "../api/use-graphs.ts"
import { useNow } from "../api/use-now.ts"
import { DecideForm } from "../forms/decide-form"
import { Strip } from "../graph/strip"
import { ago } from "../model/format.ts"
import { StatusMark } from "../ui/status"
import { TextLink } from "../ui/text"

/** Each waiting request with its drawing, question and choices, answered where it stands. */
export function WaitingList({ needs }: { needs: NeedItem[] }) {
  const now = useNow()
  const states = useRunStates([...new Set(needs.map((n) => n.run))])
  return (
    <ul className="of-list">
      {needs.map((need) => {
        const state = states[need.run]
        const href = `/run?id=${encodeURIComponent(need.run)}&node=${encodeURIComponent(need.node)}`
        return (
          <li key={`${need.run}/${need.node}/${need.index ?? ""}`} className="of-wait">
            <div className="about">
              <h3>
                <StatusMark status={need.request.kind === "interrupted" ? "interrupted" : "waiting"} size={14} />
                <Link href={href}>{need.node_title ?? need.node}{need.index === undefined ? "" : `, item ${need.index + 1}`}</Link>
              </h3>
              <p>{need.title ?? state?.def.title ?? need.flow}</p>
              <p className="since">Waiting since {ago(need.request.since, now)}</p>
              {need.request.kind === "interrupted" ? <p>The host stopped while this step was running.</p> : null}
              <div className="drawing">{state ? <Strip def={state.def} run={state} width={220} /> : null}</div>
              <TextLink href={href as `/run?id=${string}`}>Open the run</TextLink>
            </div>
            <div className="answer">
              <DecideForm need={need} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
