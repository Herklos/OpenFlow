// One value of any shape (docs/UI.md, "Reusable parts"). It is untrusted text: it becomes React text and a few
// elements, links are https only, and nothing loads from the network.
import { useState, type ReactNode } from "react"
import type { Json, Look, OutputSchema } from "../../../../src/flow/types.ts"
import { markdown } from "../ui/markdown.ts"
import { isNumeric, plainName, valueText } from "./format.ts"
import { alikeObjects, diffLines, isDiff, isHttps, isObj, looksMarkdown, type Obj } from "./shape.ts"
import { usePrinting } from "../api/use-printing.ts"
import { cellOf } from "./sheet.ts"
import { Fold } from "./fold"
import { DataTable } from "./table"
import "../styles/data.css"

const DEPTH = 4
const ROWS = 100
const DIFF_LINES = 400

type Props = { value: Json; look?: Look; schema?: OutputSchema; label: string; compact?: boolean }

const Link = ({ href }: { href: string }) => <a className="of-value-link" href={href} title={href} target="_blank" rel="noopener noreferrer">{href}</a>

/** A long list is drawn in part until asked, so a huge output does not stall the page. */
function Capped({ total, limit, what, children }: { total: number; limit: number; what: string; children: (shown: number) => ReactNode }) {
  const [wanted, setAll] = useState(false)
  const printing = usePrinting()
  const all = wanted || printing
  return (
    <div className="of-capped">
      {children(all ? total : Math.min(limit, total))}
      {!all && total > limit ? <button type="button" className="of-more" onClick={() => setAll(true)}>Show all {total} {what}</button> : null}
    </div>
  )
}

function Diff({ text, label }: { text: string; label: string }) {
  const lines = diffLines(text)
  return (
    <Capped total={lines.length} limit={DIFF_LINES} what="lines">
      {(shown) => (
        <pre className="of-code of-diff" aria-label={label} tabIndex={0}>
          {lines.slice(0, shown).map((line, i) => <span key={i} className={line.kind}>{line.text || " "}{"\n"}</span>)}
        </pre>
      )}
    </Capped>
  )
}

const Block = ({ children }: { children: ReactNode }) => <Fold>{children}</Fold>

function text(value: string, look: Look | undefined, label: string): ReactNode {
  const format = look?.format
  if (!value.trim()) return <span className="of-none">Empty</span>
  if (look && "enum" in look && look.enum) return <span>{valueText(value, look)}</span>
  if (format === "code") return <Block><pre className="of-code" aria-label={label} tabIndex={0}>{value}</pre></Block>
  if (format === "diff" || (!format && isDiff(value))) return <Block><Diff text={value} label={label} /></Block>
  if (format === "markdown" || (!format && looksMarkdown(value))) return <Block><div className="of-md">{markdown(value)}</div></Block>
  if ((!format || format === "url") && isHttps(value)) return <Link href={value} />
  if (format === "date" || format === "datetime") return <span>{valueText(value, look)}</span>
  const said = <span className="of-value-text">{look?.unit ? `${value} ${look.unit}` : value}</span>
  return value.length > 600 || value.split("\n", 12).length > 10 ? <Block>{said}</Block> : said
}

/** The schema's order when it names everything there is, else the order the value was written in. */
function order(declared: Record<string, OutputSchema>, found: string[]): string[] {
  return found.every((name) => Object.hasOwn(declared, name)) ? Object.keys(declared).filter((name) => found.includes(name)) : found
}

function named(value: Obj, schema: OutputSchema | undefined, label: string, depth: number): ReactNode {
  const declared = schema?.properties ?? {}
  const names = order(declared, Object.keys(value))
  if (!names.length) return <span className="of-none">Empty</span>
  return (
    <dl className="of-values">
      {names.map((name) => {
        const part = Object.hasOwn(declared, name) ? declared[name] : undefined
        const title = part?.title ?? plainName(name)
        return <div key={name}><dt>{title}</dt><dd>{draw(value[name]!, part, part, `${title} of ${label}`, depth + 1)}</dd></div>
      })}
    </dl>
  )
}

function table(list: Obj[], schema: OutputSchema | undefined, label: string): ReactNode {
  const declared = schema?.items?.properties ?? {}
  const names = order(declared, [...new Set(list.slice(0, ROWS).flatMap((item) => Object.keys(item)))]).slice(0, 20)
  const part = (name: string) => (Object.hasOwn(declared, name) ? declared[name] : undefined)
  const columns = names.map((name) => ({ title: part(name)?.title ?? plainName(name), look: part(name) }))
  return (
    <Capped total={list.length} limit={ROWS} what="rows">
      {(shown) => (
        <DataTable
          label={label}
          columns={columns}
          sheet={list.length > 2 ? { head: columns.map((c) => c.title), row: (key) => names.map((name) => cellOf(list[Number(key)]?.[name])) } : undefined}
          rows={list.slice(0, shown).map((item, i) => ({
            key: String(i),
            cells: names.map((name) => <Value compact value={item[name] ?? null} look={part(name)} schema={part(name)} label={`${name} of row ${i + 1}`} />),
            sort: names.map((name) => sortValue(item[name] ?? null, part(name))),
          }))}
        />
      )}
    </Capped>
  )
}

function sortValue(value: Json, look: Look | undefined): string | number | null {
  if (value === null || typeof value === "number") return value
  // Dates sort by the text they were given in (ISO), not by how the reader's locale says them.
  if (typeof value === "string") return value
  return valueText(value, look)
}

function draw(value: Json, look: Look | undefined, schema: OutputSchema | undefined, label: string, depth: number): ReactNode {
  if (value === null || value === undefined) return <span className="of-none">None</span>
  if (typeof value === "string") return text(value, look, label)
  if (typeof value !== "object") return <span className={isNumeric(look, value) ? "of-num" : undefined}>{valueText(value, look)}</span>
  if (depth >= DEPTH) return <Block><pre className="of-code" aria-label={label} tabIndex={0}>{JSON.stringify(value, null, 2)}</pre></Block>
  if (isObj(value)) return named(value, schema, label, depth)
  if (!value.length) return <span className="of-none">None</span>
  if (alikeObjects(value)) return table(value, schema, label)
  return (
    <Capped total={value.length} limit={ROWS} what="entries">
      {(shown) => (
        <Fold>
          <ul className="of-value-list">
            {value.slice(0, shown).map((item, i) => <li key={i}>{draw(item, schema?.items ?? (look?.unit ? { unit: look.unit } : undefined), schema?.items, `${label}, entry ${i + 1}`, depth + 1)}</li>)}
          </ul>
        </Fold>
      )}
    </Capped>
  )
}

/** Draws a value by its declared look, or by what it is. `compact` is one line, for cells and cards. */
export function Value({ value, look, schema, label, compact }: Props) {
  const how: Look | undefined = look ?? schema
  if (compact) {
    if (typeof value === "string" && isHttps(value)) return <Link href={value} />
    const said = valueText(value, how)
    return <span className={isNumeric(how, value) ? "of-compact of-num" : "of-compact"} title={said}>{said}</span>
  }
  return <div className="of-value" aria-label={label} role="group">{draw(value, how, schema, label, 0)}</div>
}
