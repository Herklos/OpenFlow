// Settings, Calendar: the days people work, and the addresses a calendar program reads.
import { useState } from "react"
import type { CalendarAddressPayload, DomainsPayload } from "../../../../../src/flow/web/contract.ts"
import type { ApiError } from "../../api/client.ts"
import { useFlow } from "../../api/live.tsx"
import { useResource } from "../../api/use-resource.ts"
import { dateText } from "../../data/format.ts"
import { TypedInput } from "../../forms/controls"
import { sortByTitle } from "../../model/groups.ts"
import { flowsKey } from "../../model/stream.ts"
import { Loading, LoadError } from "../../ui/banner"
import { Button } from "../../ui/button"
import { Dialog } from "../../ui/dialog"
import { Field, Switch } from "../../ui/field"
import { Text, TextLink } from "../../ui/text"
import { longDay, weekStart } from "../../views/model/calendar.ts"
import { CopyLine } from "../kit/copy-line"
import { useConfig, type Config } from "../project/use-config.ts"
import { Zone } from "./zone"
import { addressOf, DAY_NAMES, sameWeek, settingsOf, weekError, weekFrom, weekOf } from "./model.ts"

const dayText = (day: string) => `${longDay(day)} ${day.slice(0, 4)}`

function Week({ config }: { config: Config }) {
  const saved = weekOf(config.data!.calendar)
  const [draft, setDraft] = useState(saved)
  const [day, setDay] = useState("")
  const wrong = weekError(draft)
  const add = () => { if (day && !draft.holidays.includes(day)) setDraft({ ...draft, holidays: [...draft.holidays, day].sort() }); setDay("") }
  const toggle = (name: string) => setDraft({ ...draft, days: draft.days.includes(name) ? draft.days.filter((d) => d !== name) : [...draft.days, name] })
  return (
    <section className="of-settings-group" aria-labelledby="h-week">
      <h2 id="h-week">Working days</h2>
      <p className="of-settings-note">Due times in working days or hours, such as "2 working days" or "4 working hours", count these. A run keeps the week it started with.</p>
      <div className="of-week" role="group" aria-label="Working days">
        {weekFrom(weekStart(navigator.language)).map((name) => <Button key={name} small pressed={draft.days.includes(name)} onPress={() => toggle(name)}>{DAY_NAMES[name]}</Button>)}
      </div>
      <Switch label="Only between two times of the day" checked={draft.limited} onChange={(limited) => setDraft({ ...draft, limited })} />
      {draft.limited ? (
        <div className="of-times">
          <Field label="From"><TypedInput type="time" label="From" value={draft.from} onChange={(from) => setDraft({ ...draft, from })} /></Field>
          <Field label="To"><TypedInput type="time" label="To" value={draft.to} onChange={(to) => setDraft({ ...draft, to })} /></Field>
        </div>
      ) : null}
      <h3>Holidays</h3>
      {draft.holidays.length ? (
        <ul className="of-list of-holidays">
          {draft.holidays.map((one) => <li key={one} className="of-setting-row"><div className="what">{dayText(one)}</div><Button small label={`Remove ${dayText(one)}`} onPress={() => setDraft({ ...draft, holidays: draft.holidays.filter((d) => d !== one) })}>Remove</Button></li>)}
        </ul>
      ) : <p className="of-settings-note">None. Add the days on which nobody works.</p>}
      <div className="of-times of-holiday-new">
        <Field label="Day"><TypedInput type="date" label="Day" value={day} onChange={setDay} /></Field>
        <Button disabled={!day} onPress={add}>Add holiday</Button>
      </div>
      {wrong || config.errorOf("week") ? <Text size={13} tone="failed" alert>{wrong || config.errorOf("week")}</Text> : null}
      {sameWeek(draft, saved) ? null : (
        <div className="of-actions">
          <Button kind="primary" small busy={config.busy === "week"} disabled={Boolean(wrong || config.blocked)} title={config.blocked || undefined} onPress={() => void config.save("week", { calendar: settingsOf(draft) }, "Working days saved.")}>Save working days</Button>
          <Button kind="quiet" small onPress={() => { config.clear(); setDraft(saved) }}>Undo</Button>
        </div>
      )}
    </section>
  )
}

function Addresses() {
  const flow = useFlow()
  const found = useResource<DomainsPayload>(flow.client, "/domains", flowsKey(flow.live))
  const domains = sortByTitle((found.data?.domains ?? []).filter((d) => d.valid))
  const path = domains[0] && `/domains/${encodeURIComponent(domains[0].name)}/calendar`
  const now = useResource<CalendarAddressPayload>(flow.client, path ?? null, "")
  /** Held only here: the server keeps a hash of the key and can not show it again. */
  const [made, setMade] = useState<CalendarAddressPayload>()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState("")
  const make = async () => {
    setBusy(true)
    setRefused("")
    try { setMade(await flow.client.post<CalendarAddressPayload>(path!, {})) } catch (problem) { setRefused((problem as ApiError).message) } finally { setBusy(false); setAsking(false) }
  }
  const since = made?.made ?? now.data?.made
  const { origin, port } = window.location
  return (
    <section className="of-settings-group" aria-labelledby="h-address">
      <h2 id="h-address">In your calendar program</h2>
      <p className="of-settings-note">A calendar program on this computer can follow the dates of a domain: its calendars, and the deadlines of open records. It sees titles and dates, and the id in place of a title that is about a person.</p>
      {found.error ?? now.error ? <LoadError error={(found.error ?? now.error)!} /> : null}
      {found.data && !domains.length ? <p className="of-settings-note">There is no domain yet. <TextLink href="/packs">Browse packs</TextLink></p> : null}
      {made?.address ? (
        <>
          <p role="status"><b>Copy the addresses now.</b> They are shown only this once. Who has one can read these dates on this computer.</p>
          <ul className="of-list of-addresses">
            {domains.map((d) => <li key={d.name}><b>{d.title ?? d.name}</b><CopyLine text={addressOf(made.address!, d.name, origin)} label={`the calendar address of ${d.title ?? d.name}`} /></li>)}
          </ul>
          <p className="of-settings-note">They work while OpenFlow runs on port {port}. Start it with <code>openflow up --port {port}</code> to keep them the same.</p>
        </>
      ) : since ? <p>On since {dateText(since, "datetime")}. The addresses were shown when they were made. If you lost them, make new ones.</p> : null}
      {refused ? <Text size={13} tone="failed" alert>{refused}</Text> : null}
      {domains.length && now.data ? <Button small busy={busy} disabled={Boolean(flow.locked)} title={flow.locked || undefined} onPress={() => (since ? setAsking(true) : void make())}>{since ? "Make new addresses" : "Make the addresses"}</Button> : null}
      {since ? <p className="of-settings-note">To turn them off, run <code>openflow calendar off</code>.</p> : null}
      <Dialog open={asking} onClose={() => setAsking(false)} title="Make new addresses?">
        <div className="of-stack" style={{ gap: 16 }}>
          <p>The old ones stop working in every domain. Calendar programs that use them have to be given the new ones.</p>
          <div className="of-actions">
            <Button kind="danger" busy={busy} onPress={() => void make()}>Make new addresses</Button>
            <Button onPress={() => setAsking(false)}>Keep the old ones</Button>
          </div>
        </div>
      </Dialog>
    </section>
  )
}

export function CalendarSection() {
  const config = useConfig()
  if (!config.data) return config.error ? <LoadError error={config.error} /> : <Loading />
  return <><Zone key={`zone ${config.data.base}`} config={config} /><Week key={config.data.base} config={config} /><Addresses /></>
}
