# Records

What outlives a run: kinds, records, their history, import and export, personal data. Part of the [reference](../FLOWS.md).

A record is something that outlives a run: a ticket, an invoice, a candidate, a decision. A kind says what it holds; the file name is the kind name (not `check`).

```yaml
# .flows/kinds/invoice.yaml
version: 1
title: Invoices
prefix: INV
statuses: [ { id: received }, { id: approved }, { id: paid, done: true }, { id: refused, done: true } ]
fields:
  supplier: { type: string, required: true }
  amount: { type: number }
  due: { type: string }
  order: { type: link, kind: order }          # many: true for a list of ids
```

A field is declared like an input, or is a `link` (with a `title` if you like). `''` in a link, a number, a yes/no, a date or an enum field is an empty field, in a node, an import and the page; a text keeps `''`. In a node, `''` there, written or given by a template, empties the field; a template that gives nothing (`null`) still leaves it as it is. `id`, `kind`, `title`, `status`, `body`, `created_at`, `updated_at`, `updated_by`, `fields` and `hash` are taken. A new record gets the first status. With `title_field: name`, a record without a `title` takes that field. `deadline: true` on a field with `format: date` or `datetime` says that an open record should not pass that day: the page then shows it as late. A `datetime` one is late from its time on, and may also hold a plain date, as records made before it had a time do: that one is due when its day is over. `openflow validate` checks kinds, with line numbers.

A record is `.flows/records/<kind>/<id>.md`: front matter with `title`, `status`, `created_at`, `updated_at`, `updated_by` and `fields`, then the body in Markdown. Ids are `INV-1`, `INV-2`: the next free number. A change edits only what changed, so key order, comments and the body stay as they were. Links are checked when written, and a record that others link to cannot be deleted. A file edited by hand that no longer fits its kind is listed as a problem with its line and is never repaired in silence; the others are still read. A flow does not get such a record from `get` or `find`. Symbolic links are not followed.

