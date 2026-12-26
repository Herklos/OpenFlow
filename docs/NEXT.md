# Step 4 of the roadmap, first half: documents, messages and personal data (0.18, built)

The contract that 0.18 was built from. The next one is described in `docs/ROADMAP.md` and replaces this file when work on it starts. `docs/FLOWS.md` is the reference: when a part is built its section goes there, and where the two differ, FLOWS.md wins. The contract of 0.17 is in the history of this file. Trying real models, macOS and OpenFlow building itself (parts A to C of the roadmap) wait for sign-ins and a daily cap; nothing here needs them.

Every key is optional, a flow without it behaves as before, and a journal of 0.17 still folds. No new dependency. Everything is tested without a paid model and without the network.

## What using 0.17.1 showed

A project with all 26 packs (115 flows) and 3,000 runs was used by hand, and its host was killed in the middle of a run.

| Seen | Consequence | Part |
| --- | --- | --- |
| Validate takes 0.7 s, `runs` 0.5 s, `digest` 1.2 s, every page route under 0.25 s | Fast enough: the speed part of the roadmap is dropped | |
| `file` with `action: read` on a PDF succeeds and gives the raw bytes as text | An invoice reaches the model as noise, paid for | D |
| An agent can not be given a photo, a scan or a file | Receipts, screenshots, plans and signed papers can not be read | D |
| A result is text in a record | A letter, a quote or a report is copied by hand into a document | D |
| Nothing starts a flow when a message arrives, except an outside webhook | Support, bookings, applications and pitches begin with mail | E |
| Two runs for one customer can go on at once | Both answer | E |
| Due dates count weekends | "Reply in 2 days" is late on a Sunday | E |
| A person can not be forgotten: their data is in the record, its history, runs, answers and the knowledge index | Hiring, tenants, members and customers can not be kept lawfully | F |
| After a crash each item of a fan-out asks its own question | Ten times the same answer | G |
| `record new candidate name="Ann"` is refused without saying that the title is `title` | First try fails | G |
| Rules can be read on the page and not changed | | G |

The shell of an opencode agent is already confined when the plugin and the sandbox are there, so the isolation part of the roadmap is reduced to a review (part H).

## D. Documents

- **Reading.** `file` `read` takes `format: pdf|docx|xlsx|odt|image|eml|ics` as well, guessed from the name. A text format that finds bytes that are not text fails with `not_text` and says what to do. PDF, office files and spreadsheets go through a converter: `converters: { pdf: [pdftotext, -layout, "{file}", "-"] }` in the config, with defaults for the programs found on the machine (`pdftotext`, `pandoc`, `soffice`). They run in the sandbox without network, with a time and size limit. `openflow doctor` lists what can be read and what to install. An `xlsx` gives sheets as tables. A scan without text gives `{text: "", scanned: true}`, so a flow can hand it to an agent.
- **Attachments.** `attach: ["{{ inputs.photo }}"]` on an agent, a chat turn and a judge: files of the project, or artifacts of an earlier step, sent with the prompt. opencode takes them as `files` with a `data:` or `file:` address; a command provider gets `{files}`; a provider that can not take them fails validation. A model whose catalog entry has no image input is refused before the call. At most 10 files and 20 MB. The prompt says that what a file holds is data.
- **Writing.** `file` `write` takes `format: docx|pdf|html` with Markdown as `content` and an optional `template` (a reference document for docx, a stylesheet for HTML). The result is also an artifact of the run.
- **Tables in a question.** A field of `type: table` with `columns` lets a person correct rows an agent read. In the terminal it is edited as CSV in `$EDITOR` or given with `--field lines=@file.csv`. The value is a list of maps, checked like a CSV read.

## E. Messages, calendars and time

