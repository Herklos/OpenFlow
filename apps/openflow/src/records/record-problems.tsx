import { Link } from "expo-router"
import type { RecordProblemItem } from "../../../../src/flow/web/contract.ts"
import type { KindDef } from "../../../../src/flow/types.ts"
import { problemLines } from "./model/problems.ts"

/** What is wrong with these records, one line for all that share it. `one`: the page is about that record, so no ids. */
export function RecordProblems({ kind, problems, one }: { kind: KindDef; problems: RecordProblemItem[]; one?: boolean }) {
  const lines = problemLines(kind, problems)
  if (!lines.length) return null
  return (
    <ul className="of-rec-problems" aria-label="Problems">
      {lines.map((line) => (
        <li key={`${line.severity} ${line.text}`} className={line.severity}>
          {line.text}
          {one ? null : line.ids.map((id) => <span key={id}> {/^[A-Z][A-Z0-9]*-\d+$/.test(id) ? <Link href={`/record?id=${encodeURIComponent(id)}`} className="of-link">{id}</Link> : <code>{id}</code>}</span>)}
          {line.more ? ` and ${line.more} more` : null}
        </li>
      ))}
    </ul>
  )
}
