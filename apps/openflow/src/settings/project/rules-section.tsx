// Rules that answer a question so that nobody has to, and what they answered.
import type { Rule, RulesPayload } from "../../../../../src/flow/web/contract.ts"
import type { FlowDef, Problem } from "../../../../../src/flow/types.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowDefs } from "../../api/use-graphs.ts"
import { useResource } from "../../api/use-resource.ts"
import { DataTable } from "../../data/table"
import { dateText } from "../../data/format.ts"
import { flowsKey } from "../../model/stream.ts"
import { Empty, Loading, LoadError, Problems } from "../../ui/banner"
import { TextLink } from "../../ui/text"
import { flowHref, runHref } from "../../views/model/screens.ts"
import { CopyLine } from "../kit/copy-line"
import { StateWord } from "../kit/state-word"
import { choiceLabel, countText, stepLabel } from "./rules.ts"

const DAYS = 30
const SHOWN = 100
const EXAMPLE = `- flow: invoice-intake
  node: approve
  when: nodes.read.output.amount < 50
  choose: approve
  max_per_day: 20
`

function Row({ rule, today, def, problems }: { rule: Rule; today: number; def?: FlowDef; problems: Problem[] }) {
  return (
    <div className="what">
      <b>{choiceLabel(def, rule.node, rule.choose)} is chosen in {stepLabel(def, rule.node)}</b>
      <span><TextLink href={flowHref(rule.flow)}>{def?.title ?? rule.flow}</TextLink></span>
      <span>{rule.when ? <>When <code>{rule.when}</code></> : "Every time"}</span>
      {problems.map((p) => <span key={`${p.path}${p.message}`} className="wrong"><StateWord mark="failed" word={p.severity === "error" ? "It answers nothing" : "Look at this"} /> {p.message}</span>)}
      <span>{countText(today, rule.max_per_day)}{rule.allow_writes ? ". It may lead to steps that write outside" : ""}</span>
    </div>
  )
}

export function RulesSection() {
  const flow = useFlow()
  const found = useResource<RulesPayload>(flow.client, `/rules?days=${DAYS}`, flowsKey(flow.live))
  const data = found.data
  const defs = useFlowDefs([...new Set([...(data?.rules ?? []), ...(data?.answers ?? [])].map((r) => r.flow))])
  if (!data) return found.error ? <LoadError error={found.error} /> : <Loading />
  const ofRule = (rule: Rule) => data.problems.filter((p) => p.path === String(rule.at) || p.path.startsWith(`${rule.at}.`))
  const others = data.problems.filter((p) => !data.rules.some((rule) => ofRule(rule).includes(p)))
  const answers = [...data.answers].reverse()
  if (!data.rules.length && !answers.length) {
    return (
      <>
        <Problems problems={others} />
        <Empty title="No rules yet" body="A rule answers a question for you when what you expect is met, such as a small amount. Everything else still waits for a person. To add one, save lines like these in .flows/rules.yaml." />
        <CopyLine block text={EXAMPLE} label="the example rule" />
      </>
    )
  }
  return (
    <>
      <div className="of-settings-intro"><p>Questions that are answered without you.</p><p className="sub">For each question the first rule that matches answers. Rules are kept in .flows/rules.yaml, and openflow rules try shows what they would answer now.</p></div>
      <Problems problems={others} />
      {data.rules.length ? <ul className="of-list">{data.rules.map((rule) => <li key={rule.at} className="of-setting-row"><Row rule={rule} today={rule.today} def={defs[rule.flow]} problems={ofRule(rule)} /></li>)}</ul> : null}
      <section className="of-settings-group" aria-labelledby="h-answers">
        <h2 id="h-answers">What they answered in the last {DAYS} days</h2>
        {answers.length ? (
          <DataTable
            label="Answers by rules"
            columns={[{ title: "When" }, { title: "Flow" }, { title: "Step" }, { title: "Answer" }, { title: "Rule" }, { title: "Run" }]}
            rows={answers.slice(0, SHOWN).map((a) => {
              const def = defs[a.flow]
              const cells = [dateText(a.at, "datetime") ?? a.at, def?.title ?? a.flow, `${stepLabel(def, a.node)}${a.index === undefined ? "" : `, item ${a.index + 1}`}`, choiceLabel(def, a.node, a.choice), a.rule]
              return { key: `${a.run}/${a.node}/${a.index ?? ""}/${a.visit}`, cells: [...cells, <TextLink key="run" href={runHref(a.run)}>Open the run</TextLink>], sort: [Date.parse(a.at), ...cells.slice(1), a.run] }
            })}
          />
        ) : <p className="of-settings-note">Nothing yet.</p>}
        {answers.length > SHOWN ? <p className="of-settings-note">The latest {SHOWN} of {answers.length}. openflow rules log lists them all.</p> : null}
      </section>
    </>
  )
}
