// When the host was last at work, and what a stop meant: .flows/state/host.json.
import { listRuns } from "../run/read.ts"
import { firesBefore } from "../host/triggers/upcoming.ts"
import { stateFile } from "../host/state.ts"
import type { LoadedFlow } from "../types.ts"
import type { Restart } from "../web/contract.ts"
import { restartWords } from "./words.ts"

const BEAT_MS = 60_000
/** A host that did nothing for this long was not busy: the computer slept. */
const ASLEEP_MS = 5 * 60_000
/** Listed in `status` and on the page for a day. */
const SHOWN_MS = 24 * 3_600_000

type State = { beat?: string; /** Set by a host that was stopped as it should be. */ ended?: string; restart?: Restart }

export type Alive = {
  /** After the runs were taken up again and before the first schedule fires. */
  up(flows: LoadedFlow[]): void
  tick(flows: LoadedFlow[]): void
  end(): void
}

export function createAlive(root: string, now: () => Date, log: (line: string) => void): Alive {
  const state = stateFile<State>(root, "host.json", {})
  const { beat, ended } = state.data
  const started = now()
  let last = started.getTime()

  function report(from: string, how: Restart["how"], flows: LoadedFlow[]) {
    const to = now()
    const since = started.toISOString()
    const cut = how === "slept" ? [] : listRuns(root).flatMap((run) => Object.values(run.nodes).flatMap((node) =>
      node.attempts.filter((a) => a.status === "interrupted" && (a.ended_at ?? "") >= since)
        .map((a) => ({ run: run.id, flow: run.flow, node: node.id, ...(a.index === undefined ? {} : { index: a.index }), asks: run.nodes[node.id]!.request?.kind === "interrupted" }))))
    // A minute of grace: what is due just now is on time.
    const missed = [...firesBefore(root, flows, new Date(from), new Date(to.getTime() - BEAT_MS))].map(([flow, times]) => ({ flow, times }))
    // A host that a person stopped, with nothing lost by it, is no news.
    if (how !== "cut" && !cut.length && !missed.length) return
    const restart: Restart = { from, to: to.toISOString(), how, cut, missed }
    log(restartWords(restart))
    // Power that goes twice in a night: the second stop, with nothing lost, does not hide what the first one cost.
    const last = state.data.restart
    const costly = last && (last.cut.length || last.missed.length) && to.getTime() - Date.parse(last.to) < SHOWN_MS
    if (!costly || cut.length || missed.length) state.data.restart = restart
  }

  function write() {
    last = now().getTime()
    state.data.beat = new Date(last).toISOString()
    delete state.data.ended
    state.save()
  }

  return {
    up(flows) {
      if (beat && Date.parse(beat) <= started.getTime()) report(ended ?? beat, ended ? "stopped" : "cut", flows)
      write()
    },
    tick(flows) {
      const gone = now().getTime() - last
      if (gone >= 0 && gone < BEAT_MS) return
      if (gone > ASLEEP_MS) report(new Date(last).toISOString(), "slept", flows)
      write()
    },
    end() {
      state.data.beat = state.data.ended = now().toISOString()
      state.save()
    },
  }
}

export function lastRestart(root: string, now = Date.now()): Restart | undefined {
  const { restart } = stateFile<State>(root, "host.json", {}).data
  return restart && now - Date.parse(restart.to) < SHOWN_MS ? restart : undefined
}
