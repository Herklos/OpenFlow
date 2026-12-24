// One question to the records, asked the same way by the command line and the web.
import type { LoadedKind } from "../types.ts"
import { searchRecords, select, sortProblem, whereProblem } from "./query.ts"
import { listRecords, pickKind, RecordError, type Listed } from "./store.ts"

export type Ask = { kind?: string; where?: string; sort?: string; q?: string; limit?: number }

/** `total` counts what matches, before `limit`. */
export function queryRecords(root: string, kinds: LoadedKind[], ask: Ask): Listed & { total: number } {
  const defs = ask.kind === undefined ? kinds.flatMap((k) => (k.def ? [k.def] : [])) : [pickKind(kinds, ask.kind)]
  const wrongWhere = ask.where === undefined ? undefined : whereProblem(ask.where, defs)
  if (wrongWhere) throw new RecordError("bad_where", `where: ${wrongWhere}`)
  const wrongSort = ask.sort === undefined ? undefined : sortProblem(ask.sort, defs)
  if (wrongSort) throw new RecordError("bad_sort", wrongSort)
  const { records, problems } = listRecords(root, ask.kind, kinds)
  const found = select(ask.q ? searchRecords(records, ask.q) : records, { where: ask.where, sort: ask.sort }, defs)
  return { records: ask.limit === undefined ? found : found.slice(0, ask.limit), problems, total: found.length }
}
