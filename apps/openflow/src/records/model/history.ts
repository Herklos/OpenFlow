// The history of a record as sentences. Pure.
import type { Json, KindDef } from "../../../../../src/flow/types.ts"
import type { RecordHistoryItem } from "../../../../../src/flow/web/contract.ts"
import { valueText } from "../../data/format.ts"
import { fieldSpec, fieldTitle, isLink, linkIds, refTitle, statusTitle, type Refs } from "./records.ts"

export const HISTORY_FIRST = 20

/** The server ends a list it cut with this. */
const MORE = "…"

const blank = (value: Json) => value === null || value === "" || (Array.isArray(value) && !value.length)

function said(kind: KindDef, name: string, value: Json, refs: Refs): string {
  if (name === "status") return statusTitle(kind, String(value))
  if (name === "title") return String(value)
  const spec = fieldSpec(kind, name)
  if (!isLink(spec)) return valueText(value, spec)
  const ids = linkIds(value)
  const titles = ids.filter((id) => id !== MORE).map((id) => refTitle(refs, id)).join(", ")
  return ids.includes(MORE) ? `${titles} and more` : titles
}

export function changeText(kind: KindDef, name: string, [was, is]: [Json, Json], refs: Refs): string {
  if (name === "body") return "Text changed"
  const title = name === "title" ? "Title" : fieldTitle(kind, name)
  if (blank(was)) return `${title} set to ${said(kind, name, is, refs)}`
  if (blank(is)) return `${title} removed, was ${said(kind, name, was, refs)}`
  return `${title} from ${said(kind, name, was, refs)} to ${said(kind, name, is, refs)}`
}

/** What an entry says besides who and when. A note says it in its own text. */
export function entrySentences(kind: KindDef, entry: RecordHistoryItem, refs: Refs): string[] {
  if (entry.type === "note") return []
  if (entry.type === "created") return ["Created"]
  const changes = Object.entries(entry.changes ?? {})
  // A change from before there was a history, or made to the file by hand.
  return changes.length ? changes.map(([name, pair]) => changeText(kind, name, pair, refs)) : ["Last changed"]
}
