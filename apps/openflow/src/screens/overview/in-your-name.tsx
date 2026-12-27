// Open records that name the reader, of every kind, the nearest day first.
import { useEffect, useState } from "react"
import { Link } from "expo-router"
import type { KindDef } from "../../../../../src/flow/types.ts"
import type { KindsPayload, RecordsPayload } from "../../../../../src/flow/web/contract.ts"
import { query } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useMe } from "../../api/use-local.ts"
import { useResource } from "../../api/use-resource.ts"
import { Section } from "../../blocks/section"
import { valueText } from "../../data/format.ts"
import { mineWhere, namesOf } from "../../model/reader/me.ts"
import { recordsKey } from "../../model/stream.ts"
import { deadlineOf, fieldSpec, fieldTitle, fieldValue, kindTitle, recordHref, statusTitle, type RecordRow } from "../../records/model/records.ts"
import { nextDate, repeatsOn } from "../../records/model/repeats.ts"
import { localDay } from "../../views/model/calendar.ts"
import { Late } from "../../records/late"
import "../../styles/records/records.css"

const SHOWN = 6
type Mine = { kind: KindDef; record: RecordRow; day?: string; field?: string }

export function InYourName() {
  const flow = useFlow()
  const me = useMe()
  const named = namesOf(me).length > 0
  const kinds = useResource<KindsPayload>(flow.client, named ? "/kinds" : null, `${recordsKey(flow.live)}.${flow.live.flows}`).data?.kinds
  const [found, setFound] = useState<Mine[]>([])
  const [all, setAll] = useState(false)
  useEffect(() => {
    if (!named || !kinds) return setFound([])
    let stale = false
    const asked = kinds.flatMap(({ def }) => {
      const mine = def && mineWhere(def, me)
      if (!mine) return []
      const open = def.statuses.filter((s) => s.done).map((s) => `record.status != ${JSON.stringify(s.id)}`)
      return [flow.client.get<RecordsPayload>(`/records${query({ kind: def.name, where: [mine, ...open].join(" && ") })}`).then(
        (page) => page.records.map((record): Mine => ({ kind: def, record, ...deadlineOf(def, record, localDay(new Date())) })), () => [])]
    })
    void Promise.all(asked).then((lists) => {
      if (!stale) setFound(lists.flat().sort((a, b) => (a.day ?? "~").localeCompare(b.day ?? "~") || a.record.title.localeCompare(b.record.title)))
    })
    return () => { stale = true }
  }, [named, me, kinds, flow.client])
  if (!found.length) return null
  return (
    <Section title="In your name" count={found.length}>
      <ul className="of-list">
        {(all ? found : found.slice(0, SHOWN)).map(({ kind, record, field }) => (
          <li key={record.id}>
            <Link href={recordHref(record.id)} className="of-rec-kind">
              <span className="title">{record.title || record.id}</span>
              <span className="sub">{kindTitle(kind)}, {statusTitle(kind, record.status).toLowerCase()}</span>
              {field ? <span className="count">{fieldTitle(kind, field)} {valueText((repeatsOn(kind, field) && nextDate(kind, record, localDay(new Date()))) || fieldValue(record, field), fieldSpec(kind, field) as never)} {repeatsOn(kind, field) ? null : <Late kind={kind} record={record} name={field} />}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
      {found.length > SHOWN && !all ? <button type="button" className="of-more" onClick={() => setAll(true)}>Show all {found.length}</button> : null}
    </Section>
  )
}
