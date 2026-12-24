// Evaluations: how each model and prompt did on the same cases. They are started in the terminal, since they cost money.
import { useLocalSearchParams, useRouter } from "expo-router"
import type { EvalsPayload } from "../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowTitles } from "../../api/use-graphs.ts"
import { useResource } from "../../api/use-resource.ts"
import { dateText } from "../../data/format.ts"
import { plural } from "../../model/format.ts"
import { flowsKey } from "../../model/stream.ts"
import { Empty, Loading, LoadError } from "../../ui/banner"
import { EvalDetail } from "./eval-detail"
import { CopyLine } from "../kit/copy-line"
import { StateWord } from "../kit/state-word"

const EXAMPLE = `version: 1
flow: ticket-triage
node: sort
models: [writer, openai/gpt-6.2-sol]
cases:
  - name: charged twice
    inputs: { message: "I was charged twice" }
    checks: ["output.category == 'billing'"]
`

export function EvalsSection() {
  const flow = useFlow()
  const router = useRouter()
  const titles = useFlowTitles()
  const { eval: name } = useLocalSearchParams<{ eval?: string }>()
  const found = useResource<EvalsPayload>(flow.client, name ? null : "/evals", flowsKey(flow.live))
  if (name) return <EvalDetail key={name} name={name} onBack={() => router.setParams({ eval: undefined })} />
  if (!found.data) return found.error ? <LoadError error={found.error} /> : <Loading />
  if (!found.data.evals.length) {
    return (
      <>
        <Empty title="No evaluations yet" body="An evaluation runs the same cases with several models or prompts and counts what each got right. To add one, save a file like this under .flows/evals/, then start it with openflow eval and its name." />
        <CopyLine block text={EXAMPLE} label="the example evaluation" />
      </>
    )
  }
  return (
    <>
      <div className="of-settings-intro"><p>The same cases with several models or prompts. Start one in the terminal: it asks before it spends.</p></div>
      <ul className="of-list">
        {found.data.evals.map((item) => (
          <li key={item.name}>
            <button type="button" className="of-eval-row" onClick={() => router.setParams({ eval: item.name })}>
              <span className="title">{item.name}</span>
              {item.problems.length ? <StateWord mark="failed" word="Has a problem" /> : null}
              <span className="sub">{[item.flow ? titles[item.flow] ?? item.flow : "", item.cases === undefined ? "" : plural(item.cases, "case"), item.last ? `Last run ${dateText(item.last.at, "datetime") ?? item.last.at}` : "Never run"].filter(Boolean).join(". ")}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
