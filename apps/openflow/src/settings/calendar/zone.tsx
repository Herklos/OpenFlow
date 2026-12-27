// Settings, Calendar: the time zone the project goes by.
import { useState } from "react"
import { useNow } from "../../api/use-now.ts"
import { useClock, ZoneInput } from "../../forms/zone-input"
import { browserZone, sameClock } from "../../data/zones.ts"
import { Button } from "../../ui/button"
import { Field } from "../../ui/field"
import type { Config } from "../project/use-config.ts"

export function Zone({ config }: { config: Config }) {
  const { timezone, timezone_machine } = config.data!
  const saved = timezone_machine ? "" : timezone
  const [zone, setZone] = useState(saved)
  const wanted = zone.trim()
  const clock = useClock(wanted || timezone)
  const here = browserZone()
  const now = new Date(useNow())
  return (
    <section className="of-settings-group" aria-labelledby="h-zone">
      <h2 id="h-zone">Time zone</h2>
      <p className="of-settings-note">Schedules, working hours, due times, the date of today and the midnight of daily caps go by it. A domain can have its own.</p>
      <Field label="Time zone" hint={wanted ? clock || "A place such as Europe/Paris" : `Empty: the zone of the computer OpenFlow runs on${timezone_machine ? `, ${timezone}. ${clock}` : "."}`} error={config.errorOf("zone") || undefined}>
        <ZoneInput value={zone} placeholder={timezone_machine ? timezone : undefined} onChange={(next) => { config.clear(); setZone(next) }} />
      </Field>
      {sameClock(timezone, here, now) || wanted !== saved ? null : <p className="of-settings-note">Your browser is in {here}. Pages show moments, such as when a run started, by the clock of your browser.</p>}
      {wanted === saved ? null : (
        <div className="of-actions">
          <Button kind="primary" small busy={config.busy === "zone"} disabled={Boolean(config.blocked)} title={config.blocked || undefined} onPress={() => void config.save("zone", { timezone: wanted || null }, "Time zone saved.")}>Save time zone</Button>
          <Button kind="quiet" small onPress={() => { config.clear(); setZone(saved) }}>Undo</Button>
        </div>
      )}
    </section>
  )
}
