// Above a records screen of a domain or a flow: its filters, and New.
import { useState } from "react"
import { FilterButton, FilterPanel, useFilterPanel } from "../../blocks/filters"
import { useFlow } from "../../api/live.tsx"
import { Button } from "../../ui/button"
import { TextLink } from "../../ui/text"
import { kindWord, type RecordsData } from "../model/records.ts"
import { NewRecord } from "../new-record"
import { useRecordFilters } from "./use-record-filters.ts"
import "../../styles/records/records.css"

export function RecordsTools({ data }: { data: RecordsData }) {
  const { blocked } = useFlow()
  const { kind } = data
  const filters = useRecordFilters(kind, data.records, data.refs)
  const panel = useFilterPanel()
  const [adding, setAdding] = useState(false)
  return (
    <>
      <div className="of-rec-tools">
        {filters.mine ? <Button pressed={filters.mine.on} onPress={filters.mine.toggle}>Mine</Button> : null}
        {data.view === "calendar" ? <TextLink href="/settings?section=calendar" label="Subscribe in a calendar program">Subscribe</TextLink> : null}
        <FilterButton open={panel.open} count={filters.words.length} controls={panel.id} onPress={panel.toggle} />
        <Button disabled={Boolean(blocked)} title={blocked || undefined} onPress={() => setAdding(true)}>New {kindWord(kind.name)}</Button>
      </div>
      <FilterPanel id={panel.id} open={panel.open} fields={filters.fields} value={filters.value} words={filters.words} onChange={filters.change} />
      <NewRecord kind={kind} start={filters.start} open={adding} onClose={() => setAdding(false)} />
    </>
  )
}