A field may say `personal: true`, and a kind how long its records are kept: see [Personal data](#personal-data).

Only the host writes them: through a `record` node, or through the `record` gesture of a command or of the web page. With no host running, a command writes by itself under the same lock. A gesture's `base` is the hash the person saw; when the file differs it is refused with `conflict`, saying what is there now, and nothing is written. `updated_by` is the run id, or `owner`.

```yaml
- { id: save, type: record, action: create, kind: invoice, fields: { title: "{{ item.supplier }}", supplier: "{{ item.supplier }}", amount: "{{ item.amount }}" } }
- { id: late, type: record, action: find, kind: invoice, where: "record.status == 'approved' && record.amount > 100", sort: due, limit: 50 }
- { id: pay, type: record, action: update, kind: invoice, record: "{{ inputs.invoice }}", fields: { status: paid } }
```

| `action` | Keys | Output |
| --- | --- | --- |
| `create` | `fields`, `body`, `key`, `where` | the record; with `key` also `created` |
| `update` | `record`, `fields`, `body`, `add` | the record; `fields` are merged, a written `null` removes one, a template that gives nothing changes nothing |
| `get` | `record`, `required` | the record, or `null` when there is none (an empty id too); with `required: true` a missing one fails with `unknown_record` |
| `find` | `where`, `sort`, `limit` (100) | a list |
| `delete` | `record` | `{id, deleted}` |
| `note` | `record`, `text` | the record; the text is added to its history |
| `duplicates`, `merge`, `ignore` | `limit`; `record`, `with` | see [One person in two records](#one-person-in-two-records) |

`add: { quantity: -3 }` puts an amount on number fields in one step under the record lock, so two lines or two runs that change the same record both count. An empty field counts as 0 and an empty amount changes nothing. One run, node and item adds once: not again after a crash or a retry.

`min` and `max` on a `number` field (of a kind, of a question, of a run input) are checked where a value is written or answered: `create`, `update`, `add`, `record set`, import and the page. A write outside fails with `out_of_range` and writes nothing; `add` also names the record, what the field holds and what was asked, and the node's `on: failure` edge takes it. The record in the node's output has the new value. A record that was already outside (edited by hand, or the limit came later) stays readable, `records check` warns about it, and its other fields can be changed.

```yaml
fields:
  quantity: { type: number, min: 0 }
```

### An amount in the currency of its record

```yaml
fields:
  amount: { type: number, format: money, unit: EUR, unit_from: currency }
  currency: { type: string }
```

`unit_from` on a number field names a text field of the same kind that says the unit; `unit` stands where that is empty. Each record is then shown in its own currency, and totals (figures screens, tables, boards) give one amount for each: `€100.00 and US$100.00`. `usd` counts as USD and `€` as EUR. The bars of a figures screen show one unit, the field's own where a record has it, else the most used, and say how many records are in others. `validate` warns about a money field beside a field named `currency` when `unit_from` is missing. In a flow, `totals()` does the same.

### A share of another record

```yaml
# .flows/kinds/booking.yaml
statuses: [booked, waiting, cancelled]
fields:
  sitting: { type: link, kind: sitting }     # sitting has `places: { type: number }`
  party: { type: number, share_of: { link: sitting, field: places, except: [waiting, cancelled] } }
```

The `party` of all bookings of one sitting, those with a status in `except` left out, never passes the `places` of that sitting. It is checked where a record is written (`create`, `update`, `add`, `record set`, import, the page), under the same lock, so two runs cannot both take the last place; a write past it fails with `out_of_range`, names what is left and writes nothing. A change that lowers or leaves what a record takes is always allowed, also when the total is over; leaving an `except` status takes it again. A linked record without the number sets no limit, and `places` may be lowered below what is taken: then nothing more fits. A record without the link takes no share. `merge` is never refused for it, since both were taken: it says what is over. A record of the kind that cannot be read, or whose share is not a number, stops further takes until it is put right. `link` names a link field (not `many`) of the kind, `field` a number field of the linked kind.

`create` with `key: <field>` (one that `fields` gives, or `title`) looks for a record with the same value, text compared without case or surrounding space. When there is one it is updated as `update` does, with every other field given (a `status` among them too), and `created` is false; the key field stays as written there. Else one is made and `created` is true. An empty key fails the node. When several records have it the oldest is updated and the node's log names the others.

With `where` (with `key` only; an expression as for `find`), only the records that fit are looked at, so that a repeat joins the record that is still open and leaves one that is over as it is. When none fits, a new one is made. The look-up and the write are under one lock, so two runs at the same moment make one record.

```yaml
- { id: alert, type: record, action: create, kind: incident, key: about, where: "record.status != 'closed'", fields: { title: "{{ inputs.text }}", about: "{{ gist(inputs.text) }}" } }
```

A node run again after a crash or by `retry` takes the record it made or joined before, also when that record no longer fits `where`. A join is kept for this as a `joined` line of the record's history, which is not shown.

`record` is the id of the record (`id` names the node). `title` and `status` are set among `fields`. `create` makes one record per run, node and item: the file's `source` keeps them with the visit. A node that runs again after a crash returns the same record. A node run again by `retry` updates the record it made before with the new values (what the node does not give, such as a status a person set, stays), found by its item index. A loop edge of the flow is different: each round it sends the work back, `create` makes a new record. A subflow run again for the same node of its parent (a retry) updates what it made before: the record's `source` keeps the calls that led there as `via`. A loop edge of the parent makes new ones. A value that does not fit fails the node without retrying. `where` sees `record.id|title|status|body|created_at|updated_at` and each field as `record.<name>`, and under `for_each` also `item`. `sort` is a name, or `-name` for the other way round; records without the value come last.

### Records that come round

```yaml
# .flows/kinds/rent.yaml
fields:
  starts: { type: string, format: date }
  every: { type: string, enum: [week, month, "3 months", year] }
  ends: { type: string, format: date }
repeat: { from: starts, every: every, until: ends }     # until is optional
```

`repeat` names the fields that hold the first date, the rhythm (`day`, `week`, `2 weeks`, `month`, `3 months`, `year`) and an optional last day. Another rhythm is refused when the record is written. Dates are worked out when read and never stored. A month without that day uses its last day, and the next goes back to the day of the first date (31 January, 28 February, 31 March). Without a rhythm there is the first date only, without a first date none.

A `records` calendar screen whose `date_field` is `repeat.from` has one row for each date in the weeks of `?month=` (else the current month), at most 500, each with `occurrence: "2026-03-01"`. The calendar address has one event for each date from a month back to a year ahead. See also the functions `occurrences` and `next_occurrence`, and the `occurrence` trigger.

### Notes and history

`.flows/records/<kind>/<id>.log.jsonl` is the history of a record, in git beside it. It is only appended to, one JSON line per entry: `{at, by, type, changes?, text?}`, where `type` is `created`, `changed`, `note` or `joined` (see `create` with `where`), `by` is the run id, the id of a person or `owner`, and `changes` is `{<field, title, status or body>: [before, after]}`. A value over 200 characters is cut (a list keeps whole items and ends in `…`), and the body is only named. The entry is written after the record, so a crash can lose an entry and never a change. Writing the same values again adds nothing. A line that cannot be read is skipped with a warning (`records check`, `record log`, the page of the record). A log that is a link or larger than 10 MB is neither read nor written. A record without a log, or changed by hand, still shows from its front matter when it was made and last changed. Deleting a record deletes its history; an id is used again only when both files are gone.

A note is Markdown of at most 10,000 characters. It does not touch the record file, takes no `base` and never conflicts: the `record` gesture with `action: note`, `kind`, `id` and `text`, `openflow record note <id> "text"`, or a node:

```yaml
- { id: say, type: record, action: note, kind: invoice, record: "{{ inputs.invoice }}", text: "Reminder sent for {{ inputs.invoice }}." }
```

A node writes its note once for a run, node and item (the entry keeps them as `source`): not again when the same visit is run again after a crash, nor with the same text when the run is retried. Each round of a loop writes its own.

`openflow kinds` (a field with a `format` shows it, `money EUR`, in place of its type), `records [kind]` (`--where`, `--sort`, `--limit`, `--json`), `records check` (files that do not fit and broken links, exit 1; and as a warning a `share_of` that is over, after a file was edited by hand or records were merged), `record <id>`, `record new <kind> name=value...`, `record set <id> name=value... [--status s]`, `record delete <id>`, `record note <id> "text"`, `record log <id>` (`--json`; newest first). `name=` clears a field; `--body` or `--body-file` writes the text; `--base <hash>` (printed by `record <id>`) refuses the change if the record moved on. `search <words>` looks through records and through run ids, flows and titles (`search --in` is under [Knowledge](files.md#knowledge)).

A kind is made and changed on the page, under Records. `GET /api/flow/kinds/:name` gives the file with its `hash`, how many records hold each status and field, and which flows and domains use those names. `POST .../validate` takes a `source` and says what is wrong with it, also what it would break elsewhere. `PUT` saves it with `base_hash` (left out for a new kind; `409 kind_changed` when the file moved on) and `moves: {statuses: {old: new}, fields: {old: new}}`: records with an old name get the new one, each with a line in its history. Flows and domains are not changed. The prefix stays while there are records.

`GET /api/flow/kinds`, `GET /api/flow/records?kind=&where=&q=&sort=&limit=` (without bodies, 1000 unless `limit` says more; with neither `sort` nor `limit` those are the newest of the kind, with `view=board` the newest 100 of each status, and with `view=calendar&date=<field>&month=YYYY-MM` those of the weeks shown: `cut` then says which, and `counts` has all of them by status) and `GET /api/flow/records/:id` (with what links to it, the runs that wrote it, and `history`: the newest 100 entries of `history_total`, newest first). Changes are the `record` gesture on `POST /api/flow/gesture`; moving a card is an `update` with a new `status`.

### Import and export

`openflow records import <file.csv|file.json> --kind <kind>` reads a list, shows what would be created, changed or refused row by row, and writes. `openflow records export [kind] [--where expr] [--format csv|json]` prints one (CSV needs a kind; JSON without one gives every record).

- A column is the field with its name or `title`, else what `--map "Supplier name=supplier"` says (`--map "Notes="` leaves it out). `id`, `title`, `status` and `body` are columns too; the others that are no field are named and left out. CSV is read as for a `file` node, cells by the field's type (a list of links as `INV-1, INV-2`). JSON is a list of maps, with its values as they are.
- `--key <field>` (or `title`, `id`) changes the record that has the same value instead of making one, so an import can be repeated. With `--key id` an empty id makes a new record. Without `--key` every row is created. An empty cell changes nothing; a JSON `null` clears the field. When no column is the title, a new record takes it from the first plain text field a column gives.
- While any row is refused (a value that does not fit, a missing required field or link, a key twice) nothing is written; `--skip-invalid` writes the others. `--dry-run` only shows. At most 5,000 rows. A refused row shows the title that could be read, and messages call a field by its `title`, else its key.
- Export then import with `--key` changes nothing. Cells that a spreadsheet would run as formulas are written with a leading `'`.
- The page does it in two steps: `POST /api/flow/records/import` `{kind, format: csv|json, text, map?, key?, skip_invalid?}` answers `{columns, rows, token}`; the same with `confirm: <token>` writes and adds `done`. `409 import_changed` when the plan is no longer the one shown.

## Personal data

`personal: true` on a field of a kind, an input or a field of a question marks what is about a person:

```yaml
# .flows/kinds/candidate.yaml
version: 1
prefix: CAN
title_field: name              # a title taken from a personal field is personal too
keep_for: 180d                 # past this a record is listed, never removed by itself
after: status                  # since it got a status that is done; or updated (default), or a date field
statuses: [ { id: applied }, { id: rejected, done: true } ]
fields:
  name:  { type: string, personal: true }
  email: { type: string, format: email, personal: true }
```

- `personal: [title, body]` on a kind, beside `keep_for`, says the same of every record's title and body, such as a title that is a name. They are treated as personal fields everywhere: a knowledge source shows the id for the title and leaves the body out unless `fields` names `title` or `body`, digests and notifications replace them (a body line by line, lines of 20 characters and more), exports mark the columns, evaluation cases leave them out and the calendar shows the id.
- A knowledge source over records leaves personal fields out unless its `fields` names them, and shows the id for a personal title. Notifications and digests replace personal values with `(personal)`, in titles and in the first line of a question; so do knowledge sources over runs.
- `eval add` (and the gesture `eval_add {run, node, eval?, omit?}`) leaves personal inputs out of the case (a required one gets a made-up value) and replaces personal values elsewhere; `--keep name` leaves one in, `--omit name` leaves out another input or node. The answer names what the case holds. What a model wrote about a person in other words is not found: read the case. `GET /api/flow/runs/:run/case/:node?eval=&omit=a,b` gives what the gesture would write, with nothing written.
- `records export` marks the columns as `email (personal)`; an import reads past the mark. JSON is not marked.
- `openflow records due-to-delete` lists what is past `keep_for`, the digest says how many, and `records purge` shows what forgetting each would touch and asks. `runs: { keep: 90d }` in the config (or `keep_days: 90`) says how long finished runs are kept. A run that waits is never removed.

`openflow records forget <id> [--cases] [--cancel]` searches for the id, the title and the personal values the record has or had (whole words; booleans, `enum` choices and values under 3 characters are not searched, and it says so), lists all it would touch and what it can not reach, and asks (`--yes`). It refuses while a run that holds one of them is not finished; with `--cancel` (`cancel: true` in the gesture) those runs are cancelled first, and the plan names them (`cancels`).

Records that link to it are listed, and only lose the link. With `--linked` (`linked: true` in the gesture, `?linked=1` on the plan) those that are about it alone are forgotten in the same plan (`also`): their values are searched for too. One of the same kind (a person whose manager is forgotten) and one whose list of links names others as well stay, without the link. Only direct links are followed. For a record others were merged into, their ids and what they held are searched for too.

Some values do not say who is meant, and empty and clean nothing by themselves: a title that is not marked personal and holds no personal value (such as "Refund"), a value under 4 characters, and a value that 3 or more other records of the kind hold too. A run or file found by those alone is listed under "may mention it" (`may`) and left alone; the record id always counts.

Then:

- each such run, with the runs it started, becomes a stub: the same events with only ids, times, choices, models and money, chained anew, so `verify` passes and `stats` and the day's spending do not change. Inputs, outputs, prompts, logs, files and answers are gone, and with them the run's title, its `one_at_a_time` value, saved mail attachments, the conversations of `chat` nodes and the proposals;
- files of the project that such a run gave to an agent are named as to be looked at, since a scan or a PDF can not be searched; `.eml` files are read decoded;
- evaluation cases that hold the person are named in the plan (`cases`) and stay: the files are in git. They are taken out only with `--cases` (`cases: true` in the gesture), or a yes to the second question; a file left without a case is removed;
- a key of a `poll` that holds the person is replaced by its hash, so the item is not taken again;
- saved `state` and `once` keys that hold a value are dropped (a later run may take that item again), matching indexes, waiting gestures, evaluation results and lines of the service log are removed, and links to the record are cleared;
- the record and its history go last, so a forget that was interrupted is run again. `.flows/records/forgotten.jsonl` keeps the id, when and by whom; the id is not given again.

Other records and files of the project that mention the person are listed and left as they are. Out of reach: git history, worktrees, backups, what was sent outside, and what the provider keeps. A running host does the removal; else the command does, under the lock.

On the page: `GET /api/flow/privacy` gives `{due}`, each record past its time with `why`; `GET /api/flow/records/:id/forget` the plan (everything it would touch, `unreachable`, `blocked` when a run still holds it) with its hash `plan`; `GET /api/flow/privacy/about?q=` what `about` finds. The gesture `forget {id, plan, linked?}` takes that hash and is refused with `plan_changed` when what it would touch is no longer what was shown. `records forget` does the same; `purge` asks once for its whole list.

`openflow records about <text>` lists the records, runs and files that hold a name or an address, naming apart the knowledge files (what a source with `paths` reads, and the indexes) and the evaluation cases and results; `--out file.json` writes the records with their history and what the runs say, for the person who asks.

Openflow ships four kinds that several packs share: `contact`, `project`, `milestone` and `task`. A pack that needs one brings it along, and from then on it is the project's; PACKS.md lists what each holds.

A person can be one record that others link to. `contact` is the kind for it; the property, support, sales, events and finance packs have an optional `person` field that links to it.

### One person in two records

`openflow records duplicates [kind]` lists pairs with the same email, phone number or name (accents, case, punctuation and word order aside). Without a kind it looks through the kinds that have a `name` field. It changes nothing. A pair is an offer: a family shares a phone, a company an address, two people a name.

`records duplicates --ignore <a> <b>` says that two are not the same. `.flows/records/ignored.jsonl` keeps their ids and the hashes of their two files, no value of either; the pair is not listed again until one of the two records changes. A record is then paired with the next oldest that has the value. The page finds these pairs as `ignored` beside `pairs`, and says it with the gesture `{type: distinct, a, b}`.

A flow does the same with a `record` node: `duplicates` (with `limit`) gives `[{keep, gone, same}]`; `merge` with `record` (kept) and `with` joins them, `ignore` says they are two. Both follow ids that were merged meanwhile, so a pair already joined answers `merged: false` or `ignored: false`. When one of the two was joined with a third since the question, `merge` joins nothing and answers `merged: false, changed: true`: nobody saw that pair. A `merge` counts as a deletion for `on_due`. The `contacts` pack asks about each pair once a month: join, not the same, later.

#### Who a new record is about

`like: true` on a link field of a kind, or on an input with `kind`, offers the records that match what is being written. `record new` lists them after writing and prints the command that links one; nothing is linked without it. The page asks `GET /api/flow/records/like?kind=contact&email=&phone=&name=`, which answers `{matches: [{id, title, same, label}]}`. The values of a new record are its `email` (or `format: email`) field, its `phone`, and the first of `name`, `contact`, `customer`, `tenant`, `reported_by`.

`matches(kind, {email, phone, name})` in an expression gives the same list, at most 10, best first: an email counts more than a phone, a phone more than a name, and records whose status is done come after the others. The three may also be given one after another: `matches('contact', inputs.email, '', inputs.name)`. It reads the records as they are when the node runs; keep what it found in a `set` node. The mail and message intakes of `support`, `sales` and `property` show who was found in their question, and link the one a person enters there.

`openflow records merge <keep> <gone> [--yes]` shows, field by field, what each holds and what stays: the kept record wins and an empty field of it is filled. It also lists the records whose links are turned to the kept one. Then it asks. The history of `<gone>` moves to `<keep>`, with what is not kept in it (a text that is dropped becomes a note), and `.flows/records/merged.jsonl` keeps the two ids: the old one still leads to the record, in `record <id>`, in a `record` node, and in a link written with it (which is stored as the new id). The old id cannot be deleted or forgotten, and is not given again. A node run again after its record was merged away writes to the record it went into, and makes no new one. Records of two kinds are not merged. A plan that changed since it was shown is refused; a merge that was stopped halfway is run again. The page reads `GET /api/flow/records/duplicates?kind=` and `GET /api/flow/records/<keep>/merge?with=<gone>`, and sends the `merge` gesture `{keep, gone, plan}`.
