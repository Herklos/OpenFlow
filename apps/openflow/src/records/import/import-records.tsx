// Records from a spreadsheet, in one page: the text, which column is which field, what would happen, and then writing.
// Nothing is written before the last button. The server reads the text and decides; this only asks and shows.
import { useRef, useState } from "react"
import type { KindDef } from "../../../../../src/flow/types.ts"
import { Section } from "../../blocks/section"
import { Button } from "../../ui/button"
import { Field, TextArea } from "../../ui/field"
import { TextLink } from "../../ui/text"
import { assign, countsText, mapOf, readText, writeLabel, type ImportAnswer, type ImportAsk, type ImportColumn } from "../model/import.ts"
import { ColumnMatch } from "./column-match"
import { ImportRows } from "./import-rows"
import "../../styles/records/import.css"

type Props = { kind: KindDef; /** Asks the server; throws an Error that says what is wrong. */ ask: (ask: ImportAsk) => Promise<ImportAnswer>; /** Where the records are listed. */ listHref: string; blocked?: string }

export function ImportRecords({ kind, ask, listHref, blocked }: Props) {
  const [text, setText] = useState("")
  const [name, setName] = useState("")
  const [answer, setAnswer] = useState<ImportAnswer>()
  const [columns, setColumns] = useState<ImportColumn[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState<"read" | "write">()
  const file = useRef<HTMLInputElement>(null)
  // Only the answer to the last question counts: a choice can be changed while the one before is on its way.
  const asked = useRef(0)

  const send = async (request: Partial<ImportAsk> & { text: string }) => {
    const turn = ++asked.current
    setBusy(request.write ? "write" : "read")
    setError("")
    try {
      const next = await ask({ kind: kind.name, write: false, ...request })
      if (turn !== asked.current) return
      setAnswer(next)
      setColumns(next.columns)
    } catch (problem) {
      if (turn === asked.current) setError((problem as Error).message)
    }
    if (turn === asked.current) setBusy(undefined)
  }
  const again = (next: ImportColumn[], key: string | undefined) => {
    setColumns(next)
    const kept = key && next.some((column) => column.field === key) ? key : undefined
    void send({ text, map: mapOf(next), key: kept })
  }
  const choose = async (picked: File | undefined) => {
    if (!picked) return
    const read = readText(new Uint8Array(await picked.arrayBuffer()))
    if ("error" in read) return setError(read.error)
    setText(read.text)
    setName(picked.name)
    void send({ text: read.text })
  }
  const restart = () => { asked.current++; setAnswer(undefined); setText(""); setName(""); setError(""); setBusy(undefined) }
  const refused = error ? <p className="of-rec-error" role="alert">{error.replace(/^./, (first) => first.toUpperCase())}</p> : null

  if (!answer) {
    return (
      <div className="of-import" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void choose(e.dataTransfer.files[0]) }}>
        <Section title="Choose a file">
          <p className="of-note">A CSV file with the names of the columns in its first line. A spreadsheet saves one with Save as or Download. You see what would happen before anything is written.</p>
          <input ref={file} type="file" accept=".csv,.tsv,.txt,.json,text/csv" hidden aria-label="File to import" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = "" }} />
          <div className="of-actions"><Button kind="primary" busy={busy === "read"} onPress={() => file.current?.click()}>Choose a file</Button><span className="of-note keys">or drop it here</span></div>
        </Section>
        <Section title="Or paste the cells">
          <Field label="Rows copied from a spreadsheet, with the line of names"><TextArea mono rows={8} value={text} onChange={setText} /></Field>
          <div className="of-actions"><Button disabled={!text.trim()} busy={busy === "read"} onPress={() => { void send({ text }) }}>Read the rows</Button></div>
        </Section>
        {refused}
      </div>
    )
  }
  if (answer.written) {
    return (
      <div className="of-import" role="status">
        <Section title={answer.queued ? "On its way" : "Imported"}>
          <p>{answer.queued ? "Sent. The rows are written when a host is running." : `${countsText(answer.counts, true)}.`}</p>
          {answer.counts.refuse && !answer.queued ? <><p className="of-note">The refused rows are not in the project. Correct them in the file and import it again.</p><ImportRows kind={kind} rows={answer.rows.filter((row) => row.action === "refuse")} /></> : null}
          <div className="of-actions"><TextLink href={listHref}>Open the records</TextLink><Button onPress={restart}>Import another file</Button></div>
        </Section>
      </div>
    )
  }
  const many = answer.counts.create + answer.counts.change
  return (
    <div className="of-import" aria-busy={Boolean(busy)}>
      <Section title="Columns" actions={<Button small onPress={restart}>Choose another file</Button>}>
        <p className="of-note">{name ? `${name}. ` : ""}Say which field each column fills.</p>
        <ColumnMatch kind={kind} columns={columns} keyField={answer.key} onField={(column, field) => again(assign(columns, column, field), answer.key)} onKey={(key) => again(columns, key || undefined)} />
      </Section>
      <Section title="What would happen">
        <p role="status">{countsText(answer.counts)}.</p>
        <ImportRows kind={kind} rows={answer.rows} />
      </Section>
      <div className="of-import-foot">
        {refused}
        {blocked ? <p className="of-note">{blocked}</p> : null}
        {answer.counts.refuse && many ? <p className="of-note">Refused rows are left out.</p> : null}
        <Button kind="primary" disabled={!many || Boolean(blocked) || busy === "read" || Boolean(error)} busy={busy === "write"} onPress={() => { void send({ text, map: mapOf(columns), key: answer.key, write: true }) }}>{writeLabel(kind, answer.counts)}</Button>
      </div>
    </div>
  )
}
