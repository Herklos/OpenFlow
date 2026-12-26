// Rules that answer a question so that nobody has to, and what they answered.
import { useState } from "react"
import type { Rule, RulesPayload, SaveRulesBody } from "../../../../../src/flow/web/contract.ts"
import type { FlowDef, Problem } from "../../../../../src/flow/types.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowDefs } from "../../api/use-graphs.ts"
import { useResource } from "../../api/use-resource.ts"
import { DataTable } from "../../data/table"
import { dateText } from "../../data/format.ts"
import { flowsKey } from "../../model/stream.ts"
import { Empty, Loading, LoadError, Problems } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { Order } from "../../edit/file/fields"
import { Text, TextLink } from "../../ui/text"
import { flowHref, runHref } from "../../views/model/screens.ts"
import { StateWord } from "../kit/state-word"
import { sayConditions, valuesAt } from "../../forms/conditions.ts"
import { useFresh } from "../use-fresh.ts"
import { RuleForm } from "./rule-form"
import { choiceLabel, countText, moved, savedRule, stepLabel } from "./rules.ts"

const DAYS = 30
const SHOWN = 100
function Row({ rule, today, def, problems }: { rule: Rule; today: number; def?: FlowDef; problems: Problem[] }) {
  const said = rule.when && def ? sayConditions(rule.when, valuesAt(def, rule.node)) : undefined
  return (
    <div className="what">
      <b>{choiceLabel(def, rule.node, rule.choose)} is chosen in {stepLabel(def, rule.node)}</b>
      <span><TextLink href={flowHref(rule.flow)}>{def?.title ?? rule.flow}</TextLink></span>
      <span>{!rule.when ? "Every time" : said ? `When ${said}` : <>When <code>{rule.when}</code></>}</span>
      {problems.map((p) => <span key={`${p.path}${p.message}`} className="wrong"><StateWord mark="failed" word={p.severity === "error" ? "It answers nothing" : "Look at this"} /> {p.message}</span>)}
      <span>{countText(today, rule.max_per_day)}{rule.allow_writes ? ". It may lead to steps that write outside" : ""}</span>
    </div>
  )
}

function Answers({ answers, defs }: { answers: RulesPayload["answers"]; defs: Record<string, FlowDef | undefined> }) {
  return (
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
  )
}

/** The list as the page saves it. A save that comes too late loads the new file and says so. */
function useRules() {
  const flow = useFlow()
  const [round, setRound] = useState(0)
  const found = useResource<RulesPayload>(flow.client, `/rules?days=${DAYS}`, `${flowsKey(flow.live)}.${round}`)
  const [data, setData] = useFresh(found.data)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState("")
  const save = async (rules: SaveRulesBody["rules"], done: string): Promise<boolean> => {
    if (!data || busy) return false
    setBusy(true)
    setRefused("")
    try {
      const saved = await flow.client.post<RulesPayload>("/rules", { base: data.base, rules } satisfies SaveRulesBody)
      setData({ ...saved, answers: data.answers })
      flow.say(done)
      return true
    } catch (problem) {
      const failed = problem as ApiError
      const late = failed.code === "rules_changed"
      if (late) setRound((n) => n + 1)
      setRefused(late ? "The rules changed in the meantime. The new ones are loaded: check them, then save again." : failed.message)
      return false
    } finally {
      setBusy(false)
    }
  }
  return { data, error: found.error, save, busy, refused, clear: () => setRefused(""), blocked: flow.blocked }
}

export function RulesSection() {
  const { data, error, save, busy, refused, clear, blocked } = useRules()
  /** The place of the rule being changed; -1 is a new one. */
  const [open, setOpen] = useState<number>()
  const [removing, setRemoving] = useState<number>()
  const defs = useFlowDefs([...new Set([...(data?.rules ?? []), ...(data?.answers ?? [])].map((r) => r.flow))])
  if (!data) return error ? <LoadError error={error} /> : <Loading />
  const { rules } = data
  const show = (at?: number) => { clear(); setOpen(at) }
  const list = rules.map(savedRule)
  const put = async (rule: SaveRulesBody["rules"][number], at?: number) => { if (await save(at === undefined ? [...list, rule] : list.map((old, i) => (i === at ? rule : old)), at === undefined ? "Added the rule." : "Saved the rule.")) setOpen(undefined) }
  const ofRule = (rule: Rule) => data.problems.filter((p) => p.path === String(rule.at) || p.path.startsWith(`${rule.at}.`))
  const others = data.problems.filter((p) => !rules.some((rule) => ofRule(rule).includes(p)))
  const answers = [...data.answers].reverse()
  const says = (rule: Rule) => `${choiceLabel(defs[rule.flow], rule.node, rule.choose)} in ${stepLabel(defs[rule.flow], rule.node)}`
  const form = (at: number) => <RuleForm key={at} rule={rules[at]} busy={busy} blocked={blocked} refused={refused} onSave={(rule) => void put(rule, at < 0 ? undefined : at)} onClose={() => show()} />
  return (
    <>
      <Problems problems={others} />
      {rules.length ? <div className="of-settings-intro"><p>Questions that are answered without you.</p><p className="sub">For each question the first rule that matches answers, from the top. A rule can not be added here when its answer leads to a step that writes outside.</p></div>
        : open === undefined ? <Empty title="No rules yet" body="A rule answers a question for you when what you expect is met, such as a small amount. Everything else still waits for a person." action={<Button kind="primary" disabled={Boolean(blocked)} title={blocked || undefined} onPress={() => show(-1)}>Add a rule</Button>} /> : null}
      {rules.length ? (
        <ul className="of-list">
          {rules.map((rule, at) => (
            <li key={rule.at} className="of-setting-row">
              {open === at ? form(at) : (
                <>
                  <Row rule={rule} today={rule.today} def={defs[rule.flow]} problems={ofRule(rule)} />
                  <div className="of-actions">
                    <Button small label={`Change ${says(rule)}`} onPress={() => show(at)}>Change</Button>
                    {blocked ? null : <Order name={says(rule)} index={at} count={rules.length} onMove={(to) => { clear(); void save(moved(list, at, to), "Moved the rule.") }} onRemove={() => { clear(); setRemoving(at) }} />}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {open === -1 ? <div className="of-rule-new">{form(-1)}</div> : rules.length ? <div className="of-actions"><Button small disabled={Boolean(blocked)} title={blocked || undefined} onPress={() => show(-1)}>Add a rule</Button></div> : null}
      {refused && open === undefined && removing === undefined ? <Text size={13} tone="failed" alert>{refused}</Text> : null}
      {rules.length || answers.length ? <Answers answers={answers} defs={defs} /> : null}
      <Dialog open={removing !== undefined} onClose={() => setRemoving(undefined)} title="Remove this rule?">
        <div className="of-stack" style={{ gap: 16 }}>
          <p>{removing === undefined || !rules[removing] ? "" : `${says(rules[removing]!)} waits for a person again.`}</p>
          {refused ? <Text size={13} tone="failed" alert>{refused}</Text> : null}
          <div className="of-actions">
            <Button kind="danger" busy={busy} onPress={() => { void save(list.filter((_, i) => i !== removing), "Removed the rule.").then((done) => { if (done) setRemoving(undefined) }) }}>Remove rule</Button>
            <Button onPress={() => setRemoving(undefined)}>Keep it</Button>
          </div>
        </div>
      </Dialog>
    </>
  )
}
