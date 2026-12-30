# Files, documents and knowledge

Reading and writing files and tables, documents of all kinds, and passages found for an agent. Part of the [reference](../FLOWS.md).

## Files and tables

A `file` node reads and changes files, with no model.

```yaml
- { id: rows, type: file, action: read, path: inbox/orders.csv, columns: { item: string, amount: number, due: date } }
- { id: out, type: file, action: write, path: "out/{{ run.id }}.csv", content: "{{ nodes.rows.output }}" }
- { id: log, type: file, action: append, path: log.md, content: "- {{ today() }}: {{ len(nodes.rows.output) }} orders" }
- { id: done, type: file, action: move, glob: "inbox/*.csv", to: processed/ }
```

| `action` | Keys | Output |
| --- | --- | --- |
| `read` | `path` or `glob`, `format`, `columns`, `header`, `delimiter`, `output` | what the file holds; with `glob` a list of `{path, name, content}` |
| `write` | `path`, `content`, `template` (documents) | `{path, bytes, rows}` (`rows` for CSV) |
| `append` | `path`, `content` (text, markdown or csv) | the same, for what was added |
| `list` | `path` (a folder) or `glob` | a list of `{path, name, size, modified}`; empty when the folder is not there |
| `move` | `path` or `glob`, `to` | `{from, path}`, or a list of them |
| `copy` | `path` or `glob`, `to` | `{from, path}`, or a list of them. `path` may also name files the run keeps, one or a list: `path: "{{ nodes.mail.output.attachments }}", to: bills/`. A file that is there already is left alone when it is the same, and never replaced |

`required: false` makes what is not there no failure: an empty `path`, a missing file, or a write with no converter gives `null`, with a line in the node's log, and the run goes on. A path outside the project or a damaged file still fails.

`format` is `text`, `json`, `yaml`, `csv`, `markdown`, `eml` or `ics`, or a document format (below), guessed from the name (`.csv`, `.tsv`, `.json`, `.yaml`, `.yml`, `.md`, `.eml`, `.ics`; else text). Bytes that are not UTF-8 text fail a text format with `not_text`. Reading gives text as a string, JSON and YAML as their value (checked against `output` when given, which also types later expressions), Markdown as `{front, body}`, and CSV as a list of maps. `content` is a template or a value: a list of maps or lists for CSV, `{front, body}` or text for Markdown.

- A file named `.xml` is checked before it is written: a bare `&`, or a tag that is not closed, fails the node with `invalid_file` and the line, and writes nothing. Write values into it with `xml(value)`, or `{name:xml}` in `lines()`.
- **`eml`** reads as `{from, to, cc, subject, date, message_id, in_reply_to, references, text, html?, attachments}`: `from` is `{name, address}` (or null), `to` and `cc` lists of them, `date` in UTC, `references` the ids of the messages before it. Without a plain part `text` is the HTML without its tags. Attachments are kept with the run, listed among the node's artifacts, and given as `{name, type, size, path}`, `path` under the run folder, the name cleaned of folders. More than 20 levels or 500 parts fail. Writing takes `{to, subject, text, html?, from?, cc?, date?, message_id?, in_reply_to?, attachments?}` and sends nothing. `attachments` names files as `attach` does, at most 10 and 20 MB, and `{path, name}` gives one another name.
- **`ics`** reads as a list of `{id, title, start, end, all_day, zone?, location?, description?, status?, repeats?}`. A time is UTC (`...Z`), has the offset of its `zone`, or has neither (floating, or a zone this machine does not know). `end` of whole days is the last day. A repeating event is given once, with its rule in `repeats`. Writing takes such a list (`id`, `title`, `start` required); a time with an offset or a `zone` is written as UTC.
- Paths and globs are relative to the project, or with `worktree_of: <node>` to that node's worktree, which is what a script with `worktree_of` sees. A glob takes `*`, `**`, `?`, `[...]` and `{a,b}`, which may hold folders (`{docs,notes/old}/*.md`). A value inside a glob matches only itself. `write` and `append` create folders and replace the file in one step. `move` with a `to` that ends in `/` (or is a folder, or with `glob`) moves into it, and never replaces a file.
- `read` also takes, by the `path` its artifact list gives, a file the run itself keeps, or one kept by a run that called it (a subflow is given the `path` in its `inputs`): `path: "{{ nodes.mail.output.attachments[0].path }}"` reads a saved attachment. Nothing else under `.flows/runs` is opened, and none of it is written or moved.
- Nothing leaves that folder, after links are followed. `.git`, `.flows/secrets.env` and `.flows/{state,runs,inbox}` are refused for reading and writing; `.flows/{config.yaml,rules.yaml,flows,roles,scripts,records,packs.lock}`, `.opencode` and `opencode.json` are not written: a written value must not become a command or a rule that answers. Globs skip `.flows`, `.git` and links.
- CSV: the first row names the columns (`header: false` with `columns` for a file without one). `,`, `;` and tabs are recognized (`delimiter` sets one), as are quotes, line breaks in cells and a byte order mark. `columns` is a list of names, or a map of name to `string`, `number`, `boolean`, `date`, `datetime` or `json`; only those columns are given. A number is `1234.50`, or `1.234,50` in a file not separated by commas; a date is `YYYY-MM-DD`. A value that does not fit fails the node, naming row and column. An empty cell is `''` for a string and `null` otherwise.
- A cell that begins with `=`, `+`, `-` or `@` and is not a number is written with a leading `'`, so a spreadsheet does not run it; reading takes it off.
- A node run again after a crash, or by `retry`, does not append or move a second time. Each round of a loop appends.
- A file is at most 10 MB, a `glob` read 25 MB together, a match list 10,000 files.

