// One question to the records, asked the same way by the command line and the web.
import type { Json, LoadedKind } from "../types.ts"
import { inputsRead, searchRecords, select, sortProblem, whereProblem } from "./query.ts"
import { listRecords, pickKind, RecordError, type Listed } from "./store.ts"

export type Ask = { kind?: string; where?: string; sort?: string; q?: string; limit?: number; /** What `inputs.<name>` in `where` reads; left out, `where` may not read inputs. */ inputs?: Record<string, Json> }

/** `total` counts what matches, before `limit`. */
export function queryRecords(root: string, kinds: LoadedKind[], ask: Ask): Listed & { total: number } {
  const defs = ask.kind === undefined ? kinds.flatMap((k) => (k.def ? [k.def] : [])) : [pickKind(kinds, ask.kind)]
  const given = ask.inputs
  const wrongWhere = ask.where === undefined ? undefined : whereProblem(ask.where, defs, given && [...Object.keys(given), ...inputsRead(ask.where)])
  if (wrongWhere) throw new RecordError("bad_where", `where: ${wrongWhere}`)
  const wrongSort = ask.sort === undefined ? undefined : sortProblem(ask.sort, defs)
  if (wrongSort) throw new RecordError("bad_sort", wrongSort)
  const { records, problems } = listRecords(root, ask.kind, kinds)
  // `when` only limits what is offered: with an input it reads still not chosen, everything is.
  const where = given && ask.where !== undefined && !inputsRead(ask.where).every((name) => given[name] !== undefined && given[name] !== "") ? undefined : ask.where
  const found = select(ask.q ? searchRecords(records, ask.q) : records, { where, sort: ask.sort, scope: { inputs: given ?? {} } as never }, defs)
  return { records: ask.limit === undefined ? found : found.slice(0, ask.limit), problems, total: found.length }
}
