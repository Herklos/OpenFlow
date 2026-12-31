import type { FlowNode, NodeState, Problem } from "../../../../src/flow/types.ts"
import { clip, plural } from "../model/format.ts"
import type { Box } from "../model/layout.ts"
import { modelUnknown } from "../../../../src/flow/run/proposals/words.ts"
import { choiceLabel, nodeDetail, nodeTitle, stopDetail, TYPE_NAMES } from "../model/node-text.ts"
import { statusLook } from "../model/status.ts"
import { Status } from "../ui/status"
import { TypeIcon } from "./type-icon"

export function Stop({ node, state, mark, lit, box, selected, target, problems, editable, onSelect, onFocus, onGrab, onWire, onAdd }: {
  node: FlowNode
  state?: NodeState
  /** A count of runs at this stop, shown in place of its detail. */
  mark?: { status: "waiting" | "running" | "failed"; text: string }
  /** The graph is drawn with the state of a run. */
  lit: boolean
  box: Box
  selected: boolean
  target: boolean
  problems?: Problem[]
  editable: boolean
  onSelect: () => void
  onFocus: () => void
  onGrab?: (e: React.PointerEvent) => void
  onWire?: (e: React.PointerEvent) => void
  onAdd?: (anchor: HTMLElement) => void
}) {
  const status = lit ? state?.status ?? "pending" : mark?.status
  const items = state?.items
  const extra = [
    state && state.visit > 1 ? `visit ${state.visit}` : "",
    items ? `${items.done} of ${plural(items.total, "item")}${items.failed ? `, ${items.failed} failed` : ""}` : "",
  ].filter(Boolean).join(", ")
  const title = nodeTitle(node)
  // A person's step says what they chose: "Succeeded" next to a rejection misleads.
  const chosen = status === "succeeded" ? choiceLabel(node, state?.output) : mark?.text
  // A script says what it runs; the other kinds have something shorter to say.
  const command = node.type === "script" ? clip((node.run ?? node.file ?? "").trim().split("\n")[0] ?? "", 40) : ""
  const detail = [command || stopDetail(node, state?.model, modelUnknown(state)), node.for_each ? "each item" : ""].filter(Boolean).join(", ")
  // What is written on the stop comes first and in the same order, so that a person who speaks to the page can say it.
  const written = !status ? [detail] : status === "pending" ? [detail, statusLook(status).label] : [chosen ?? statusLook(status).label, extra]
  const label = [title, ...written, TYPE_NAMES[node.type], nodeDetail(node, state?.model, modelUnknown(state)), problems?.length ? plural(problems.length, "problem") : ""].filter(Boolean).join(", ")
  const worst = problems?.some((p) => p.severity === "error") ? "error" : problems?.length ? "warning" : ""
  return (
    <div className="of-stop-place" style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
      <button
        type="button"
        className={`of-stop${status ? ` run st-${status}` : ""}${selected ? " selected" : ""}${target ? " target" : ""}${worst ? ` has-${worst}` : ""}`}
        aria-label={label}
        aria-pressed={selected}
        title={title}
        data-testid={`node-${node.id}`}
        data-node={node.id}
        data-grab={onGrab ? "" : undefined}
        onPointerDown={onGrab}
        onClick={onSelect}
        onFocus={onFocus}
      >
        <TypeIcon type={node.type} />
        <span className="of-stop-text">
          <span className="of-stop-title">{title}</span>{" "}
          <span className="of-stop-sub">
            {status && status !== "pending" ? <><Status status={status} size={12} label={chosen} />{extra ? <span>{extra}</span> : null}</> : <span>{detail}</span>}
            {status === "pending" ? <span className="of-hidden">Not started</span> : null}
          </span>
        </span>
      </button>
      {problems?.length ? <span className={`of-problem-badge ${worst}`} title={problems.map((p) => p.message).join("\n")} aria-hidden="true">{problems.length}</span> : null}
      {editable ? (
        <>
          <span className="of-wire-edge" data-grab="" aria-hidden="true" onPointerDown={onWire} />
          <button type="button" className="of-add" data-grab="" data-controls="" aria-label={`Add a step after ${title}`} title="Add a step, or drag to another stop to connect" onPointerDown={onWire} onClick={onAdd ? (e) => onAdd(e.currentTarget) : undefined}>
            <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 2v8M2 6h8" /></svg>
          </button>
        </>
      ) : null}
    </div>
  )
}
