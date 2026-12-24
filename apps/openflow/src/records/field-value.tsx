// One field of a record. A link reads as the other record's title and opens it; the rest is a value as anywhere.
import { Fragment } from "react"
import { Link } from "expo-router"
import type { Json, KindDef } from "../../../../src/flow/types.ts"
import { Value } from "../data/value"
import { fieldSpec, fieldTitle, isLink, linkIds, recordHref, refTitle, type Refs } from "./model/records.ts"

export function RecordLink({ id, refs }: { id: string; refs: Refs }) {
  if (refs[id]?.missing) return <span className="of-none">{refTitle(refs, id)}</span>
  return <Link href={recordHref(id)} className="of-link">{refTitle(refs, id)}</Link>
}

export function FieldValue({ kind, name, value, refs, compact }: { kind: KindDef; name: string; value: Json; refs: Refs; compact?: boolean }) {
  const spec = fieldSpec(kind, name)
  if (value === null || value === "") return <span className="of-none">Not set</span>
  if (isLink(spec)) {
    const ids = linkIds(value)
    return <span className="of-rec-links">{ids.map((id, i) => <Fragment key={id}>{i ? ", " : null}<RecordLink id={id} refs={refs} /></Fragment>)}</span>
  }
  return <Value value={value} look={spec} label={fieldTitle(kind, name)} compact={compact} />
}
