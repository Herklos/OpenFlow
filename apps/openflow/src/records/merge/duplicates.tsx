// Above the records of a kind: pairs that look like the same person or thing, each a press away from being merged.
import { useEffect, useRef, useState } from "react"
import type { KindDef } from "../../../../../src/flow/types.ts"
import type { DuplicatesPayload } from "../../../../../src/flow/web/contract.ts"
import { query } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useGesture } from "../../api/use-gesture.ts"
import { useResource } from "../../api/use-resource.ts"
import { plural } from "../../model/format.ts"
import { recordsKey } from "../../model/stream.ts"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { Row } from "../../ui/row"
import { TextLink } from "../../ui/text"
import { recordHref } from "../model/records.ts"
import { MergeDialog } from "./merge-dialog"
import { mayDouble, sameText } from "./model.ts"
import "../../styles/records/merge.css"

const FIRST = 20
type Pair = DuplicatesPayload["pairs"][number]

export function Duplicates({ kind }: { kind: KindDef }) {
  const flow = useFlow()
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [picked, setPicked] = useState<Pair>()
  const { send, busy, error } = useGesture()
  const list = useRef<HTMLUListElement>(null)
  const found = useResource<DuplicatesPayload>(flow.client, mayDouble(kind) ? `/records/duplicates${query({ kind: kind.name })}` : null, recordsKey(flow.live)).data
  const pairs = found?.pairs ?? []
  const ignored = found?.ignored ?? []
  // A pair that was set apart leaves the list: focus goes to the one that takes its place.
  const left = useRef(-1)
  useEffect(() => {
    if (left.current < 0) return
    const rows = list.current?.querySelectorAll<HTMLElement>("li") ?? []
    const next = rows[Math.min(left.current, rows.length - 1)]?.querySelector<HTMLElement>("button")
    ;(next ?? list.current?.closest('[role="dialog"]')?.querySelector<HTMLElement>("button"))?.focus()
    left.current = -1
  }, [pairs.length])
  const apart = async (pair: Pair) => {
    const at = pairs.indexOf(pair)
    if (!await send({ type: "distinct", a: pair.keep.id, b: pair.gone.id }, `${pair.keep.id} and ${pair.gone.id} stay two.`)) return
    setPicked(undefined)
    left.current = at
  }
  const name = ({ id, title }: { id: string; title: string }) => <><TextLink href={recordHref(id)}>{title || id}</TextLink> <span className="id">{id}</span></>
  return (
    <>
      {pairs.length ? <Button kind="quiet" small onPress={() => setOpen(true)}>{plural(pairs.length, "possible duplicate")}</Button> : null}
      <Dialog open={open && !picked} onClose={() => setOpen(false)} title="Possible duplicates" testID="duplicates" wide>
        <div className="of-stack" style={{ gap: 16 }}>
          {error ? <p className="of-rec-error" role="alert">{error}</p> : null}
          <p className="of-note">{pairs.length ? "Two that look alike can still be two. Compare them before you merge." : "None are left to look at."}</p>
          <ul ref={list} className="of-list of-doubles">
            {(all ? pairs : pairs.slice(0, FIRST)).map((pair) => (
              <li key={`${pair.keep.id} ${pair.gone.id}`}>
                <div><p>{name(pair.keep)} and {name(pair.gone)}</p><p className="of-note">{sameText(pair.same)}</p></div>
                <Row gap={8}>
                  <Button small label={`Compare ${pair.keep.id} and ${pair.gone.id}`} onPress={() => setPicked(pair)}>Compare</Button>
                  <Button small kind="quiet" busy={busy === "distinct"} disabled={Boolean(flow.blocked)} title={flow.blocked || undefined} label={`Not the same: ${pair.keep.id} and ${pair.gone.id}`} onPress={() => { void apart(pair) }}>Not the same</Button>
                </Row>
              </li>
            ))}
          </ul>
          {pairs.length > FIRST && !all ? <Button small onPress={() => setAll(true)}>Show all {pairs.length}</Button> : null}
          {ignored.length ? (
            <details className="of-apart">
              <summary>{plural(ignored.length, "pair")} you said {ignored.length === 1 ? "is" : "are"} not the same</summary>
              <p className="of-note">They are asked about again when one of the two changes.</p>
              <ul className="of-list of-doubles">
                {ignored.map((pair) => <li key={`${pair.keep.id} ${pair.gone.id}`}><p>{name(pair.keep)} and {name(pair.gone)}</p><Button small label={`Compare ${pair.keep.id} and ${pair.gone.id}`} onPress={() => setPicked(pair)}>Compare</Button></li>)}
              </ul>
            </details>
          ) : null}
        </div>
      </Dialog>
      <MergeDialog id={picked?.keep.id} other={picked?.gone.id} kind={kind} onDistinct={picked && pairs.includes(picked) ? () => { void apart(picked) } : undefined} onClose={() => setPicked(undefined)} onDone={() => { setPicked(undefined); if (pairs.length < 2) setOpen(false) }} />
    </>
  )
}
