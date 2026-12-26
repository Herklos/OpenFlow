// One answer for several items of a step: which others it goes to is read before it is given.
import { useState } from "react"
import type { NeedItem } from "../../../../src/flow/web/contract.ts"
import { needAbout } from "../model/node-text.ts"

const SHOWN = 8

export function AlikeChoice({ others, need, checked, onChange }: { others: NeedItem[]; need: NeedItem; checked: boolean; onChange: (checked: boolean) => void }) {
  const [all, setAll] = useState(false)
  if (!others.length) return null
  const same = others.every((n) => n.request.prompt === need.request.prompt)
  const one = others.length === 1
  const label = same ? (one ? "Also answer the other item, which asks the same" : `Also answer the ${others.length} other items, which ask the same`)
    : one ? "Give the other item this answer too" : `Give the ${others.length} other items this answer too`
  const shown = all ? others : others.slice(0, SHOWN)
  return (
    <div className="of-alike">
      <label><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>
      {checked && !same ? (
        <ul>
          {shown.map((n) => <li key={n.index}>{needAbout(n) || `Item ${(n.index ?? 0) + 1}`}</li>)}
          {shown.length < others.length ? <li><button type="button" className="of-more" onClick={() => setAll(true)}>Show all {others.length}</button></li> : null}
        </ul>
      ) : null}
    </div>
  )
}
