// The replay bar: a compact line that is always there, and lanes above it on demand.
import { useEffect, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"
import type { RunState } from "../../../../src/flow/types.ts"
import { Button } from "../ui"
import { LaneNames, LanePlot, Ruler, laneHeight } from "./lanes.tsx"
import type { Axis } from "./model/axis.ts"
import type { Timeline } from "./model/timeline.ts"
import { MIN_HEIGHT, maxHeight, usePrefs } from "./prefs.ts"
import { pct, scrub } from "./pointer.ts"
import { Track } from "./track.tsx"
import type { Controls } from "./use-cursor.ts"

export type BarProps = { line: Timeline; axis: Axis; end: number; shown: RunState; /** Of the run as it is now: they name the parts of a step. */ nodes: RunState["nodes"]; what: string; when: string; count: number; controls: Controls; width: number; onWidth: (width: number) => void }

function useWidth(onWidth: (width: number) => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ref.current) return
    const watch = new ResizeObserver(([entry]) => onWidth(Math.round(entry!.contentRect.width)))
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [onWidth])
  return ref
}

export function ReplayBar({ line, axis, end, shown, nodes, what, when, count, controls, width, onWidth }: BarProps) {
  const { cursor, playing } = controls
  const [prefs, setPrefs] = usePrefs()
  const track = useWidth(onWidth)
  const slider = useRef<HTMLDivElement>(null)
  const past = cursor !== null
  const x = cursor ? axis.toX(cursor.time) : 1
  const index = cursor ? cursor.index : count - 1
  const text = `${what}, ${when}`

  // Escape brings the page back from anywhere, unless something in front of it wants the key.
  const live = controls.live
  useEffect(() => {
    if (!past) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      if ((e.target as Element | null)?.closest?.("input, textarea, select, [role=dialog], [role=menu]")) return
      live()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [past, live])

  const onKey = (e: KeyboardEvent) => {
    const act: Record<string, () => void> = {
      ArrowLeft: () => controls.step(-1),
      ArrowDown: () => controls.step(-1),
      ArrowRight: () => controls.step(1),
      ArrowUp: () => controls.step(1),
      PageDown: () => controls.step(-10),
      PageUp: () => controls.step(10),
      Home: () => controls.toEvent(0),
      End: controls.live,
      " ": controls.toggle,
    }
    if (!act[e.key] || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    act[e.key]!()
  }

  const resize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.type === "pointerdown") {
      e.currentTarget.setPointerCapture(e.pointerId)
      e.currentTarget.dataset.from = String(e.clientY + prefs.height)
    } else if (e.currentTarget.hasPointerCapture(e.pointerId)) setPrefs({ height: Number(e.currentTarget.dataset.from) - e.clientY })
  }

  const content = line.lanes.reduce((sum, lane) => sum + laneHeight(lane), 0) + 22
  const press = scrub(controls.toX)

  return (
    <section className={`rp${past ? " past" : ""}${prefs.open ? " open" : ""}`} aria-label="Replay of this run">
      {prefs.open ? (
        <>
          <div
            className="rp-grip"
            role="separator"
            tabIndex={0}
            aria-orientation="horizontal"
            aria-label="Height of the lanes"
            aria-valuenow={prefs.height}
            aria-valuemin={MIN_HEIGHT}
            aria-valuemax={maxHeight()}
            onPointerDown={resize}
            onPointerMove={resize}
            onKeyDown={(e) => {
              const by = e.key === "ArrowUp" ? 24 : e.key === "ArrowDown" ? -24 : 0
              if (!by) return
              e.preventDefault()
              setPrefs({ height: prefs.height + by })
            }}
          />
          <div className="rp-lanes" style={{ height: Math.min(prefs.height, Math.max(MIN_HEIGHT, content)) }}>
            {line.lanes.length ? (
              <div className="rp-grid">
                <LaneNames line={line} shown={shown} />
                <div className="rp-plot" {...press}>
                  <LanePlot line={line} axis={axis} end={end} nodes={nodes} />
                  <span className="rp-future" style={{ left: pct(x) }} hidden={!past} />
                  <span className="rp-headline" style={{ left: pct(x) }} />
                </div>
              </div>
            ) : <p className="rp-none">No stop has started yet.</p>}
          </div>
          <div className="rp-grid"><span /><Ruler axis={axis} width={width} /></div>
        </>
      ) : null}
      <div className="rp-grid rp-compact">
        <button type="button" className="rp-play" onClick={controls.toggle} aria-label={playing ? "Pause playback" : "Play the run back"} title={playing ? "Pause playback" : "Play the run back"} disabled={count < 2}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            {playing ? <path d="M4 3h3v10H4zM9 3h3v10H9z" /> : <path d="M4 2.5 13.5 8 4 13.5z" />}
          </svg>
        </button>
        <div className="rp-middle">
          <p className="rp-moment">
            <span className={past ? "rp-chip" : `rp-chip ${line.going ? "now" : "over"}`}>{past ? "Past" : line.going ? "Now" : "Ended"}</span>
            <span className="rp-text" title={what}>{what}</span>
            <span className="rp-when">{when}</span>
          </p>
          <div
            ref={slider}
            className="rp-slider"
            role="slider"
            tabIndex={0}
            aria-label="Moment of the run"
            aria-valuemin={1}
            aria-valuemax={count}
            aria-valuenow={index + 1}
            aria-valuetext={past ? `Past: ${text}` : `Live: ${text}`}
            onKeyDown={onKey}
            {...press}
            onPointerDown={(e) => { press.onPointerDown(e); e.preventDefault(); slider.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions) }}
          >
            <div ref={track} className="rp-scale">
              <Track line={line} axis={axis} end={end} />
              <span className="rp-head" style={{ left: pct(x) }} />
            </div>
          </div>
        </div>
        <div className="rp-actions">
          <span className={past ? undefined : "rp-idle"}>
            <Button small kind={past ? "primary" : "quiet"} onPress={controls.live} title="Return to now (Escape)">Live</Button>
          </span>
          <Button small kind="quiet" pressed={prefs.open} onPress={() => setPrefs({ open: !prefs.open })}>Lanes</Button>
        </div>
      </div>
      <span className="rp-only" role="status">{past && !playing ? `Showing the past: ${text}` : ""}</span>
    </section>
  )
}
