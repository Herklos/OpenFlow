// Run replay. `shown` is the run as the page should draw it: the run itself when live, else its state at the head.
// `at` is null when live, otherwise the moment shown (ms since 1970): actions still apply to now, so say so.
import { useMemo, useState, type ReactNode } from "react"
import type { FlowEvent, RunState } from "../../../../src/flow/types.ts"
import { partName } from "../model/node-text.ts"
import { useNow } from "../ui"
import { ReplayBar } from "./bar.tsx"
import { buildAxis } from "./model/axis.ts"
import { buildTimeline } from "./model/timeline.ts"
import { position, sentence, type ChoiceOf } from "./model/words.ts"
import { useCursor } from "./use-cursor.ts"
import { useEvents } from "./use-events.ts"
import "./replay.css"

export function useReplay(run: RunState): { shown: RunState; at: number | null; bar: ReactNode; events: FlowEvent[] } {
  const { replayer, events, error, retry } = useEvents(run)
  // Bars still open end at `now`, which moves without the journal being read again.
  const line = useMemo(() => buildTimeline(events, 0), [events])
  const going = !!line?.going
  const now = useNow(going)
  const end = line ? (line.going ? Math.max(line.end, now) : line.end) : 0
  const [width, setWidth] = useState(600)
  const axis = useMemo(() => (line ? buildAxis({ times: line.times, working: line.working, end }, width) : undefined), [line, end, width])
  const controls = useCursor(run.id, line, axis)
  const index = controls.cursor && line ? Math.min(controls.cursor.index, events.length - 1) : null
  const past = useMemo(() => (index === null ? null : { ...replayer.stateAt(index), id: run.id }), [replayer, index, run.id, events])
  const shown = past ?? run

  let bar: ReactNode
  if (!line || !axis) {
    bar = (
      <section className="rp" aria-label="Replay of this run">
        <div className="rp-empty">
          <span role="status">{error ? `Could not load the history. ${error}` : events.length ? "The history of this run is incomplete." : "Loading the history."}</span>
          {error ? <button type="button" className="of-btn small" onClick={retry}>Try again</button> : null}
        </div>
      </section>
    )
  } else {
    const i = index ?? events.length - 1
    const titleOf = (id: string) => shown.def.nodes.find((n) => n.id === id)?.title || id
    const choiceOf: ChoiceOf = (id, choice) => {
      const node = shown.def.nodes.find((n) => n.id === id)
      if (node?.type !== "human") return
      const chosen = choice ?? (shown.nodes[id]?.output as { choice?: string } | undefined)?.choice
      return chosen === undefined ? undefined : node.options?.find((o) => o.id === chosen)?.label ?? chosen
    }
    const what = sentence(events[i]!, titleOf, choiceOf, (id, index) => partName(index, run.nodes[id]))
    const when = position(line.times[0]!, controls.cursor?.time ?? end, end)
    bar = <ReplayBar line={line} axis={axis} end={end} shown={shown} nodes={run.nodes} what={what} when={when} count={events.length} controls={controls} width={width} onWidth={setWidth} />
  }
  return { shown, at: past ? controls.cursor!.time : null, bar, events }
}
