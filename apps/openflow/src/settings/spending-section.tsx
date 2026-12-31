import { useState } from "react"
import type { SaveLimitBody, LimitRow, LimitsPayload } from "../../../../src/flow/web/contract.ts"
import type { ApiError } from "../api/client.ts"
import { useFlow } from "../api/live.tsx"
import { useResource } from "../api/use-resource.ts"
import { flowsKey } from "../model/stream.ts"
import { Banner, Loading, LoadError } from "../ui/banner"
import { Button } from "../ui/button"
import { Input } from "../ui/field"
import { AtCap } from "./caps/at-cap"
import { CapEditor } from "./caps/cap-editor"
import { ChainCap } from "./caps/chain-cap"
import { SpendingTable } from "./spending-table"
import { flowRows, idleFlow, LEVELS, parseCap, passText, rowKey, rowTitle, todayText, uncoveredText } from "./spending.ts"
import { useFresh } from "./use-fresh.ts"

/** The open editor. It lives here so that what was typed survives a reload of the table. */
type Draft = { key: string; text: string; base: string | null; error: string }

export function SpendingSection() {
  const flow = useFlow()
  const found = useResource<LimitsPayload>(flow.client, "/limits", flowsKey(flow.live))
  const [data, setData] = useFresh(found.data)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)
  const [search, setSearch] = useState("")
  if (!data) return found.error ? <LoadError error={found.error} /> : <Loading />

  const edit = (row: LimitRow) => setDraft({ key: rowKey(row), text: row.day_cost_usd === null ? "" : String(row.day_cost_usd), base: row.base, error: "" })
  const send = async (row: LimitRow, cap: number | null) => {
    setBusy(true)
    // After a refused save the base is empty: the table has been reloaded, and its row is what the person sees now.
    const body: SaveLimitBody = { level: row.level, name: row.name, day_cost_usd: cap, base: draft?.base ?? row.base }
    try {
      setData(await flow.client.put<LimitsPayload>("/limits", body))
      setDraft(null)
      flow.say(cap === null ? `Removed the cap for ${rowTitle(row)}.` : `Saved the cap for ${rowTitle(row)}.`)
      flow.refresh()
    } catch (problem) {
      const failed = problem as ApiError
      const changed = failed.status === 409 && failed.code === "limits_changed"
      const error = changed
        ? "The file changed meanwhile, so nothing was saved. The table is up to date now. Check it, then try again."
        : [failed.message, failed.next].filter(Boolean).join(" ")
      setDraft((now) => now && { ...now, error, base: changed ? null : now.base })
      if (changed) flow.refresh()
    } finally {
      setBusy(false)
    }
  }
  const editor = (row: LimitRow) => draft && (
    <CapEditor
      title={rowTitle(row)}
      text={draft.text}
      error={draft.error || undefined}
      busy={busy}
      blocked={flow.locked}
      onText={(text) => setDraft({ ...draft, text, error: "" })}
      onClose={() => setDraft(null)}
      onRemove={row.day_cost_usd === null ? undefined : () => void send(row, null)}
      onSave={() => {
        const cap = parseCap(draft.text)
        if (cap === null) setDraft({ ...draft, error: "Type an amount in dollars, like 5 or 2.50." })
        else void send(row, cap)
      }}
    />
  )

  const everything = data.rows.find((row) => row.level === "all")
  const passing = passText(data.rows)
  const uncovered = uncoveredText(data)
  const flows = data.rows.filter((row) => row.level === "flow")
  const hidden = flows.filter(idleFlow).length
  const searching = (all || !hidden) && flows.length > 12
  const unpriced = data.rows.some((row) => row.unknown)
  return (
    <>
      <div className="of-settings-intro">
        <p>{todayText(data)}</p>
        {unpriced ? <p className="sub">{data.unpriced === "ask" ? "Under a cap, a model with no known price asks you before its first call of the day." : "Models with no known price run without asking."}</p> : null}
      </div>
      {found.error ? <LoadError error={found.error} /> : null}
      {passing ? <Banner tone="waiting">{passing}</Banner> : null}
      {uncovered ? (
        <Banner tone="waiting" action={everything ? <Button small onPress={() => edit(everything)}>Set a cap for everything</Button> : undefined}>{uncovered}</Banner>
      ) : null}
      {LEVELS.map(({ level, title }) => {
        const rows = level === "flow" ? flowRows(data.rows, all, searching ? search : "") : data.rows.filter((row) => row.level === level)
        if (level === "flow" ? !flows.length : !rows.length) return null
        return (
          <section key={level} className="of-settings-group" aria-labelledby={`h-spend-${level}`}>
            <h2 id={`h-spend-${level}`}>{title}</h2>
            {level === "flow" && searching ? <div className="of-settings-search"><Input label="Search flows" placeholder="Search flows" value={search} onChange={setSearch} /></div> : null}
            {rows.length
              ? <SpendingTable label={`Spending caps, ${title.toLowerCase()}`} rows={rows} editing={draft?.key ?? ""} editor={editor} onEdit={edit} />
              : <p className="of-settings-note" role="status">{search ? "No flow matches. Try other words." : "No flow has a cap or has spent anything today."}</p>}
            {level === "flow" && hidden ? <Button small onPress={() => { setAll(!all); setSearch("") }}>{all ? "Show fewer flows" : "Show all flows"}</Button> : null}
          </section>
        )
      })}
      {everything ? <ChainCap data={data} base={everything.base} onSaved={setData} /> : null}
      {everything ? <AtCap data={data} base={everything.base} onSaved={setData} /> : null}
    </>
  )
}
