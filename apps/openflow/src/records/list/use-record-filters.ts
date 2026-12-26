import { useRef } from "react"
import { useLocalSearchParams, useRouter } from "expo-router"
import type { KindDef } from "../../../../../src/flow/types.ts"
import { useMe } from "../../api/use-local.ts"
import { namesOf, whoFields } from "../../model/reader/me.ts"
import { filterables, filterText, MINE, readFilters, startValues, whereOf, writeFilters, type Filterable, type Filters } from "../model/filters.ts"
import type { RecordRow, Refs } from "../model/records.ts"

/** The address holds the filters, so a link and the back button keep them. */
export function useAskedFilters() {
  const { filter, only, picked } = useLocalSearchParams<{ filter?: string; only?: string; picked?: string }>()
  return { filter, only, picked, me: useMe() }
}

/** What to ask the server, before it said which kind it is for. */
export const askedWhere = (kind: KindDef | undefined, asked: { filter?: string; only?: string; me?: string }) => (kind ? whereOf(kind, readFilters(kind, asked.filter), asked.only, asked.me) : undefined)

export function useRecordFilters(kind: KindDef, records: RecordRow[], refs: Refs) {
  const router = useRouter()
  const asked = useAskedFilters()
  const value = readFilters(kind, asked.filter)
  const change = (next: Filters) => router.setParams({ filter: writeFilters(next) })
  // A filter leaves fewer values to choose from: the ones seen before stay on offer.
  const seen = useRef(new Map<string, Filterable>())
  for (const field of filterables(kind, records, refs)) {
    const before = seen.current.get(field.name)
    const more = before?.choices.filter((c) => !field.choices.some((now) => now.value === c.value)) ?? []
    seen.current.set(field.name, more.length ? { ...field, choices: [...more, ...field.choices] } : field)
  }
  const order = ["status", ...Object.keys(kind.fields)]
  const fields = [...seen.current.values()].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
  const words = [
    ...Object.entries(value).filter(([name]) => name !== MINE).map(([name, picked]) => ({ name, text: filterText(fields, name, picked) })),
    ...(asked.only ? [{ name: ":only", text: asked.picked || `Only where ${asked.only}`, onRemove: () => router.setParams({ only: undefined, picked: undefined }) }] : []),
  ]
  // Offered only to who said their name, and only where a field says who a record is for.
  const mine = namesOf(asked.me).length && whoFields(kind).length ? {
    on: value[MINE] !== undefined,
    toggle: () => { const { [MINE]: on, ...rest } = value; change(on === undefined ? { ...value, [MINE]: "1" } : rest) },
  } : undefined
  return { value, change, fields, words, mine, start: startValues(kind, value, asked.me), clear: () => router.setParams({ filter: undefined, only: undefined, picked: undefined }) }
}
