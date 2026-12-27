// Above the records of a kind: pairs that look like the same person or thing, each a press away from being merged.
import { useState } from "react"
import type { KindDef } from "../../../../../src/flow/types.ts"
import type { DuplicatesPayload } from "../../../../../src/flow/web/contract.ts"
import { query } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"
import { plural } from "../../model/format.ts"
import { recordsKey } from "../../model/stream.ts"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { TextLink } from "../../ui/text"
import { recordHref } from "../model/records.ts"
import { MergeDialog } from "./merge-dialog"
import { mayDouble, sameText } from "./model.ts"
import "../../styles/records/merge.css"

const FIRST = 20

export function Duplicates({ kind }: { kind: KindDef }) {
  const flow = useFlow()
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [picked, setPicked] = useState<DuplicatesPayload["pairs"][number]>()
  const pairs = useResource<DuplicatesPayload>(flow.client, mayDouble(kind) ? `/records/duplicates${query({ kind: kind.name })}` : null, recordsKey(flow.live)).data?.pairs ?? []
  const name = ({ id, title }: { id: string; title: string }) => <><TextLink href={recordHref(id)}>{title || id}</TextLink> <span className="id">{id}</span></>
  return (
    <>
      {pairs.length ? <Button kind="quiet" small onPress={() => setOpen(true)}>{plural(pairs.length, "possible duplicate")}</Button> : null}
      <Dialog open={open && !picked} onClose={() => setOpen(false)} title="Possible duplicates" testID="duplicates" wide>
        <div className="of-stack" style={{ gap: 16 }}>
          <p className="of-note">Two that look alike can still be two. Compare them before you merge.</p>
          <ul className="of-list of-doubles">
            {(all ? pairs : pairs.slice(0, FIRST)).map((pair) => (
              <li key={`${pair.keep.id} ${pair.gone.id}`}>
                <div><p>{name(pair.keep)} and {name(pair.gone)}</p><p className="of-note">{sameText(pair.same)}</p></div>
                <Button small label={`Compare ${pair.keep.id} and ${pair.gone.id}`} onPress={() => setPicked(pair)}>Compare</Button>
              </li>
            ))}
          </ul>
          {pairs.length > FIRST && !all ? <Button small onPress={() => setAll(true)}>Show all {pairs.length}</Button> : null}
        </div>
      </Dialog>
      <MergeDialog id={picked?.keep.id} other={picked?.gone.id} kind={kind} onClose={() => setPicked(undefined)} onDone={() => { setPicked(undefined); if (pairs.length < 2) setOpen(false) }} />
    </>
  )
}
