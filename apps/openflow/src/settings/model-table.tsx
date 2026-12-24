import { useState } from "react"
import type { CatalogModel } from "../../../../src/flow/web/contract-settings.ts"
import { numberText } from "../data/format.ts"
import { DataTable } from "../data/table"
import { Input } from "../ui/field"
import { findModels } from "./providers.ts"
import { dollars } from "./spending.ts"

const price = (usd: number | undefined) => (usd === undefined ? <span className="of-none">Price not known</span> : dollars(usd))

export function ModelTable({ provider, models }: { provider: string; models: CatalogModel[] }) {
  const [search, setSearch] = useState("")
  if (!models.length) return <p className="of-settings-note">This provider lists no models.</p>
  const searchable = models.length > 8
  const found = findModels(models, searchable ? search : "")
  return (
    <>
      {searchable ? <div className="of-settings-search"><Input label={`Search models of ${provider}`} placeholder="Search models" value={search} onChange={setSearch} /></div> : null}
      {found.length ? (
        <>
          <DataTable
            label={`Models of ${provider}`}
            columns={[{ title: "Model" }, { title: "Context, tokens" }, { title: "Price in" }, { title: "Price out" }]}
            rows={found.map((m) => ({
              key: m.id,
              cells: [m.name ?? m.id, m.context === undefined ? <span className="of-none">Not known</span> : numberText(m.context), price(m.input_usd), price(m.output_usd)],
              sort: [m.name ?? m.id, m.context ?? null, m.input_usd ?? null, m.output_usd ?? null],
            }))}
          />
          <p className="of-settings-note">Prices are for a million tokens.</p>
        </>
      ) : <p className="of-settings-note" role="status">No model matches. Try other words.</p>}
    </>
  )
}