### Documents

`read` also takes `pdf`, `docx`, `odt`, `xlsx` and `image` (`.png`, `.jpg`, `.gif`, `.webp`), guessed from the name. `write` takes `docx`, `pdf` and `html`, with Markdown as `content`; the result is also an artifact of the run.

```yaml
- { id: invoice, type: file, action: read, path: inbox/invoice.pdf }        # {text, scanned}
- { id: letter, type: file, action: write, path: out/letter.pdf, template: brand/letter.docx, content: "# Claim\n\n{{ md_table(nodes.check.output.fields.lines) }}" }
```

| Read | Gives | Program |
| --- | --- | --- |
| `pdf` | `{text, scanned}` | `pdftotext` |
| `docx`, `odt` | `{text, scanned}` | `pandoc`, else `soffice` |
| `xlsx` | `{sheets: [{name, columns, rows}]}`; in the order of the workbook; the first row names the columns, cells are text | `soffice` |
| `image` | `{path, name, size, type, width, height, text, scanned: true}`; `text` is empty unless scans are read | none, or `tesseract` |

- A scan without text gives `{text: "", scanned: true}`: hand the file to an agent with `attach`, or have it read (below).
- In a prompt, `{{ doc_text(nodes.invoice.output) }}` takes any of these, and mail and tables too, so a flow need not ask what kind of file it was given. Beside it, `attach: ["{{ nodes.invoice.output.scanned ? inputs.path : '' }}"]` hands over a scan.
- Where no converter can read the format (a program is missing, or the sandbox is not usable) the read gives the same, with `reason` (and `sheets: []` for `xlsx`), so one condition covers both. `validate` warns and `doctor` lists what to install.
- `html` is written only with `format: html` (a `.html` path alone takes the content as it is). `template` is a reference document for `docx` and `pdf` and a stylesheet for `html`. Raw HTML and pictures in the Markdown are left out, since the text is often a model's. PDF is made as docx by `pandoc`, then by `soffice`.
- A converter runs in the sandbox without network, on a copy in a folder of its own, with the project read-only, at most 90 s and 20 MB in and out. One that fails gives `converter_failed` with its name and first error line; a write with a missing one fails with `no_converter` and what to install, or with `sandbox_unavailable` where the sandbox is not usable. `openflow doctor` lists what can be read and written.
- Other programs are named in `config.yaml`: `converters: { pdf: [pdftotext, -layout, "{file}", "-"] }`, with the keys `pdf`, `docx`, `odt`, `xlsx`, `write_docx`, `write_html`, `write_pdf`, `image`, `ocr_pages`. `{file}` is the input, `{out}` the file to write, `{outdir}` a folder for programs that name their own, `{template}` the template (an argument that holds it is left out without one). A read program without `{outdir}` prints its result; for `xlsx` that is one sheet as CSV.
- **Scans** are read when `tesseract` is installed, or `converters: { image: [tesseract, "{file}", "-", -l, "{lang}"] }` names a program that prints the text of a picture (`-l` and `{lang}` are both left out without a language). A scanned PDF also needs `pdftoppm`, or `converters.ocr_pages`, which writes one picture for each page into `{outdir}` (`{pages}` is the last page wanted): at most 20 pages, kept in the node's folder of the run as `pages/`, read one after the other. The read then gives `ocr: true` beside `text`; `scanned: true` stays, so a flow can still attach the original or ask a person to check. More pages, or a program that fails, are said in `reason`; a failed one leaves the text empty and the node succeeds. `lang:` on the node (`eng`, `fra`, `deu+eng`; a template works) goes to the program, and `ocr: off` reads nothing. `doctor` says whether scans can be read.

