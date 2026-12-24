// A result held against an earlier one: what got better, what got worse, and what cannot be compared.
import type { EvalResult } from "../../../../../src/flow/web/contract.ts"
import { compareResults } from "../../../../../src/flow/evals/compare.ts"
import { Section } from "../../blocks/section"
import { DataTable } from "../../data/table"
import { changeOf, promptName, reasonText } from "./evals.ts"

const WORDS = { better: "Better", worse: "Worse", same: "The same", none: "Not comparable" }

export function Against({ before, after }: { before: EvalResult; after: EvalResult }) {
  const { notes, rows } = compareResults(before, after)
  const prompts = new Set(rows.map((row) => row.prompt)).size > 1
  const order = ["worse", "better", "none", "same"]
  const sorted = rows.map((row) => ({ row, change: changeOf(row) })).sort((a, b) => order.indexOf(a.change) - order.indexOf(b.change))
  return (
    <Section title="Against the earlier result">
      {notes.length ? <ul className="of-eval-notes">{notes.map((note) => <li key={note}>{reasonText(note)}</li>)}</ul> : null}
      <DataTable
        label="Each case, before and after"
        columns={[{ title: "Case" }, { title: "Model" }, ...(prompts ? [{ title: "Prompt" }] : []), { title: "Before" }, { title: "After" }, { title: "Change" }]}
        rows={sorted.map(({ row, change }) => ({
          key: JSON.stringify([row.case, row.model, row.prompt]),
          cells: [row.case, row.model, ...(prompts ? [promptName(row.prompt)] : []), row.before ?? "None", row.after ?? "None", row.why ? reasonText(row.why) : change === "same" ? WORDS.same : <b key="c">{WORDS[change]}</b>],
          sort: [row.case, row.model, ...(prompts ? [row.prompt] : []), row.before ?? null, row.after ?? null, order.indexOf(change)],
        }))}
      />
    </Section>
  )
}