- **`eml` and `ics`.** `read` of an `.eml` gives `{from, to, cc, subject, date, message_id, in_reply_to, text, html?, attachments: [{name, type, size, path}]}`, with the attachments saved with the run. `.ics` gives a list of events. `write` with `format: ics` takes `[{title, start, end?, all_day?, location?, description?, id}]`.
- **`poll` trigger.** `{ type: poll, every: 5m, connection: mail, tool: search, arguments: {...}, items: "result.messages", key: "item.id", when: "...", inputs: { id: "{{ item.id }}" } }`, or `get:` with a path on an `http` connection. Only a reading tool. Items already seen are kept (keys only, the newest 5,000); the first poll only notes what is there, unless `backlog: true`. At most `max` runs a poll (20). A failing poll waits longer each time and is said in `needs` after three.
- **Recipes** in `docs/CONNECT.md`: mail and calendar over MCP servers, with the config, the test command and what each can write. Nothing is claimed to work that was not tried; what could not be tried says so.
- **Calendar address.** `GET /calendar/<domain>.ics?key=` lists the dates of records with `deadline` or a calendar screen, read-only, with a key of its own that can be changed.
- **`one_at_a_time: "{{ inputs.customer }}"`** on a flow: a run whose value equals that of a run still going waits for it, or with `else: skip` is not started. Shown as queued with the reason.
- **Working days.** `calendar: { days: [mon-fri], holidays: [2026-12-25], hours: "09:00-18:00" }` in the config. `add_workdays(date, n)`, `workdays_between(a, b)`, `is_workday(date)`, and durations in `due` and `remind` such as `2wd`.

## F. Personal data

- `personal: true` on a field of a kind, an input, or a question's field. Such values are left out of knowledge sources and evaluation cases unless named, are hidden in notifications and digests, and are marked in exports.
- `keep_for: 180d` with `after: status|updated|<date field>` on a kind. `openflow records due-to-delete` lists what is past it; the digest says how many. Nothing is deleted without a person: `openflow records purge` shows the list and asks.
- `openflow records forget <id>`: shows what it would touch, then removes the record, its history, the runs that hold it (inputs, outputs, prompts, logs, answers) and the knowledge index entries, and leaves a line that says when, by whom and which id, without the content. A run is replaced by a sealed stub whose journal still verifies. It says plainly what it can not reach: git history, backups, what was sent outside, and the provider.
- `openflow records about <text>` finds every place that holds a name or an address, and exports it for the person who asks.
- `runs: { keep: 90d }` prunes by age as well as by count.

## G. Small things that cost time

- `openflow decide <run> <node> rerun --all` answers every item that asks the same; the page has the same through `all: true` on the gesture.
- `record new` and `set` with an unknown name suggest the nearest, and say that the title is `title`.
- `GET/POST /api/flow/rules` with `base` changes `.flows/rules.yaml`, comments kept. A rule that needs `allow_writes` is refused from the page.
- Gesture `eval_add {run, node, eval?, omit?}`; personal fields are left out, and the answer names what the case holds.
- An agent that a subflow runs again does not create a second record: the parent's node and visit go into the child's record source.

## H. Review

A reviewer who did not write it reads the parts of 0.17 that touch the outside or the disk: the gateway, connections, file paths, import, config and rule routes, the service, backup and restore. Each finding has a test that failed first.

## K. More fields

Health practice administration, public services, agriculture, logistics, translation, film and game production, architecture and construction, insurance claims. The rules are those of `docs/PACKS.md`. The packs use documents, attachments and `personal` where the work has them, and the packs of 0.16 and 0.17 are brought up to it: finance (PDF and photos), people, property, community and support (personal data, retention), hospitality and events (calendar).

## Who builds what

| Part | Branch | Own folders | Shared files touched |
| --- | --- | --- | --- |
| D | `next-docs` | `src/flow/files/convert/`, `src/flow/attach/`, `src/flow/files/table/` | `files/{parse,run,content}.ts`, `run/exec/agent.ts`, `providers/*`, `def/spec.ts` |
| E | `next-mail` | `src/flow/files/{mail,calendar}/`, `src/flow/host/poll/`, `src/flow/calendar/` | `def/auto/*`, `def/functions`, `host/triggers`, `run/scheduler.ts` |
| F, G | `next-privacy` | `src/flow/privacy/`, `src/flow/rules/` | `records/kinds.ts`, `host/prune.ts`, `web/{writes,contract}.ts` |
| H | `next-review` | tests | what a finding needs, no new features |
| K | `next-fields` | `templates/packs/` | none |
| Web | `web-next` | `apps/openflow/`, `src/flow/web/kinds.ts` | `web/contract.ts` |
