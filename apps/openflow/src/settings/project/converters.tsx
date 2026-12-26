// The programs that read and write documents in place of the built-in reader. Commands are only written by hand.
import { Code } from "../../ui/text"
import { useConfig } from "./use-config.ts"

const NAMES: Record<string, string> = { pdf: "Read PDF", docx: "Read Word documents", odt: "Read OpenDocument text", xlsx: "Read Excel workbooks", image: "Read pictures", write_docx: "Write Word documents", write_html: "Write web pages", write_pdf: "Write PDF" }

export function Converters() {
  const all = Object.entries(useConfig().data?.converters ?? {})
  return (
    <section className="of-settings-group" aria-labelledby="h-converters">
      <h2 id="h-converters">Programs for documents</h2>
      <p className="of-settings-note">{all.length ? "These run on this computer in place of the ones OpenFlow looks for." : <>PDF, Word and Excel files are read and written by programs found on this computer. <code>openflow doctor</code> says which are missing. None is named by hand.</>} A program is a command, so it is only named by hand, under <code>converters</code> in .flows/config.yaml.</p>
      {all.length ? <ul className="of-list">{all.map(([name, command]) => <li key={name} className="of-setting-row"><div className="what"><b>{NAMES[name] ?? name}</b><Code label={`Command to ${(NAMES[name] ?? name).toLowerCase()}`}>{command.join(" ")}</Code></div></li>)}</ul> : null}
    </section>
  )
}
