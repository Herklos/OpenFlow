// One evaluation: a table by model and prompt, then the cases where they differ, answers side by side.
import { useState } from "react"
import type { OutputSchema } from "../../../../../src/flow/types.ts"
import type { EvalPayload, EvalResult, EvalSummary } from "../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowDefs } from "../../api/use-graphs.ts"
import { useResource } from "../../api/use-resource.ts"
import { Compare, type Side } from "../../blocks/compare"
import { Section } from "../../blocks/section"
import { dateText } from "../../data/format.ts"
import { DataTable } from "../../data/table"
import { Value } from "../../data/value"
import { plural } from "../../model/format.ts"
import { evalsKey } from "../../model/stream.ts"
import { Loading, LoadError, Problems } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Field } from "../../ui/field"
import { Select } from "../../ui/select"
import { flowHref } from "../../views/model/screens.ts"
import { TextLink } from "../../ui/text"
import { Against } from "./eval-against"
import { EvalAtWork, StartEval } from "./eval-start"
import { attemptsOf, caseInputs, cellId, cellName, cellTime, costText, passedText, promptName, reasonText } from "./evals.ts"
import { CopyLine } from "../kit/copy-line"
import { Disclosure } from "../kit/disclosure"

function Case({ payload, result, spread, cells, schema }: { payload: EvalPayload; result: EvalResult; spread: EvalSummary["cases"][number]; cells: EvalSummary["cells"]; schema?: OutputSchema }) {
  const inputs = caseInputs(payload, spread.case)
  const sides = spread.cells.map((cell): Side => {
    const [attempt] = attemptsOf(result, spread.case, cell)
    const failed = attempt?.checks.filter((c) => !c.ok) ?? []
    return {
      id: cellId(cell), name: cellName(cell, cells), value: attempt?.output,
      about: <>{passedText(cell.passed, cell.ran, cell.errors)}{failed.map((c) => <span key={c.check} className="of-eval-check">Not met: {c.check}{c.why ? `. ${c.why}` : ""}</span>)}</>,
      error: attempt?.output === undefined ? attempt?.error ?? cell.why ?? "It did not run." : undefined,
    }
  })
  return (
    <Disclosure summary={<><span className="title">{spread.case}</span><span className="sub">{spread.cells.map((cell) => `${cellName(cell, cells)}: ${passedText(cell.passed, cell.ran, cell.errors)}`).join(". ")}</span></>}>
      {inputs && Object.keys(inputs).length ? <section><h3>Given</h3><Value value={inputs} label={`Inputs of ${spread.case}`} /></section> : null}
      <Compare label={`Answers to ${spread.case}`} sides={sides} schema={schema} />
      {result.repeat > 1 ? <p className="of-note">Each was asked {result.repeat} times. An answer that failed is shown when there is one.</p> : null}
    </Disclosure>
  )
}

function Result({ payload, result, summary, schema }: { payload: EvalPayload; result: EvalResult; summary: EvalSummary; schema?: OutputSchema }) {
  const { cells, cases } = summary
  const prompts = new Set(cells.map((cell) => cell.prompt)).size > 1
  return (
    <>
      {result.stopped ? <p className="of-eval-stop" role="alert">It stopped before the end: {result.stopped}</p> : null}
      <DataTable
        label="Results by model and prompt"
        columns={[{ title: "Model" }, ...(prompts ? [{ title: "Prompt" }] : []), { title: "Answers that passed" }, { title: "Checks met" }, { title: "Cost" }, { title: "Time a case" }]}
        rows={cells.map((cell) => {
          const ran = cell.passed + cell.failed
          return {
            key: cellId(cell),
            cells: [cell.model, ...(prompts ? [promptName(cell.prompt)] : []), passedText(cell.passed, ran, cell.errors), `${cell.checks_passed} of ${cell.checks}`, costText(cell.cost_usd, cell.unpriced_calls), cellTime(cell)],
            sort: [cell.model, ...(prompts ? [cell.prompt] : []), ran ? cell.passed / ran : null, cell.checks ? cell.checks_passed / cell.checks : null, cell.unpriced_calls ? null : cell.cost_usd, cell.passed + cell.failed + cell.errors ? cell.ms / (cell.passed + cell.failed + cell.errors) : null],
          }
        })}
      />
      {result.notes.length ? <p className="of-note">{result.notes.map((note) => `${reasonText(note)}.`).join(" ")}</p> : null}
      <Section title="Cases to look at" count={cases.length}>
        {cases.length ? <ul className="of-list">{cases.map((spread) => <li key={spread.case}><Case payload={payload} result={result} spread={spread} cells={cells} schema={schema} /></li>)}</ul>
          : <p className="of-note">Every case passed everywhere.</p>}
      </Section>
    </>
  )
}

export function EvalDetail({ name, onBack }: { name: string; onBack: () => void }) {
  const flow = useFlow()
  const found = useResource<EvalPayload>(flow.client, `/evals/${encodeURIComponent(name)}`, evalsKey(flow.live))
  const payload = found.data
  const [at, setAt] = useState("0")
  const [against, setAgainst] = useState("")
  const def = useFlowDefs(payload?.flow ? [payload.flow] : [])[payload?.flow ?? ""]
  const node = def?.nodes.find((n) => n.id === payload?.node)
  const dates = (payload?.results ?? []).map(({ result }, i) => ({ value: String(i), label: dateText(result.at, "datetime") ?? result.at }))
  // The newest is first, so what comes after it in the list is older.
  const earlier = dates.slice(Number(at) + 1)
  const old = against ? payload?.results[Number(against)] : undefined
  const shown = payload?.results[Number(at)] ?? payload?.results[0]
  return (
    <div className="of-eval">
      <div className="of-actions"><Button small onPress={onBack}>All evaluations</Button>{payload ? <StartEval payload={payload} /> : null}</div>
      <div className="of-eval-head">
        <h2>{name}</h2>
        {payload?.flow ? <p className="of-note"><TextLink href={flowHref(payload.flow)}>{def?.title ?? payload.flow}</TextLink>{payload.node ? `, step ${payload.node}` : ""}{payload.cases ? `. ${plural(payload.cases.length, "case")}` : ""}</p> : null}
      </div>
      {found.error ? <LoadError error={found.error} /> : null}
      {!payload && !found.error ? <Loading /> : null}
      {payload ? <Problems problems={payload.problems} /> : null}
      {payload?.progress ? <EvalAtWork progress={payload.progress} told={Boolean(payload.results[0]?.result.stopped)} /> : null}
      {payload && payload.results.length > 1 ? (
        <div className="of-eval-when">
          <Field label="Result"><Select value={at} onChange={(next) => { setAt(next); setAgainst("") }} options={dates} /></Field>
          {earlier.length ? <Field label="Compare with"><Select value={against} onChange={setAgainst} options={[{ value: "", label: "Nothing" }, ...earlier]} /></Field> : null}
        </div>
      ) : null}
      {shown && old ? <Against before={old.result} after={shown.result} /> : null}
      {payload && shown ? <Result key={at} payload={payload} result={shown.result} summary={shown.summary} schema={node?.type === "agent" ? node.output : undefined} /> : null}
      {payload && !shown && !payload.progress?.running ? <><p>It has not run yet. Run it here, or in the terminal. Either way you see what it will cost first.</p><CopyLine text={`openflow eval ${name}`} label="the command" /></> : null}
    </div>
  )
}
