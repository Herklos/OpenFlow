// When OpenFlow may send something: quiet hours, and a daily digest to an address.
import { useState } from "react"
import type { ConfigPayload, DigestEntry } from "../../../../../src/flow/web/contract.ts"
import { TypedInput } from "../../forms/controls"
import { Loading, LoadError } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Field, Switch } from "../../ui/field"
import { Text } from "../../ui/text"
import { clockText, quietError, quietTimes, sent, urlError } from "./config.ts"
import { useConfig, type Config } from "./use-config.ts"

const Failed = ({ text }: { text: string }) => (text ? <Text size={13} tone="failed" alert>{text}</Text> : null)

function Quiet({ config, quiet }: { config: Config; quiet: string | null }) {
  const [on, setOn] = useState(quiet !== null)
  const [times, setTimes] = useState(quietTimes(quiet))
  const wrong = on ? quietError(times.from, times.to) : ""
  const next = on ? `${times.from}-${times.to}` : null
  const now = quiet === null ? null : Object.values(quietTimes(quiet)).join("-")
  return (
    <section className="of-settings-group" aria-labelledby="h-quiet">
      <h2 id="h-quiet">Quiet hours</h2>
      <p className="of-settings-note">Notifications and digests wait until the quiet hours end. Runs go on, and due dates still count.</p>
      <Switch label="Send nothing between two times" checked={on} onChange={setOn} />
      {on ? (
        <div className="of-times">
          <Field label="From"><TypedInput type="time" label="From" value={times.from} onChange={(from) => setTimes({ ...times, from })} /></Field>
          <Field label="To"><TypedInput type="time" label="To" value={times.to} onChange={(to) => setTimes({ ...times, to })} /></Field>
        </div>
      ) : null}
      {wrong ? <Failed text={wrong} /> : null}
      {next !== now ? <Button kind="primary" small busy={config.busy === "quiet"} disabled={Boolean(wrong || config.blocked)} title={config.blocked || undefined} onPress={() => void config.save("quiet", { quiet: next }, on ? "Quiet hours saved." : "Quiet hours are off.")}>Save quiet hours</Button> : null}
      <Failed text={config.errorOf("quiet")} />
    </section>
  )
}

function DigestForm({ config, all, entry, onClose }: { config: Config; all: DigestEntry[]; entry?: DigestEntry; onClose: () => void }) {
  const [at, setAt] = useState(clockText(entry?.at ?? "08:00"))
  const [url, setUrl] = useState(entry?.url ?? "")
  const [wrong, setWrong] = useState("")
  const others = sent(all.filter((e) => e !== entry))
  const save = async () => {
    const problem = at ? urlError(url, others.map((e) => e.url)) : "Enter the time it goes out."
    setWrong(problem)
    if (problem) return
    const made = { on: entry?.on ?? ["digest" as const], at, url: url.trim() }
    if (await config.save("digest", { notify: sent(all).some((e) => e.url === entry?.url) ? sent(all).map((e) => (e.url === entry?.url ? made : e)) : [...others, made] }, "Digest saved.")) onClose()
  }
  return (
    <div className="of-digest-form">
      <Field label="Time of day"><TypedInput type="time" label="Time of day" value={at} onChange={setAt} /></Field>
      <Field label="Address" hint="It receives the digest as JSON, with a text to show. Chat tools call it an incoming webhook."><TypedInput type="url" label="Address" value={url} onChange={setUrl} autoFocus={!entry} /></Field>
      <Failed text={wrong || config.errorOf("digest")} />
      <div className="of-actions">
        <Button kind="primary" small busy={config.busy === "digest"} disabled={Boolean(config.blocked)} title={config.blocked || undefined} onPress={() => void save()}>Save digest</Button>
        <Button kind="quiet" small onPress={onClose}>Cancel</Button>
      </div>
    </div>
  )
}

function Digests({ config, data }: { config: Config; data: ConfigPayload }) {
  const [open, setOpen] = useState<string>()
  const show = (which?: string) => { config.clear(); setOpen(which) }
  const all = data.notify
  return (
    <section className="of-settings-group" aria-labelledby="h-digest">
      <h2 id="h-digest">Daily digest</h2>
      <p className="of-settings-note">Once a day: what waits for a person and what of it is late, the runs that failed, what rules answered, what was spent and which daily cap will probably be reached. It holds no prompts, inputs or results. A day with nothing to say sends nothing.</p>
      {all.length ? (
        <ul className="of-list">
          {all.map((entry, i) => (
            <li key={entry.url ?? `command-${i}`} className="of-setting-row">
              {entry.url && open === entry.url ? <DigestForm config={config} all={all} entry={entry} onClose={() => show()} /> : (
                <>
                  <div className="what"><b>Every day at {clockText(entry.at)}</b><span>{entry.url ?? "Runs a command, which is set in .flows/config.yaml"}</span></div>
                  {entry.url ? (
                    <div className="of-actions">
                      <Button small label={`Change the digest to ${entry.url}`} onPress={() => show(entry.url)}>Change</Button>
                      <Button small busy={config.busy === entry.url} disabled={Boolean(config.blocked)} label={`Remove the digest to ${entry.url}`} onPress={() => void config.save(entry.url!, { notify: sent(all.filter((e) => e !== entry)) }, "Digest removed.")}>Remove</Button>
                    </div>
                  ) : null}
                  {entry.url ? <Failed text={config.errorOf(entry.url)} /> : null}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {open === "new" ? <DigestForm config={config} all={all} onClose={() => show()} /> : <Button small disabled={Boolean(config.blocked)} title={config.blocked || undefined} onPress={() => show("new")}>Add a digest</Button>}
    </section>
  )
}

export function NoticesSection() {
  const config = useConfig()
  if (!config.data) return config.error ? <LoadError error={config.error} /> : <Loading />
  return (
    <>
      <div className="of-settings-intro"><p>What OpenFlow sends you, and when.</p></div>
      <Quiet key={config.data.quiet ?? ""} config={config} quiet={config.data.quiet} />
      <Digests config={config} data={config.data} />
    </>
  )
}
