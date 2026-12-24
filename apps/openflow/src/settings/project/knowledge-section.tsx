// What agents and flows can look things up in.
import { useState } from "react"
import type { KnowledgeSource } from "../../../../../src/flow/types.ts"
import type { KindsPayload } from "../../../../../src/flow/web/contract.ts"
import { useFlow } from "../../api/live.tsx"
import { useFlowTitles } from "../../api/use-graphs.ts"
import { useResource } from "../../api/use-resource.ts"
import { flowsKey } from "../../model/stream.ts"
import { Empty, Loading, LoadError } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { Text } from "../../ui/text"
import { sourceText } from "./config.ts"
import { SourceForm } from "./source-form"
import { useConfig } from "./use-config.ts"

export function KnowledgeSection() {
  const flow = useFlow()
  const flows = useFlowTitles()
  const config = useConfig()
  const kinds = useResource<KindsPayload>(flow.client, "/kinds", flowsKey(flow.live)).data?.kinds ?? []
  /** The source being changed; "" is a new one. */
  const [open, setOpen] = useState<string>()
  const [removing, setRemoving] = useState<string>()
  if (!config.data) return config.error ? <LoadError error={config.error} /> : <Loading />
  const all = config.data.knowledge
  const names = Object.keys(all)
  const show = (which?: string) => { config.clear(); setOpen(which) }
  const save = async (name: string, source: KnowledgeSource) => { if (await config.save("source", { knowledge: { ...all, [name]: source } }, `Saved ${name}.`)) show() }
  const remove = async (name: string) => {
    const { [name]: _, ...rest } = all
    if (await config.save("remove", { knowledge: rest }, `Removed ${name}.`)) setRemoving(undefined)
  }
  const titles = { flows, kinds: Object.fromEntries(kinds.map((k) => [k.name, k.def?.title ?? k.name])) }
  const form = (name?: string) => <SourceForm key={name ?? ""} name={name} source={name ? all[name] : undefined} taken={name ? [] : names} kinds={kinds} flows={flows} busy={config.busy === "source"} blocked={config.blocked} refused={config.errorOf("source")} onSave={(n, s) => void save(n, s)} onClose={() => show()} />
  return (
    <>
      {names.length ? <div className="of-settings-intro"><p>What your agents and flows can look things up in.</p><p className="sub">A step names the sources it searches. The search finds words, not other ways to say them.</p></div>
        : <Empty title="No knowledge sources yet" body="Name some files, records or past runs here, then choose that name in a step to let an agent look things up in them." />}
      {names.length ? (
        <ul className="of-list">
          {names.map((name) => (
            <li key={name} className="of-setting-row">
              {open === name ? form(name) : (
                <>
                  <div className="what"><b>{name}</b><span>{sourceText(all[name]!, titles)}</span>{config.data!.knowledge_files.includes(name) ? <span className="of-settings-note">Kept in .flows/knowledge/{name}.yaml. Change it there.</span> : null}</div>
                  {config.data!.knowledge_files.includes(name) ? null : (
                    <div className="of-actions">
                      <Button small label={`Change ${name}`} onPress={() => show(name)}>Change</Button>
                      <Button small label={`Remove ${name}`} disabled={Boolean(config.blocked)} onPress={() => { config.clear(); setRemoving(name) }}>Remove</Button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {open === "" ? form() : <div className="of-actions"><Button small disabled={Boolean(config.blocked)} title={config.blocked || undefined} onPress={() => show("")}>Add a source</Button></div>}
      <Dialog open={removing !== undefined} onClose={() => setRemoving(undefined)} title={`Remove ${removing ?? ""}?`}>
        <div className="of-stack" style={{ gap: 16 }}>
          <p>The files and records stay. A flow that searches this source has an error until you choose another there.</p>
          {config.errorOf("remove") ? <Text size={13} tone="failed" alert>{config.errorOf("remove")}</Text> : null}
          <div className="of-actions">
            <Button kind="danger" busy={config.busy === "remove"} onPress={() => void remove(removing!)}>Remove source</Button>
            <Button onPress={() => setRemoving(undefined)}>Keep it</Button>
          </div>
        </div>
      </Dialog>
    </>
  )
}
