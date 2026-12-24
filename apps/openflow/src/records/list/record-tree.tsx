import { useState } from "react"
import { Link } from "expo-router"
import { buildTree, recordHref, statusTitle, type TreeNode } from "../model/records.ts"
import type { RecordsData } from "./records-view"

export function RecordTree({ data }: { data: RecordsData }) {
  const { kind } = data
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = (key: string) => setClosed((now) => {
    const next = new Set(now)
    if (!next.delete(key)) next.add(key)
    return next
  })
  const draw = (node: TreeNode) => {
    const open = !closed.has(node.key)
    return (
      <li key={node.key}>
        <div className="row">
          {node.children.length ? (
            <button type="button" className="twist" aria-expanded={open} aria-label={`Items under ${node.label}`} onClick={() => toggle(node.key)}>
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={open ? "M2.5 4.5 6 8l3.5-3.5" : "M4.5 2.5 8 6 4.500 9.500"} /></svg>
            </button>
          ) : <span className="twist" />}
          <span className="what">
            {node.record ? <Link href={recordHref(node.record.id)} className="name">{node.label}</Link> : <span className="name group">{node.label}</span>}
            <span className="about">
              {node.record ? <><span>{node.record.id}</span><span>{statusTitle(kind, node.record.status)}</span></> : <span>{node.children.length}</span>}
              {node.note ? <span>{node.note}</span> : null}
            </span>
          </span>
        </div>
        {node.children.length && open ? <ul>{node.children.map(draw)}</ul> : null}
      </li>
    )
  }
  return (
    <div className="of-view-scroll">
      <div className="of-column wide">
        <ul className="of-rec-tree" aria-label={`${kind.title ?? kind.name} tree`}>
          {buildTree(kind, data.group_by, data.records, data.refs).map(draw)}
        </ul>
      </div>
    </div>
  )
}