In a flow test a `file` node touches nothing: it gives an empty result of its kind, or `{output}` or `{fail}`; `{run: true}` runs it in a copy of the project.

## Knowledge

Named sources that agents and flows search by words.

```yaml
# .flows/config.yaml
knowledge:
  handbook: { paths: ["docs/**/*.md"] }                                    # files of the project
  answers: { kind: ticket, where: "record.status == 'solved'", fields: [summary, reply] }   # records, and only these fields
  decisions: { runs: decision-record }                                     # what succeeded runs of a flow put out
```

```yaml
- { id: find, type: search, in: [handbook, answers], query: "{{ inputs.message }}", limit: 5 }
- { id: reply, type: agent, prompt: "Answer {{ inputs.message }}", knowledge: [handbook, { source: answers, query: "{{ inputs.message }}", limit: 3 }] }
```

- A source can also be its own file, `.flows/knowledge/<name>.yaml` with the same keys (`paths`, `kind` and `where`, or `runs`), which is what packs bring. A name the config has too means the config's source, and `validate` warns of it.
- The search finds words, not meanings (BM25, with no model and no service): a passage that says the same in other words is not found. Case and accents are ignored, and simple endings of English, French, Spanish and German are removed.
- A source is cut in passages, Markdown by heading, long ones between paragraphs. A passage has an address: `docs/x.md#heading`, a record id, or a run id. A source of records reads every field and the body unless `fields` names some (`body` is one of the names): name them when records hold people's names or addresses, since passages go to the model. The title is always read.
- A `search` node gives `[{address, source, title, text, score}]`, the best first: 5 unless `limit` says more, and at most `max_chars` of text when given.
- An agent with `knowledge:` gets, for each entry, the best passages in its prompt under `## Knowledge`, marked as data and not instructions, each with its address: 5 and 4,000 characters unless `limit` and `max_chars` say otherwise. Without `query` the node's prompt is the question.
- `cited(nodes.reply.output.text, nodes.find.output)` lists the addresses a text names that were not given: paths, run ids, ids in `[brackets]`, and bare record ids with the prefix of a passage given.
- The index is kept in `.flows/state/knowledge/` and brought up to date before each search, by file time, size and content (records by their hash). 2,000 Markdown files of 4 KB are first read in about a second, and searched after that in under one.
- `paths` follow the rules of `file` nodes: nothing outside the project, `.git`, `.flows` or `secrets.env`, and no links. A file over 2 MB or one that is not text is left out.
- `openflow search --in <source> <words>` shows what a flow would find (`--limit`, `--json`); without words it brings the index up to date and counts what it holds, and `--rebuild` starts it over.
- In a flow test a `search` node gives an empty list, or `{output}`; `{run: true}` searches the copy of the project.
