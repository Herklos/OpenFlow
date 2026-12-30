# OpenFlow: flows, runs and the engine

A flow is a graph. Its nodes run agents, scripts, people or other flows; its edges decide what comes next. One instance runs any number of flows at once. Definitions and history are plain files in the repository, under `.flows/`. The shapes are in `src/flow/types.ts`.

## Files

| Path | Content | In git |
| --- | --- | --- |
| `.flows/config.yaml` | providers, named models, model families, limits, sandbox, connections, secret names, other repositories, people | yes |
| `.flows/secrets.env` | secret values, see Connections | no |
| `.flows/flows/<name>.yaml` | one flow per file; the file name is the flow name | yes |
| `.flows/domains/<name>.yaml` | a group of flows and its screens | yes |
| `.flows/kinds/<kind>.yaml` | what a record of a kind holds, see Records | yes |
| `.flows/records/<kind>/<id>.md` | one record | yes |
| `.flows/records/<kind>/<id>.log.jsonl` | its notes and changes | yes |
| `.flows/prompts/`, `.flows/scripts/`, `.flows/skills/<name>/SKILL.md` | what nodes refer to | yes |
| `.flows/roles/<name>.md` | a role an agent or chat node takes, see Roles | yes |
| `.flows/.gitattributes` | written by `init`: the history of records merges as a union (`records/**/*.log.jsonl merge=union`) | yes |
| `.flows/tests/<flow>.yaml` | the test cases of a flow, see Testing a flow | yes |
| `.flows/rules.yaml` | rules that answer questions, see Rules that answer | yes |
| `.flows/packs.lock` | the installed packs and the hash of each of their files, see Packs | yes |
| `.flows/runs/<run-id>/events.ndjson` | hash-chained journal of one run, the source of truth | no |
| `.flows/runs/<run-id>/nodes/<node>/<visit>[.<index>]/` | `prompt.md` (the role and `system` text first, when there is one), `output.json`, `log.txt` | no |
| `.flows/inbox/` | gestures waiting for the host | no |
| `.flows/state/` | what triggers have seen, what notifications and digests were sent, the service log, and what flows keep (`state/flows/<flow>.json`) | no |
| `.flows/.lock` | the one process that runs flows | no |

A run id is `r-<yyyymmdd>-<hhmmss>-<4 hex>`. A run pins the definition it started with (in its `run_created` event), so editing a flow never changes a run in progress. Prompt files, script files and skills are read when the node starts.

## A flow

```yaml
version: 1
title: Fix a bug
inputs:
  issue: { type: string, required: true }
nodes:
  build:
    type: agent
    provider: opencode
    model: xai/grok-4.7
    skills: [build]
    isolation: worktree
    prompt: |
      Fix this bug: {{ inputs.issue }}
      {{ nodes.review.output.notes }}
  test:
    type: script
    run: npm test
    worktree_of: build
  review:
    type: agent
    model: openai/gpt-6.2-sol
    independent_of: build
    worktree_of: build
    prompt_file: review.md
    output: { type: object, required: [verdict], properties: { verdict: { type: string, enum: [accept, reject] }, notes: { type: string } } }
  ask: { type: human, prompt: "Review rejected this three times: {{ nodes.review.output.notes }}" }
  approve: { type: human, prompt: "Merge {{ nodes.build.worktree.branch }}?" }
edges:
  - build -> test
  - test -> review
  - { from: test, to: build, on: failure, loop: { max: 3 } }
  - { from: review, to: approve, when: "output.verdict == 'accept'" }
  - { from: review, to: build, when: "output.verdict == 'reject'", loop: { max: 3 } }
  - { from: review, to: ask, on: exhausted }
```

Authoring shorthands, normalized by the parser: `nodes` may be a map (key = id) or a list with `id`; an edge may be `a -> b` or `a -> b -> c`; `loop: 3` means `{max: 3}` (the map also takes `renew`); durations are `500ms`, `30s`, `5m`, `2h`, `1d` in keys without the `_ms` suffix (`timeout`, `duration`, `every`, `retry.delay`); `retry: 2` means two more attempts; `for_each: "<expr>"` means `{items, max_parallel: 4}`; `prompt_file` and `system_file` name a file under `.flows/prompts/` and are inlined at load; `independent_of` may be a string; human `options` may be a list of strings; a run input, a human field or a kind's field may be just its type (`q: string` is `q: { type: string }`); `defaults: {agent: {...}, script: {...}}` fills missing node keys. Unknown keys are errors with a "did you mean" hint.

Every problem carries the `line` and `column` of its key in the YAML file (of the nearest parent for a missing key) and is printed as `file:line:column: error: path: message`.

Validation errors: no `version: 1`, no nodes, duplicate or invalid ids (`[a-z][a-z0-9_-]*`), edges to unknown nodes, a cycle made only of non-loop edges, a loop edge whose target is not an ancestor of its source, no start node, `run` and `file` together or neither, unknown provider, unknown skill, unknown subflow or a subflow cycle, expressions that do not parse, references to unknown inputs or nodes, `independent_of` and `worktree_of` naming a missing node or one without a worktree. Unreachable nodes are a warning, and so is a read of an output field that the source node cannot have, going by its `output` schema or, without one, by what its type returns.

Defaults: `concurrency: 4`, `retry: {max: 0, delay: 1s, backoff: 2}`, script `shell: sh` and `sandbox: true` (a script that needs credentials or must write `.flows/` sets `sandbox: false`), `output_as: json` when `output` is given. A script with `sandbox: true` fails with `sandbox_unavailable` on a machine without bubblewrap or Seatbelt; the message says what to install and that `sandbox: false` opts out, and `init` and `doctor` warn about it. On Linux a sandboxed command has a `/proc` of its own and sees only its own processes, where the machine allows that (some containers do not): there it can use a sandbox itself, and as root it cannot read the environment of other programs.

A script finds the project in `OPENFLOW_ROOT`, its run and node in `OPENFLOW_RUN` and `OPENFLOW_NODE`, the run inputs as JSON in the file `OPENFLOW_INPUTS`, and the running CLI in `OPENFLOW_CLI` (`node "$OPENFLOW_CLI" validate`).

`budget: { cost_usd, tokens }` on a flow limits what one run of it may spend, and `max_cost_usd` on an agent or chat node what one attempt may; see Budgets. `one_at_a_time` keeps two runs for the same thing apart; see One at a time. An agent node takes `access: read`, `access: none` or `access: { files }`; see Read-only agents, Agents without tools and Agents that read named files. `effort` sets how long its model may think.

## How values look

Run inputs, `fields` of a human node, and the `output` schema of an agent or script node (at any depth) take `title` (the label), `format` and `unit`. Screens, forms and the terminal use them. They reach `RunState`, `HumanRequest.fields` and the API as written.

```yaml
inputs:
  due:     { type: string, title: Due date, format: date }
  budget:  { type: number, format: money, unit: EUR }
  regions: { type: json, format: list, items: [eu, us, apac] }
```

| `format` | Type | Meaning |
| --- | --- | --- |
| `multiline`, `markdown`, `code`, `diff` | `string` | long text, and how it is set |
| `date`, `datetime`, `email`, `url` | `string` | checked, see below |
| `duration` | `number` | seconds |
| `money` | `number` | `unit` is a currency code of three capital letters |
| `percent` | `number` | 0 to 100 |
| `list` | input `json`, output `array` | several entries; `items` of an input lists the choices offered, without it the person types them |

`unit` is otherwise a word after the number (kg, pages). An unknown format, one that does not suit the type, and `items` without `format: list` are errors. Table columns, board card values and `documents` screens take looks too.

`kind: <kind>` on a run input or a human field (with `type: string`) means the value is the id of a record of that kind: `candidate: { type: string, title: Candidate, kind: candidate, when: "record.status == 'interview'", required: true }`. The page then offers a list to pick from, the record's page offers the flows that take it, and a value that names no record is refused when a run starts (also from a subflow or a webhook) or a question is answered. `when`, over `record` and `inputs.<name>` (the other inputs; in a human field the run's inputs), limits what is offered. A person who starts a run or answers, from the command line or the page, with a record it leaves out is refused with `record_not_offered`; triggers, agents, rules, flow tests and flows that call flows are not held to it, so a flow that may be started by those still checks the status itself. A kind that does not load is named as such by the flow that uses it. `GET /api/flow/records?where=…&inputs=<JSON of the values chosen>` applies it; while an input it reads is not chosen, everything of the kind is offered. In `openflow test` a case without `records` may name any id.

An empty string given to an optional number, `date`, `datetime` or `kind` run input counts as not given (its default applies). A format does not change which values are valid, with one rule: a `date` (`YYYY-MM-DD`, a real day), `datetime` (ISO 8601 such as `2026-03-01T14:30`, a zone is optional), `email` or `url` (`http` or `https`) given as a run input (also by a subflow node or a trigger), a default, an `enum` value or a human field must be written as one. An optional value may be empty. `items` are suggestions and are not enforced. An agent's output is checked for `date`, `datetime`, `email` and `url` with its schema (an optional field may be empty), so the model is asked again before a record refuses the value; script, `tool` and `http` outputs are not. In the output contract put in an agent's prompt, `format` and `unit` are turned into words in `description` (`due` above would read `YYYY-MM-DD`), so the schema stays plain JSON Schema.

## Named models

`models:` in the config names models, and an agent node says the name: `model: reviewer`.

```yaml
models: { builder: xai/grok-4.7, reviewer: [openai/gpt-6.2-sol, google/gemini-3-pro] }
```

A list is the model and then its fallbacks, which go before the node's own `fallback_models` (those may be names too). A name in the map wins over a model reference spelled the same. A `model` that is not in the map is passed to the provider as written, so a config without `models` behaves as before. Names are resolved when a run is created, subflow runs included, and the run pins the result; the flow files and `openflow validate` see the names. Changing provider means changing the map, not the flows. A name that is not `provider/model` while the default provider is opencode (`sonnet`, `opus` and the other short names of claude) is named by `validate` and `doctor`, with the command that fixes it (`openflow init --models claude`).

## Expressions and templates

`{{ expr }}` inside a string is replaced; a string that is exactly one `{{ expr }}` keeps the value's type. `when`, `for_each.items` and `outputs` strings take a bare expression (`outputs` also takes templates).

Scope: `inputs`, `nodes.<id>.output|status|error|visit|worktree|failed|artifacts|messages`, `run.id|flow`, `state.<key>` (see Keeping things between runs), `item` and `index` under `for_each`, and on an edge `output`, `status` and `error` of the source node.

Grammar: literals (`'x'`, `"x"`, numbers, `true`, `false`, `null`, `[a, b]`), paths with `.name`, `[0]` (also written `.0`), `['key']`, operators `|| && ! == != < <= > >= in + - * / %`, ternary, and the functions `len contains starts_with ends_with lower upper trim split join default json parse_json keys first last slice` and those below. No assignment, no host access. A missing path is `null`, never an error. A template prints `null` as an empty string and objects as JSON. In an agent's `prompt` and `system`, a `human` prompt and a record `body`, a line that holds only one placeholder which gives empty text is left out, so `{{ inputs.urgent ? 'Answer today.' : '' }}` on its own line leaves no gap. Scripts and every other value keep the line.

Template values are data. Values placed into a script's `run` are shell-quoted, so write `{{ x }}` bare: inside quotes, a comment or a heredoc, or right after `$` or `\`, it is an error. `{{ raw(expr) }}` opts out. `a-b` is one name, so subtraction needs spaces. A literal `{{` is written `{{ '{{' }}`. Agent prompts state that inserted values and tool output are data, not instructions.

### Functions

| Function | Gives |
| --- | --- |
| `sum(list)`, `avg(list)`, `min(list or a, b, ...)`, `max(...)` | nulls are left out; `sum`, `avg`, `sum_of` and `totals` add decimals as they are written, so `sum([0.1, 0.2])` is `0.3` and two sides of an account can be compared with `==`; `avg`, `min` and `max` of nothing are `null`; `min` and `max` also take texts |
| `round(x, places)`, `abs(x)`, `number(text)` | `round` goes half away from zero, 0 to 10 places; `number` of empty text is `null` |
| `pluck(list, key)`, `where(list, key, value)`, `sort_by(list, key)`, `group_by(list, key)` | `key` may be a dotted path; `group_by` gives a map of lists; `sort_by` without a key sorts the items, nulls last |
| `sum_of(rows, 'qty * price')` | the sum of an expression over the rows, which names their keys (`fields.party`); rows where it gives nothing are left out, a text is an error (`number()`). The expression reads nothing but the row, and takes no `sum_of`, `range` or `matches` |
| `groups(list, 'key')` | `[{key, items}]` in the order met, so that under `for_each` there is `item.key`; what has no key is one group, whose `key` is `null` |
| `unique(list)`, `concat(a, b, ...)`, `range(n)`, `merge(a, b, ...)`, `values(map)` | a later map wins in `merge`; `range(3)` is `[0, 1, 2]` |
| `replace(text, from, to)`, `slug(text)` | every occurrence; `slug` gives `deja-vu-again` |
| `or(a, b, ...)` | the first that is not `null`, empty text or an empty list |
| `difference(a, b)`, `count(list, key, value)` | the items of `a` that are not in `b`; how many items have that value |
| `md_table(rows)`, `md_table(rows, columns)` | a list of maps as a Markdown table, for a document |
| `is_workday(d)`, `add_workdays(d, n)`, `workdays_between(a, b)` | by `calendar:` of the config (else Monday to Friday); `add_workdays` keeps the time of day, and `workdays_between` counts after `a` up to `b`, so it undoes it |
| `money(x, 'EUR')` | `1,234.50 EUR`, with the currency's decimals; `null` for a missing amount |
| `doc_text(output)`, `doc_text(output, 'words for a scan')` | what a `file` node read, whatever the format, as text for a prompt: the text of a document, a mail with its headers, a table in Markdown, a page with its front matter, the files of a `glob` under their paths. A scan nobody read gives `See the attached file.`, or the words given |
| `totals(list, 'fields.amount', 'fields.currency', 'EUR')` | the sum in each currency, as `[{currency, amount, count}]`: amounts in two currencies are never added together. The last word is the currency of an item that names none. `lines(totals(...), '{amount:money currency}')` writes them |
| `xml(x)` | a value to put inside XML, with `&`, `<`, `>` and quotes written as XML wants them |
| `lines(list, 'text with {name}')` | one line of text per item: `{name}` is a key of the item (a dotted path), `{.}` the item, `{price:money EUR}` an amount (`{price:money currency}` takes the code from a key), `{due:date}` a day as `5 Mar 2026`, `{starts:time}` as `5 Mar 2026, 14:30` (a day without a time has none), `{name:xml}` a value inside XML, `{name|none}` what to write for an empty one |
| `cited(text, passages)` | the addresses a text names that are not among the passages, see Knowledge |
| `matches(kind, {email, phone, name})` | the records that may be about that person, see One person in two records |
| `today()`, `now()`, `date(x)`, `is_date(x)` | `2026-03-05`, `2026-03-05T09:00:00+01:00`, the day of a date or datetime, and whether text is one (check what an agent gives before a date field takes it) |
| `day(d)`, `day(d, 'fr')` | a day for people: `30 November 2026`, or in that language; `null` for a missing date |
| `at_zone(d, 'Asia/Tokyo')` | the same moment as the clock shows it there, with its offset: `2026-03-05T17:00:00+09:00`. `format_date` and `day` read it back in the flow's zone, so print Tokyo's clock with `slice(at_zone(d, 'Asia/Tokyo'), 11, 16)` |
| `occurrences(record, from, to)`, `next_occurrence(record, after)` | the dates of a record whose kind has `repeat:` (see Records): those from `from` to `to`, at most 500, and the first on a later day than `after`, or `null` |
| `add_days(d, n)`, `add_months(d, n)`, `days_between(a, b)`, `format_date(d, pattern)` | calendar days; `add_months` gives the last day of a shorter month (31 January and 1 is 28 February); a datetime keeps its time of day across daylight saving. Pattern: `yyyy yy MMMM MMM MM M EEEE EEE dd d HH H mm ss`, text in `[brackets]` as written |

A readable date is `day(d)`, or `format_date(d, 'd MMM yyyy')` for another shape. A list is at most 10,000 items. A value a function cannot use fails with a message naming the function; a missing list is empty and a missing date gives `null`. Dates are `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, with seconds and a zone if wanted, and are days of the flow's time zone (see Time zones). `now()` and `today()` are read once when a node starts and journaled with it, so a replay gives the same values. An unknown function or a wrong number of arguments is a validation error.

### Time zones

`timezone: Europe/Paris` in `config.yaml`, and in a domain file for its flows. The domain wins, then the config, then the zone of the machine. A called flow with no domain of its own keeps the caller's zone, and a flow in two domains with different zones uses the first by name (`validate` warns). A run keeps the zone it started with. An unknown zone is an error that names the nearest.

It is the zone of `today()`, `now()`, `day()`, `format_date` and the other date functions, of a datetime written without a zone (also in the calendar address, which gives the right moment), of cron schedules, working hours, `due`, `wait.until` and domain screens. The midnight of daily caps, `quiet` and the `at` of a digest go by the config's alone. `GET /api/flow/config` and the domain payload give `timezone`.

When the clocks change, a time of day that does not exist is the one as long after the jump (02:30 becomes 03:30), and of a time that comes twice the first is meant: a schedule runs once. A cron that names every hour keeps running every real hour.

## Keeping things between runs

```yaml
- { id: mark, type: set, values: { last_seen: "{{ now() }}" }, save: [last_seen] }
```

`save` keeps those keys of the node's output when it succeeds, in `.flows/state/flows/<flow>.json`; later runs read them as `state.last_seen` (`null` when unset). A run reads the file when it starts and keeps that view, also after a retry; what it saves itself is seen by the next run. `save` cannot go with `for_each`.

`for_each: { items, when: "item.open" }` runs the node only for the items for which `when` (over `item` and `index`) is true: another is skipped, its output null at its place, and an item that `needs` it does not wait for it. `once` is different:

`for_each: { items, once: "item.id" }` leaves out the items whose value an earlier run of this flow already finished, so a schedule that polls a list handles each entry one time. Only items that succeeded count, and equal values count once. Up to 5,000 values per node are kept, the oldest dropped. Two runs that are at work at the same moment can both take a new item. Delete the file to start over.

## Waiting for a time or a person

`wait` takes `duration`, or `until`: a date or datetime, as written or from a template (`"{{ add_days(today(), 3) }}"`). A plain date means its start. A time already past goes on at once.

### Waiting for something outside

With `for`, the run goes on when something has happened: a customer answered, an invoice was paid, a build ended.

```yaml
paid:                       # a record comes to fit
  type: wait
  for: { record: { kind: invoice, id: "{{ inputs.invoice }}", when: record.status == 'paid' } }
  up_to: 14d
build:                      # a service says so
  type: wait
  for: { check: { connection: ci, get: "/runs/{{ inputs.run }}", every: 1m, when: result.status == 'completed' } }
answer:                     # a file is there
  type: wait
  for: { files: { paths: "inbox/*.eml", when: inputs.message_id in file.data.references } }
```

| `for` | Keys | `when` sees, beside the names of the flow |
| --- | --- | --- |
| `record` | `kind`, and `id`, `when` or both. Without `id` it takes the first record that fits, so `when: record.ref == inputs.ref` finds one by a key | `record` |
| `check` | `connection` with `get`, `query`, or with `tool`, `arguments`, `effect: read`, as a poll trigger; `every` (default 1m, at least 1s); `when` | `result`, the answer |
| `files` | `paths` (a glob or a list; templates allowed), `when` | `file.path`, `file.name`, `file.data`: what a `file` node would read in it, `null` for a PDF, a Word file or a picture |

The output is `{arrived: true, record}`, `{arrived: true, result}` or `{arrived: true, file}`. `up_to` is a duration (`3d`, `2wd`) or a date; when it has passed the run goes on with `arrived: false` and `null`. Branch on it: `{ from: paid, to: remind, when: "!output.arrived" }`. Without `up_to` it waits for as long as it takes. (`timeout` makes the step fail instead.)

- What is there already counts, also what came while no host ran: a run whose `up_to` passed meanwhile is looked at once more before it goes on without it.
- A host looks once a second at records and files, and asks a service every `every`. The run holds no place, and a restart does not start the wait again. A paused run goes on waiting.
- A service that does not answer is asked again, less and less often, at most 10 minutes apart. From the third failure, and at once for a mistake that will not go away by itself, `status` and the page say so.
- Something that calls OpenFlow, such as a payment service, starts a flow with a `webhook` trigger. Let that flow change a record, and the waiting run sees it, whichever came first. The same goes for an alert that is resolved, and for a mail that a flow reads and files.
- `openflow run` stays for 5 minutes, then leaves the wait to `openflow up`. `openflow test` takes it as arrived: `{output: {arrived: false}}` tries the other way. A dry run takes the record or the file as it is now.

A `human` node also takes:

| Key | Meaning |
| --- | --- |
| `assignee`, `except` | who is asked, and who may not answer; see More than one person |
| `due` | a duration from the question (`2d`, or `2wd` in working days) or a date, as written or from a template (`"{{ item.urgent ? '4h' : '2d' }}"`); a plain date is due when that day is over |
| `remind` | a duration (`4h`, `1wd`) or a date; sends one more `needs` notification with `reminder: true` |
| `on_due` | the option taken by itself when `due` passes, with `by: due` and the fields' defaults. Without it the question stays open and is shown as late |
| `phone` | `false` keeps the question at the desk: a paired phone is told only that one waits, and in which step (see Answering from a phone) |

A field's `default` may be a template, rendered when the question is asked, so the person edits a proposed value instead of typing it again: `amount: { type: number, default: "{{ nodes.read.output.amount }}" }`. A value that does not fit the field (wrong type, format or `enum`), is empty or cannot be computed is left out, and the question still opens. `on_due` does not accept a templated default as filling a `required` field.

An option may have `when`, an expression read when the question is asked (with `item` and `index` under `for_each`): `{ id: pay, when: nodes.read.output.amount < 1000 }`. One whose `when` is false is not offered, to a person, to `on_due` (the question then stays open and is shown as late) or to a flow test. With none left the node fails with `no_options`.

An option may also have `requires: [field, ...]`, such as `{ id: reject, requires: [reason] }`: choosing it needs those fields filled in (empty text and an empty list do not count), otherwise the answer is refused and nothing is journaled. The option in the question carries `requires`, so a page can show it. An `on_due` option that requires a field needs a default written out for it.

Working days are set once for the project:

```yaml
# .flows/config.yaml
calendar: { days: [mon-fri], holidays: [2026-12-25], hours: "09:00-18:00" }
timezone: Europe/Paris   # see Time zones
```

All three are optional. `2wd` after a moment is the same time of day two working days on; a moment outside working days or `hours` counts from the next opening, so what is asked on a Saturday is not late on a Sunday. A run keeps the calendar it started with.

Dates act while `openflow up` (or a command following the run) is at work, and survive a restart: what became due meanwhile happens once at the next start. An answer and a due date cannot both count; a late answer is told which option the date took. `on_due` may not lead, before the next question without its own `on_due`, to a script that commits, merges or pushes, a writing `http` or `tool` node, a record deletion, or a subflow that does one of these: validation refuses it.

A field of `type: table` with `columns` (names, or a map of name to type, as for CSV, or to `{type, title, format, unit, enum, required}`) lets a person correct rows an agent read: `lines: { type: table, columns: { item: string, qty: number }, default: "{{ nodes.read.output.lines }}" }`. Its value is a list of maps, checked like a CSV read; keys of the default's rows that are no column are dropped, in an answer they are refused. An unanswered table is `[]`, so a `for_each` over it needs no guard. It is for the fields of a question only. `needs` lists the rows; `decide` takes `--field lines=@rows.csv` (or a JSON list), and a question asked while `run` follows opens the rows as CSV in `$VISUAL` or `$EDITOR`.

### More than one person

OpenFlow has one owner until the config names people. From then on a question says who may answer it, and each answer is kept in a person's name.

```yaml
# .flows/config.yaml
people:
  ana: { name: Ana Ruiz, groups: [finance], login: ana }
  ben: { name: Ben Okoro, groups: [finance, managers], manage: true }
```

```yaml
approve:
  type: human
  prompt: Pay {{ inputs.invoice }}?
  assignee: finance            # a person, a group, or several with commas
  except: "{{ run.by }}"       # who started the run does not approve it
  options:
    - { id: pay, approvals: 2 }   # takes two different people
    - reject                      # one is enough
```

- `assignee` holds an id, a name or a group, in capitals or not; also from a template. Only those may then answer, or speak in a `chat`. A name that nobody in `people` has lets nobody in, and `validate` says so where it can read it. When that leaves nobody, or `except` takes out the only one asked, those with `manage: true` may answer, unless `except` names them too. An `assignee` that turns out empty asks anyone.
- `except` keeps people out. `run.by` is the id of the person who started the run (or the run that called it), and null when a trigger did, or when it is not known who. A field such as `{{ inputs.submitted_by }}` does the same for what came in as a record.
- With `approvals: 2` the first yes leaves the question open and shows who gave it. It counts for the values that were approved: when the next person changes a field, the approvals start again from theirs. One answer that needs no more people ends the question at once. The output has `approvals: [{by, at, note}]` beside `by`, the last of them. A rule, a due date and the owner agent cannot give such an answer.
- Several people are told of a question by its notification, which names the `assignee`.

**Signing in.** `openflow people` lists the people and says who you are. On the command line you are the person whose `login` is your account on the machine, or the one whose key is in `OPENFLOW_KEY`. `openflow people key ben` makes a key and prints it once, with the address that opens the page as Ben: `http://127.0.0.1:<port>/#t=<key>`. Making another ends the last one, and so does `--remove`. The address that `openflow up` prints belongs to whoever started it.

On the page everybody who signs in sees everything, starts runs, changes records and answers their own questions. Changing flows, kinds, domains, settings and rules, installing packs, running evaluations, and merging or forgetting records take `manage: true`. The page shows who has already said yes, and why you may not answer.

The page listens on this computer only. From another one, reach it through a tunnel such as `ssh -L 4400:127.0.0.1:4400 <computer>`, with the same port on both sides (`web: { port: 4400 }`).

This keeps people who use the page and their own account apart. It does not stop somebody who can write the files of the project: they can change `config.yaml` or put an answer into `.flows/inbox/`. A phone is paired with the project and not with a person, so it is not given these questions.

### Files beside a question

`show: ["{{ inputs.path }}", "{{ nodes.draft.artifacts }}", offers/terms.pdf]` on a `human` node names what to look at while deciding, at most 12 entries. An entry gives a file or a list of them, found as for `attach`: a file of the project, or one that this run or a run that called it keeps; an empty one gives nothing. The question carries `shown: [{name, path, type, size, sha256}]`, with `kept: true` for a kept file. A file that is missing, or is off limits, gives `{name, path, missing: true}` (with `why` for the latter) and the question is asked all the same. At most 50 files are listed (`shown_more` counts the rest), and one over 25 MB has no hash. The terminal prompt, `needs` and `openflow show <run> <node> [--index n]` list them with where they are and their size, and say which changed since the question.

`uncertain` names the `fields` that may have been read wrong: a list of names, or a template giving one name or a list, such as `"{{ nodes.read.output.uncertain }}"` when the agent that read a scan gives them. The question carries `uncertain: [name]` and the page marks them. A name that a template gives and no field has is left out; one written in the file is an error. It does not change what is asked for: use `requires` on an option for a value it cannot do without.

On the page, `GET /api/flow/runs/:run/shown/:node/:n?index=` serves `shown[n]` of the question that waits, or of the last one; a file is named by its number only. PNG, JPEG, GIF, WebP, PDF and plain text are given inline; everything else, SVG and HTML among it, as a download. The answer is `nosniff`, `sandbox; default-src 'none'` and not cached, 25 MB at most. When the bytes are not those of the hash it has `X-Changed: 1`, and `shown[n].changed` is true in `needs`. Notifications carry the number of files only, as `files`: a path made from a `personal` input goes nowhere else.

### Rules that answer

```yaml
# .flows/rules.yaml
- { flow: invoice-intake, node: approve, when: "nodes.read.output.amount < 50 && inputs.known", choose: approve, max_per_day: 20 }
```

A running host answers a waiting question of a `human` node with the first rule of its `flow` and `node` that matches, in the order of the file; never an interrupted or a tool request, and not in a paused run. `when` is read as the node reads an edge (`item` and `index` under `for_each`); left out, it matches. The answer takes the fields' defaults only, so a rule does not answer when the chosen option needs more. It is journaled `by: rule` with the rule's `name` (else `<flow>/<node>`, then `#2`), nobody is notified of the question, and a person who answers afterwards is told the rule was first. `max_per_day` counts from local midnight in the journals, so it holds across restarts.

A rule whose choice leads, before the next question without its own `on_due`, to anything `on_due` may not reach (see above), to a script outside the sandbox or to a connection with `write: allow`, in this flow or in the flow that called it, answers nothing unless it says `allow_writes: true`; `validate` names these. A rule with an error, or whose `when` fails, answers nothing: `validate` and the host's log say so.

`openflow rules` lists them with today's count, `rules try` shows what each would answer of the waiting questions and answers none, `rules log [--days n] [--json]` lists what they answered. `GET /api/flow/rules?days=` gives `{base, rules, problems, answers}`, the same as both. `POST /api/flow/rules` `{base, rules}` saves the whole list in order, comments kept: a rule sent with its `at` stays in place, one without is new, one left out goes. A new or changed rule whose choice needs `allow_writes` is refused (`needs_allow_writes`): write it by hand.

## Conversations: the `chat` node

A person and an agent talk until the person ends it.

```yaml
- id: interview
  type: chat
  prompt: "Find out what {{ inputs.name }} needs. Ask one question at a time."
  opens: agent            # who speaks first: agent (default) or person
  output: { type: object, required: [summary], properties: { summary: { type: string } } }
  options: [ { id: done, label: This is right }, { id: drop, label: Drop it } ]   # default: done
  max_turns: 40
```

`prompt` is the instructions of the agent, not a message to the person. The node also takes what an agent node does to choose and run a model (`provider`, `model`, `fallback_models`, `agent`, `system`, `skills`, `env`, `access`, `worktree_of`, `retry`, `timeout` and `idle_timeout` per reply, `for_each`), and `assignee`, `due` and `remind` of a human node, counted from the first question. It has no `on_due`, `independent_of` or `isolation`, and its options take no `when`, `requires` or `approvals`.

- While it is the person's turn the node waits like a `human` node: it is listed in `needs`, its question is the agent's last reply, and the run holds no place. A notification goes out for the first turn, for a failed turn, for a result to confirm and for the reminder, not for every reply.
- The person answers with `say`, or ends with one of `options` (`decide`). What is said while the agent replies is kept and answered in the next turn, all of it at once. An option can not be chosen while the agent is at work.
- With `output`, the agent writes it from the conversation after the choice. The person sees it and confirms with a choice, or says what to change and the talk goes on.
- The node's output is `{choice, turns, ...output}`; `turns` counts the agent's replies. `nodes.<id>.messages` is the conversation as `{by, text, at}` (one list per item under `for_each`). A loop that starts the node again starts a new conversation.
- Each reply is an attempt: caps, budgets, suspended providers, retries and interruption apply as for an agent node. A turn that still fails after its retries does not fail the run: the error is shown, and `say` or `retry <run>` tries again.
- After `max_turns` replies nothing more can be said and the person chooses.
- The provider's session is continued and told the new messages only. When it can not be continued (lost, or a command without `{session}`), the whole conversation is replayed into a new one from the journal. What a person writes is never read as a template.
- A chat in a subflow is answered from the parent run, as its questions are; an item of a fan-out is named by `--index`.
- A chat takes `connections`, `max_tool_calls` and `knowledge` as an agent node does. A write that is asked for in the middle of a reply is its own question; what is said meanwhile waits for the next turn.
- `GET /api/flow/runs/:run/nodes/:node/messages?index=` gives `{messages: [{n, by, who?, at, text}], turn: agent|person, turns, max_turns, draft?}`.
## Roles

A role says once who an agent is, for every step that needs one: `.flows/roles/<name>.md`, settings between two `---` lines, then the standing instructions.

```markdown
---
title: Editor
extends: writer            # one other role; this one wins, and its text comes first
model: writer
skills: [draft]
access: read
---
Cut what is not needed. Keep the author's words.
```

```yaml
- { id: edit, type: agent, role: editor, prompt: "Edit {{ nodes.draft.output.text }}" }
```

The keys are `title`, `extends`, `model`, `fallback_models`, `skills`, `access`, `connections`, `isolation` and `env`. An agent or chat node names a role with `role:` (also under `defaults`). What the node says wins over the role, and the role over `defaults`; `env` is joined name by name, and a node with a `model` of its own does not take the role's `fallback_models`. A chat takes no `isolation`, and neither does a node with `worktree_of`. The body goes before the node's `system`, as written: it is not a template. A run pins what the role said with its definition, so editing a role changes no run in progress.

`validate` reports an unknown role (with the nearest name), roles that extend each other in a circle, and a skill or connection a role names that is not there; a model name that is not one is a warning. `openflow roles` lists the roles and the steps that use them, `openflow roles <name>` shows one. `GET /api/flow/roles` gives `{roles: [{name, title, model?, skills, connections, used_by: [{flow, node}], problems}]}`. A pack can bring roles; before it is added it says which connections they hand out.

## Proposals

Several attempts at one `agent` step, of which one goes on.

```yaml
- id: title
  type: agent
  prompt: "Propose a title for {{ inputs.text }}"
  proposals:
    count: 3                       # 2 to 8; left out, one per model
    models: [writer, xai/grok-4.7] # taken in turn; left out, the node's model
    pick: judge                    # judge, person or first_valid
    judge: { role: editor, prompt: "Which one is clearest?" }
```

- `judge`: an agent sees the proposals as `Proposal A`, `B`, ..., in an order drawn for the run and with no model named, and answers which and why. `judge` takes `role`, `model`, `fallback_models`, `system`, `prompt` and `skills`.
- `person`: a question with one option per proposal (`decide <run> <node> B`, the note is the reason).
- `first_valid`: the first, by letter, that passes `check`, an expression over `output`. The node fails when none does.
- The node's output is the picked one. `nodes.<id>.proposals` lists `{id, model, output, picked, why}`. `status` shows them, and `log <run> <node> --index <n>` what one of them did.
- When all that are left give the same output, the first is taken without asking anyone, and `why` says so (not with `isolation: worktree`, where what was changed can differ).
- In the question a person reads each proposal under its own heading, a line per field.
- A proposal that fails after its `retry` is left out; with one left nothing is asked, with none the node fails.
- Each proposal and the judge is an attempt of its own: they count against `concurrency`, caps and budgets, and after a restart only those not done are made again.
- With `isolation: worktree` each works in its own, the judge or person also sees what each changed, and the worktrees and branches of those not picked are deleted. When a loop sends the node round again, the new proposals start from the picked branch as committed.
- Without `isolation: worktree` they share one folder: use it for proposals that answer, not for ones that change files.
- Not with `for_each`, `session: continue` or a connection with `write: allow`.
- `GET /api/flow/runs/:run/nodes/:node/proposals` gives `{proposals: [{id, output?, model?, picked?, why?, error?}]}`; `model` is left out until one is picked.

## How a run moves

1. Nodes with no incoming forward edge start. A forward edge is any edge without `loop`.
2. When a node finishes, each outgoing edge resolves. `on: success` (default), `failure`, `always`; then `when`. The edge becomes `taken` or `not_taken`.
3. `join: all` (default): the node starts when every forward incoming edge is resolved and at least one is taken. When all resolved and none is taken it is `skipped`, and its outgoing edges resolve to `not_taken`. `join: any`: it starts on the first taken edge and ignores later ones.
4. A taken loop edge resets its target and every node reachable from the target by forward edges to `pending`, together with the edges leaving them, cancels work still running among them, and starts the target again with `visit + 1`. The last outputs stay readable by templates until they are replaced. Outputs of nodes outside that region are untouched. At most one loop edge is taken per finish; it wins over forward edges of the same finish.
   A `max` counts for the whole run: an outer loop does not reset an inner one.
5. A loop edge that would exceed `max` is not taken; `on: exhausted` edges of that node resolve instead. With no such edge the run fails with `loop_exhausted`. When the loop does not exhaust, `exhausted` edges are `not_taken`.
6. A node that fails, after its retries, with no taken `failure` or `always` edge (loop included) fails the run; other running nodes are cancelled.
7. The run succeeds when nothing is running, waiting or startable. When a node ran and none of its edges was taken because a `when` did not hold, the end of the run says so in a `note` (the last node that ran and the edges not taken), shown by `run` and `status`.

While a run is paused, a node with no attempt at work has `held: {why: paused, since}` and status `waiting`, so nothing shows it as running; `status` prints `held`, and a run summary lists such steps in `held`. An attempt already at work goes on and stays `running`.

`max_runs` in the config limits the top-level runs that are at work: a later one stays `queued` until a slot is free, and `openflow run` says `queued: 4 of 4 runs are active`. A run holds no slot while it is `waiting` (every active node waits for a person or a timer) or paused. When it moves again it does not queue a second time, so the number at work can exceed `max_runs` until runs end or wait. `max_executions` still bounds the scripts and agents running at once.

A step that is due and does not start says why: the journal gets `node_held` and the node has `held: {why, for?, since}` until its next attempt starts. `why` is `slots` (`max_executions`), `flow_slots` (`concurrency` of the flow), `cap` (a daily cap has no room beside the attempts at work; `for` is the level, such as `flow:build`) or `provider` (suspended; `for` names it). A node says each reason once in a visit, however many items wait. `run` prints it and `status` adds it to the node's line; it is not something a person is asked. A run that waits for a place under `max_runs` has the same on the run, `held: {why: runs}`.

Retries use `delay_ms * backoff^(n-1)`. A timeout is a failure with code `timeout`. Status `waiting` on a run means every active node is waiting for a person, a timer or something outside.

`for_each` runs items with `max_parallel`; one failed item fails the node once the others end. Messages name an item by its index, as `--index` takes it, and by its `key` or value in short form: `item 2 (report.csv)`. `nodes.<id>.failed` holds that as `name`. The per-item outputs are journaled, so a restart does not repeat finished items.

`for_each: { items, max_parallel, on_error: continue|stop, key, needs }`. With `on_error: stop`, no further item starts after one has failed (its retries used up); items already running finish. `key` and `needs` go together: expressions over `item` (and `index`) giving an item's name and the list of names it waits for. They are read once, when the node starts, and journaled. An item starts when everything it needs succeeded, in parallel with others where it can, and is skipped when one of them failed or was skipped. An unknown need, a repeated key or a cycle fails the node with `invalid_items` before anything runs. Skipped items are counted in `items.skipped` when the node ends, and the output holds `null` for them.

`loop: { max, renew: true }`: taking the edge sets back to zero the counts of the other loop edges that leave nodes in its region, so work sent back gets its rounds again. Its own count stays, and edges that also say `renew` keep theirs, so a run still ends.

`allow_failed: true` (with `on_error: continue`) lets the node succeed although items failed: the output holds `null` in their places, and `nodes.<id>.failed` lists them as `{index, error}` (empty when all succeeded).

### Retry

`retry <run> [node]` (also the web page) starts an ended run again from the failed node, keeping the outputs above it. A `for_each` node that did not finish every item keeps those that succeeded and runs the rest; `retry --all` runs every item again. A kept item is the same one: the same `key`, or without one the same value; with `needs`, only when what it needs is kept too, and in its own worktree only at its old index. `node_started` says what was kept (`kept: {visit, items: [[new, old]]}`). A node that had finished every item (a failed one it was allowed to have is not finished) runs all of them again, and so does work a loop sends back. The `retry:` of a node repeats only the failed items anyway. With `once`, what this run finished is kept, not left out.

A retried run does not create a second record: see Records. It does send an `http` or `tool` write a second time, so when the run already sent a write that would run again (also in a subflow of a node that runs again; of one that goes on where it stopped, only what comes after), `retry` lists each one and does nothing: the command takes `--yes`, and the `retry` gesture is refused with `resends_writes` unless it has `resend: true` (the web API answers 409 with the list in `writes`). Writes made by scripts and agents cannot be seen and are not listed. A run keeps the flow, the prompts and the models it was started with, and so does its retry: when they have changed since, `retry` says so.

A called flow that failed or was cancelled goes on where it stopped, as if its own run were retried: the steps it had finished are kept and paid for once, and so are those of the flows it calls. `child_started` then names the same run again, with `onward: true`. It starts again from its first step with `--all`, when a step before the `flow` node runs again, when the item of a `for_each` is another one, and when the called flow, its prompts or its models have changed since: the one who mended it wants the new one. The command says which of the two happens.

### Worktrees

`isolation: worktree` gives an agent or script node a git worktree and a branch of its own, `flow/<run>/<node>`, started from `base_branch` of the config or the current branch. It lies outside the project, in `<project>-flows` beside it or in `worktrees_dir`, and is kept when the run ends. `worktree` says more, and is asking for one by itself. Its values are templates:

```yaml
# .flows/config.yaml:  repositories: { site: { path: ../site, base_branch: main } }   # or  site: ../site
fix:    { type: agent, worktree: { from: "{{ inputs.branch }}" }, prompt: "..." }               # a new branch that starts there
follow: { type: agent, worktree: { branch: "{{ inputs.branch }}" }, prompt: "..." }             # that branch itself
page:   { type: script, worktree: { repository: site, from: main }, run: npm test }             # in another repository
merge:  { type: script, cwd: "{{ nodes.page.worktree.checkout }}", run: "git merge {{ nodes.page.worktree.branch }}" }
```

- `from` takes a branch, a tag or a commit; `branch` only a branch. A name that only a remote has is found there (`origin/topic` for `topic`) when one remote has it. Nothing is fetched: a script can do that first.
- With `branch`, commits go on that branch, so it cannot be checked out elsewhere, the project's own checkout included, and one run works on it at a time: a second one fails with `worktree_failed`, which `retry` tries again. Its worktree is taken over by later runs, unless an earlier one left changes it did not commit. It is never deleted with the branch.
- `repository` is a name under `repositories:`; a path from the project folder, or one with `~/`. The worktree goes beside that repository. `openflow doctor` checks each. An agent there gets the skills, connections and knowledge of this project, but the opencode settings of the other one.
- An optional input that is empty counts as not said for `repository` and `from`.
- Other nodes read `nodes.<id>.worktree`: `path`, `branch`, `base` (what to compare or merge with) and, with a repository, `repository` and `checkout` (the folder of its main checkout). `worktree_of: <node>` works in the same one.
- A dry run works on copies of the other repositories. In `openflow test` neither a named branch nor a repository has to exist.

### Silence

`idle_timeout: 10m` on an `agent` or `script` node ends an attempt that has given no output, and no event from its provider, for that long: it fails with `idle` and is retried like any failure.

### Artifacts

`artifacts: ["out/*.pdf"]` on an `agent` or `script` node copies what matches into `.flows/runs/<id>/files/<node>/<visit>[.<item>]/` when an attempt succeeds. Globs are relative to the folder the node works in (its `cwd`, its worktree, else the project) and take templates, whose values match only themselves. Nothing outside that folder is read and links are not followed. A file is at most 20 MB and a run keeps at most 100 MB: past that the node fails with `artifacts`, saying which file. `nodes.<id>.artifacts` lists them as `{name, path, size, type, visit, index?}`; `path` is under the run's folder, so a script reads `.flows/runs/{{ run.id }}/` followed by it. Pruning a run removes its files. Under `for_each` the items work in one folder, so `validate` warns when no part of a path (or of `cwd`) depends on `item` or `index`, unless each item has its own worktree.

`openflow files <run> [--copy dir]` lists the files of a run and its subflows, or copies them to `dir/<node>/[<item>/]<name>`. `GET /api/flow/runs/:id/files/<node>/<name>` (`?index=` picks the item; `<visit>[.<item>]/<name>` also works) serves one, with the token. Only images, plain text and PDF are shown in place; HTML, SVG and everything else is a download, never a page of this origin.

## Budgets

A flow may set `budget: { cost_usd, tokens, day_cost_usd, on_over }`, and the config `limits: { run_cost_usd, run_tokens, day_cost_usd, day_cost_by_provider, unpriced, on_over, warn_at }`. Tokens are input plus output. They are checked before an agent attempt starts and while one works (see below). When a limit is reached the run is paused, `pause` is `{reason: budget, message}`, and `resume` starts a new allowance of the same size: usage counts from the last resume, what attempts still at work have used by then included (for the daily caps below, see there).

A run's usage for this purpose includes every subflow run it started. A flow's `budget` applies to each run of that flow; `run_cost_usd` and `run_tokens` apply to top-level runs, subflows included. A child over its own budget pauses the top run and everything under it. Only providers that report usage can be limited; a command provider reports cost only, through `cost_path`.

### A call at work

opencode says what a call has used after each step of the agent. When that takes a run budget, a run limit or a daily cap over its figure, the attempt is stopped:

- The run pauses (reason `budget`), and the message names the cap, the step and the last thing it did. The attempt ends `failed` with code `over_budget`, its usage and its session. It is not counted as a failure and `retry` does not apply.
- `resume` grants as much again and starts an attempt that goes on in the same session, told that it was interrupted and where. A provider that can not continue a session (a command without `{session}`) starts the step again, and the pause says so before you answer.
- An attempt that let a write leave is stopped too, and `resume` asks (`rerun`, `skip`, `fail`) before anything is made again.
- With several attempts at work under one cap the sum of what they used counts, and the latest started are stopped first, only as many as it takes. One that goes on is checked again at its next step.
- A request that is stopped before its provider says what it used counts at a guess, from its input, its time and the price of the model. `usage.estimated_usd` is the part of `cost_usd` that is a guess. The input of the step before is in the cache by then, so it is priced at the cached price of the model, when the catalog has one and the provider has a cache.
- OpenFlow keeps each request that follows a step back for 50 ms, on the opencode servers it starts, so that a cap the step has passed stops the agent before another request leaves.
- `max_cost_usd` on an `agent` or `chat` node is the same for one attempt of it.
- `limits.on_over: finish` in `config.yaml`, or `on_over: finish` in the `budget` of a flow (which wins for its runs and their subflows), lets a call at work end; the next one is still held. The default is `stop`.
- A provider that tells its usage only at the end (a command) can not be stopped on the way. After a host that died, the next one stops what was over before it died.

### Daily caps

The lowest cap that is reached stops the run.

| Level | Where | Counts |
| --- | --- | --- |
| Everything | `limits.day_cost_usd` in `config.yaml` | every attempt |
| A provider | `limits.day_cost_by_provider.<id>` | attempts on that provider |
| A domain | `budget.day_cost_usd` in the domain's file | its flows, and what they call |
| A flow | `budget.day_cost_usd` in the flow's file | the flow, and what it calls |

- What counts is the cost of the agent attempts that ended since midnight (of the config's `timezone`), those that failed, timed out, were cancelled or died with the host among them, and the subagents they started. (With opencode; a command provider tells its cost only at the end.) A flow in two domains counts in both; a subflow counts once in each level it belongs to. The provider of an attempt is the first part of its `provider/model`; the `claude`, `codex` and `gemini` command providers count as `anthropic`, `openai` and `google`.
- The files on disk are read at each check, not the definition a run pinned, so a change applies at once to runs under way. While a file cannot be read, its last readable caps hold.
- Before an attempt, what running attempts are likely to cost is added (the node's average today, else the model's, else a guess of 200,000 tokens in and 8,000 out at the model's price; what an attempt has used already when that is more): one that would go over waits for them. A paid model with no price and no figure yet runs one at a time. A cap also stops an attempt at work, after the step that takes it over (see "A call at work").
- Over a cap, the run pauses with reason `budget` and names the cap. `resume` grants that level as much again, to that run only. After midnight a run paused by a daily cap goes on by itself (while a host runs); one you paused stays paused.
- A model with no known price (a command provider, or a model the catalog has no price for) is counted as `unknown`, and is said so beside totals; a cost the provider does report is added. Under a cap, `limits.unpriced: ask` (the default) pauses before its first attempt of the day and `resume` lets the model run until midnight; `allow` does not ask. A fallback model that a cap rules out is skipped.
- `openflow limits` shows every level with what was spent today and what is left. `limits set 5 [--domain d | --flow f | --provider p]` and `limits off [...]` edit the file that holds the cap and keep its comments. `doctor` and `up` warn about a paid provider that no cap covers. `openflow test` ignores daily caps.
- Web: `GET /api/flow/limits` gives the same table, each row with the hash of its file as `base`; `PUT /api/flow/limits` takes `{level, name, day_cost_usd|null, base}` and refuses a stale `base` with 409. The table has `on_over` too; `{on_over: stop|finish, base}`, with the `base` of the row `all`, sets it for the project.

### What it will cost

- The cost of a flow is read from its runs that succeeded and ended in the last 30 days, each with its subflows: `{runs, median_usd, high_usd}`, `high_usd` the 90th percentile. There is none under 3 such runs, or when none cost anything. It is said as `about $0.05 a run, up to $0.12 (18 runs)` in `openflow list`, `openflow show <flow>` and before `openflow run` starts; `GET /api/flow/flows` has it as `cost`, and so do the flows offered for a record.
- `forecast_usd` of a level (`openflow limits`, column `by midnight`) is what is spent today plus the larger of two guesses. One is what was spent from this time of day to midnight on average over the last 14 days, from 3 days on which the level spent something; days on which it did not, such as those without a host, are left out. The other is what the runs at work and the schedules still to fire today usually cost at this level (a run at work less what it has spent already); it needs a running host and, for each flow, 3 succeeded runs. With neither there is no forecast.
- A level whose forecast passes its cap is named under the table and in the digest (`over`).
- When `limits.warn_at` (a part of the cap, default `0.8`; `0` turns it off) is spent, a host sends the notification `limit_near`, once a day for each level. It holds nothing back.

## Providers and models

OpenFlow runs opencode, so every provider opencode supports works as `provider/model`. What this machine offers is asked from `opencode serve` (no model is called) and kept, without any key, in `.flows/state/catalog.json`; prices and context sizes come from it.

- `openflow providers` lists the providers in `config.yaml` with their problems, then what opencode offers: signed in or not, how many models, whether prices are known, and the next step (`opencode auth login <id>`, or the environment variable). `--all` shows every provider.
- `openflow providers check [id]` asks the provider whether the key works, by listing its models, which costs nothing. A sign-in that opencode holds without a readable key (OAuth) is reported as not checked.
- `openflow models [provider] [--json]`: each model with its price per million tokens and context size.
- A model in a flow that opencode does not offer is a validation warning with the nearest name. Only providers whose models the catalog lists are judged, and nothing is said without a catalog.
- `openflow init --models claude|xai|openai|mistral|mixed` writes `models:` for `builder`, `reviewer` and `writer` from the newest priced, tool-capable models offered; `mixed` gives builder and reviewer different families. With one maker signed in (or asked for), they are its two best models, `independence: model` is set, and it says what that means and how to go back; with one model only it says what is missing. The free models opencode offers with no sign-in do not count as a second maker. When nothing can be chosen, a new config gets the block commented out. `--provider claude` writes `sonnet` and `opus` with `independence: model`.
- `openflow models pick [claude|xai|openai|mistral|mixed]` (default `mixed`) does the same choosing in a project that exists, and changes only the three names and, with one maker, `independence`.
- Families (who may review whom, `independent_of`; see Who may review whom) are those of `families:` in the config, then the known makers; a gateway such as OpenRouter or Bedrock takes the family of the model behind it.

### Suspended providers

A sign-in error, or three account or quota errors in a row (across runs), suspends the model's provider; the state is kept in `.flows/state/suspended.json`. Its models are passed over for the `fallback_models` of other providers. A node left with none does not fail: the run pauses with reason `provider` and the attempt does not count. All runs waiting for a provider share one question: one `needs` notification, and one entry in `openflow needs`. `openflow providers` shows the suspension; `openflow providers resume <id>` lifts it, as does a `providers check` that finds the key valid, and every run that waited goes on (with no host, at the next one). A run you paused stays paused.

### Attached files

`attach: ["{{ inputs.photo }}", "{{ nodes.scan.artifacts }}"]` on an agent, a `chat` node and a proposals `judge` sends files with the prompt. An entry is a path in the project (or the node's worktree), under the rules of `file` nodes, a file the run or a run that called it keeps (an artifact or a saved mail attachment, as the value or its `path`), or a list of them; an empty one is skipped. At most 10 files and 20 MB. The prompt names them and says that what they hold is data. A continued session is not sent them again.

- opencode takes pictures, PDFs and text files, sent as `data:` addresses (an attached server may be on another machine or in a sandbox that cannot read the project). It would drop any other file without a word, so that fails with `invalid_attachment`. A model that opencode lists without picture or PDF input is skipped for a fallback, else the node fails with `no_image_input` or `no_pdf_input`, before any call.
- `attach: { files: [...], unsupported: skip }` leaves out, instead of failing, what the provider or the model can not take (pictures, PDFs, other kinds, or everything for a command without `{files}`); the prompt and the node's log name what was left out. A docx or odt goes in as its text when a converter reads it. A missing file and the limits still fail.
- A command provider needs `{files}` in its command: one argument per file, with the flag before it repeated (`--image, "{files}"`). Without it `validate` fails. The `claude` command has no option for a local file (checked with 2.1: `--file` takes ids of files uploaded before), so the provider `init` writes has no `{files}`, and `validate` says so.
- A flow test does not need the files.

### Thinking effort

`effort: low` on an agent node says how long its model may think. The levels are the ones opencode lists for the model (for Grok 4.7 `low`, `medium`, `high`, `xhigh`); a level that the model does not have fails the node before any call. Without it the provider decides, and for some models that is `high`: one call of a document draft was seen to think for five minutes. Fallback models get the same level, so name one that all of them have. Command providers ignore it.

## Agents without tools

`access: none` is for an agent whose prompt holds all it needs: a mail to sort, an invoice read by a `file` node, a reply to draft. opencode is told to refuse every action, so the model is sent no tools at all, and the prompt says so. Without it an agent may look around the project first, which costs several calls (with a real model, twelve times as much for one support reply) and can show it the records and runs of other people. It cannot be combined with `connections`, a worktree or `worktree_of`. For a document, a `file` node reads it first and the prompt holds its text, with `attach` for a scan or a PDF without text (the finance pack's `invoice-intake`). Attached files are sent as usual. A command provider keeps its own tools, with the working directory mounted read-only.

## Agents that read named files

```yaml
access: { files: ["data/**", "rates/*.csv", "{{ inputs.path }}"] }
```

The agent gets opencode's read tool for these files of the project (or of the node's worktree) and nothing else: no shell, no edits, no search, no plugin or MCP tool, and never `.flows/secrets.env`. opencode judges a search by the pattern searched for, not by the files it looks in, so `grep` and `glob` are denied and the prompt names what can be read.

- An entry is a path, a glob, or a folder ending in `/**`, relative to the project; it is a template. A placeholder that stands alone may give a path, a list of them or a kept file; inside a glob a value matches only itself. A placeholder that is empty leaves the whole entry out. A path that leaves the project (`..`, an absolute one elsewhere) fails the node.
- The list is worked out when an attempt starts. A file or glob that names nothing is left out, and so is anything reached through a link, also a link inside a listed folder; the node's log says so (`not readable`). With nothing left the agent has no tools, as with `access: none`. A link made while the agent works is not seen.
- A glob does not look into `.flows` or `.git`. A file with `*` or `?` in its name can be read only as part of a folder. More than 500 single files are refused: name their folder, which the agent can read to see the names.
- A command provider cannot be held to a list, and `validate` refuses it. It cannot be combined with `connections` or `isolation: worktree`; `worktree_of` is allowed.

## Read-only agents

With `access: read`, the engine looks at the checkout the node runs in before and after the attempt: the current branch and `HEAD`, and `git status --porcelain=v1 -uall` with a content hash of each file it lists. A difference fails the attempt with `wrote_files`, which is not retried, and names the files. Changes that were already there do not count. Nothing is ever reverted. Outside a git repository the node is refused with `not_read_only`. Files git ignores, the engine's own files under `.flows/`, the log of OpenBoard under `.board/log/`, and anything written elsewhere on the machine are not looked at. The answer of an attempt that failed this way is kept: when you have looked at the change and it does not matter, `openflow retry <run> --accept` takes the answer and goes on, and no model is asked again (not for a `for_each`, proposals or a step with `artifacts`). It works from the parent when the step is in a called flow. As a second line, a sandboxed command provider gets the working directory mounted read-only, and an opencode session is created with edits denied (its shell follows its own permissions).

The check cannot tell who wrote. In a checkout that is not the node's own worktree, a person editing files, another node or another run's merge or saved document during the attempt also fails it; the message says so. A node with its own or a borrowed worktree (`worktree_of`) avoids this.

A gesture waits as a file in `.flows/inbox/`, and its name is its id. What it does is marked with that id (in the events it journals, in the history of the records it writes, beside the evaluation case it adds), so a host that dies before writing the result reads the file again and does nothing twice.

After a crash the host replays the journals. A node that was running is `interrupted`: `on_interrupt: rerun` (default for agent, set, wait, flow) starts a new attempt that does not count as a retry; `ask` (default for script, which may have had side effects) waits for a person with the choices `rerun`, `skip` (counts as success with null output) and `fail`; `fail` fails the node. A human node keeps waiting and a wait node keeps its original deadline. After a crash each item of a fan-out asks by itself: `openflow decide <run> <node> rerun --all` (the gesture `decide` with `all: true`) gives one answer to every item of the node whose question is of the same kind with the same choices. Writes an agent asks for are allowed one by one. A `decide` gesture may carry `since`, the time of the question that was read: it is refused when the node asks something else by now.

Agent output: with `output`, the engine appends the contract to the prompt, takes the last JSON value in the reply (fenced or bare), validates it, and on a mismatch makes one repair turn in the same session before failing with `invalid_output`. Without `output` the node output is `{text}`.

## Who may review whom

`independent_of: build` (or a list) keeps a step from reviewing its own kind. What it asks for is set by `independence:` in `config.yaml`, and a flow says otherwise with `independent_of: { nodes: build, at_least: model }` (`nodes` one or a list, `at_least` `maker` or `model`). A provider failure moves to the next `fallback_models` entry.

- `maker`, the default: a model of another family (`families` in the config, then the known makers). The same family, or a model that is not known, refuses the node with `same_family`. `at_least: maker` holds whatever the config says.
- `model`, for one provider: another model of the same maker is enough. The same model is refused with `same_model`: through another gateway (`openrouter/x-ai/grok-4.7` and `xai/grok-4.7`), with another `effort`, as a dated or `-latest` name, or as a short name such as `sonnet` against a `claude-sonnet-...`. Where it cannot be told (no model named, or a `-latest` name that may stand for the other) it is refused too. `gpt-6` and `gpt-6-mini` are two models. Models of unknown makers pass when their names differ. The reviewer is held against every model that wrote part of the work (all items and attempts, or the picked proposals), and a refused model is passed over for the next of its `fallback_models`.

A review accepted only because of `model` carries `independence: "model"` on the node's state and in `attempt_finished`, `(another model of the same maker)` in `status`, and a `note:` in `validate` and before `openflow run`. When the models named can only be refused, both say so as a warning before anything is spent. At the level `maker` the reviewer is held against the last model the author ran on, and for a `for_each` against the last model of each item.

## One at a time

`one_at_a_time: "{{ inputs.customer }}"` on a flow: of its runs with the same value, one goes on and the others stay `queued` until it has ended, also while it waits for a person or is paused. It holds for runs started as subflows, across restarts, and a queued run takes no place of `max_runs`. `runs`, `status` and the page (`waits_for`) say which run it waits for. With `one_at_a_time: { key: "{{ inputs.customer }}", else: skip }` the second is not started: a start is refused, and a `flow` node gives `null`. An empty value holds nothing back. The value is read from `inputs` when the run is made. A run never waits for its own parent.

## Connections, secrets, `http` and `tool` nodes

```yaml
# .flows/config.yaml
secrets:
  helpdesk: { env: HELPDESK_TOKEN }
connections:
  helpdesk: { type: http, base_url: "https://help.example.com/api", headers: { authorization: "Bearer ${{ secret.helpdesk }}" } }
  notes: { type: mcp, url: "https://notes.example.com/mcp" }
  files: { type: mcp, command: [npx, some-mcp-server], env: { TOKEN: "${{ secret.helpdesk }}" }, sandbox: true }
```

```yaml
- { id: tickets, type: http, connection: helpdesk, url: /tickets, query: { status: open } }
- { id: note, type: tool, connection: notes, tool: create_page, arguments: { title: "{{ nodes.tickets.output.body.title }}" }, effect: write }
```

A connection also takes `title` and `timeout`. A secret is written `${{ secret.name }}`; every other template is `{{ ... }}`, where a `$` before it is an ordinary character. `sandbox` (default false) runs a command in the sandbox of scripts.

**Secrets.** A value comes from the environment, else from `.flows/secrets.env` (`NAME=value` lines; keep it mode 0600; `init` git-ignores it). `secret.<name>` is readable only in `connections.*.headers` and `env` and in the `headers` and `query` of an `http` node, and in the `env` of a script, written on its own. Every value is replaced by `***` in journals, logs, outputs, errors, prompts and the web API, also JSON-escaped, percent- or base64-encoded or split over two chunks. A value under 6 characters is not used. Masking cannot see a value that something transformed in another way (reversed, hashed, spaced out).

A script gets only the secrets its `env` names: `env: { TOKEN: "${{ secret.deploy }}" }`. They cannot go in `run`, `args` or `stdin`, where other programs and logs would see them, and an agent cannot have one: give it a connection. Whatever the script starts can read them, so do not run the code of a branch you have not read with a secret. A dry run and `openflow test` hand out a made-up value.

Sandboxed scripts, MCP servers and command providers cannot read `.flows/secrets.env`, nor can the shell of an opencode agent that has the openflow plugin and a sandbox; an opencode session is also denied the file to its read tool. Not protected: the shell or search tools of an opencode agent without a sandbox, anything run with `sandbox: false`, and variables in the host's environment, which every unsandboxed process inherits.

**`http`** keys: `connection`, `method` (default GET), `url`, `query`, `headers`, `body`, `files`, `body_file`, `output_as: json|text|file`, `output`, `ok_status`. `url` is absolute, or with a connection a path under its `base_url`; the final address stays on that origin. A value put into a `url` after some text is percent-encoded; `.` and `..` segments, backslashes and spaces are refused. A redirect is followed for GET and HEAD only, never to another origin with a connection, and without any header otherwise. A map or list `body` is sent as JSON (as a form with that content type). The output is `{status, headers, body}`; `output` checks `body`; `output_as: file` saves it under the run's `files/`, lists it among the node's artifacts (see Artifacts) and gives `{name, path, size, type}`. 2xx succeeds unless `ok_status` says otherwise; 408, 425, 429 and 5xx are retried when the node has `retry`, waiting at least `retry-after` (5 minutes at most). A body over 5 MB fails with `too_large`. Default `timeout`: 1 minute.

**Sending files.** `files` sends a form (`multipart/form-data`): each name is a field, each value a file or a list of them, and the entries of `body` are the other fields. `body_file` sends one file as the whole body, with the type its name says unless a header sets one. Both name files as `attach` does: a path in the project, or a file the run keeps. At most 10 files a field and 50 MB together; `.flows/secrets.env`, `.git` and what belongs to the engine are refused. The log names each file and its size. A path that comes from a mail or from an agent can name any other file of the project, so ask a person before such a request leaves.

```yaml
- { id: send, type: http, connection: archive, method: POST, url: /documents, body: { title: "{{ inputs.title }}" }, files: { file: "{{ nodes.letter.artifacts }}" } }
- { id: put, type: http, connection: archive, method: PUT, url: "/files/{{ run.id }}.pdf", body_file: out/letter.pdf }
```

**`tool`** keys: `connection`, `tool`, `arguments` (types are kept), `effect: read|write`, `output`. The output is `structuredContent`, else the JSON of a single text item, else `{text}`; `isError` fails with `tool_failed`. Without `effect`, the server's `readOnlyHint` decides, else it is a write. Each attempt starts its own server or session. Default `timeout`: 5 minutes. Other codes: `mcp_spawn`, `mcp_closed`, `mcp_protocol` (also for a server that logs to stdout), `mcp_error`, `auth`, `input_required`, `unknown_tool`.

**Writes.** A method other than GET and HEAD, and a tool not known to only read, is a write. It defaults to `on_interrupt: ask`. Once it has left (`write_sent` in the journal) it is never sent again by itself: no retry, not after a timeout, and after a restart a person is asked even with `on_interrupt: rerun`. `retry` by a person sends it again. `validate` warns when a run can reach a write without passing a `human` node, or when the edge from one is taken whatever the answer. A tool without `effect` counts as a write for both: say `effect: read` for one that reads.

**MCP** servers are spoken to over stdio or streamable HTTP, revision `2026-07-28` first, with the `initialize` handshake (2025-11-25) for a stdio server that does not answer or refuses `server/discover`, or an HTTP server that answers it with 400, 404, 405 or an error of the old kind.

**Commands.** `openflow connections` lists each connection and the secrets still missing. `connections test [name]` reaches it, `connections tools <name> [--json]` lists its tools and their arguments, and `call <connection> <tool> [name=value ...]` tries one (`--write` for one that may write). `doctor` warns about missing secrets. In `openflow test`, `http` and `tool` nodes send nothing: a step gives `{output}` (for `http`, the parts of `{status, headers, body}` that matter) or `{fail, code}`. `GET /api/flow/connections` gives `{connections: [{name, type, title, target, state, missing, note?, tools?}]}`.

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
## Agents that use connections

```yaml
# on an agent node
connections: [notes, { name: helpdesk, tools: [search, "get_*"], write: ask }]
max_tool_calls: 100
```

```yaml
# .flows/config.yaml: an http connection says which requests an agent may make
helpdesk:
  type: http
  base_url: "https://help.example.com/api"
  headers: { authorization: "Bearer ${{ secret.helpdesk }}" }
  tools:
    - { name: get_ticket, path: "/tickets/{id}", arguments: { id: { required: true } } }
    - { name: reply, method: POST, path: "/tickets/{id}/reply", arguments: { id: { required: true }, text: { type: string } } }
```

The agent gets the granted tools, named `<connection>_<tool>`; `tools` takes names with `*`, and left out means all. A tool of an `http` connection has `name`, `method` (GET), `path` (under `base_url`; `{x}` takes the argument `x`), `description`, `arguments` (`type`, `description`, `required`) and `effect`. The other arguments go into the query of a GET, HEAD or DELETE, else into a JSON body. What writes is decided as for `tool` nodes.

**Writes.** `write: refuse` (default) leaves writing tools out of the list and refuses a call of one. `allow` makes the call, and `validate` warns about it. `ask` holds the call and puts a request of kind `tool` in `openflow needs`, with the connection, the tool, its description, `writes: true` and the exact arguments; answer `openflow decide <run> <node> allow|refuse`. The wait counts neither against `timeout` nor `idle_timeout`. An answer sent to the host before the question was asked (a second click, a command that waited in the inbox) is refused as stale. After a restart the question is gone with its attempt, the call is not made, and `on_interrupt` applies. A write is journaled (`write_sent`) before it leaves; an attempt that has written is not retried or given to a fallback model, and after a restart a person is asked.

Each call is a line in the node's log and an event `tool_called`. A result is masked, cut at 100 KB and labelled as text from outside. One attempt makes at most `max_tool_calls` (100).

**How the agent gets them.** For each attempt the host opens an MCP server on 127.0.0.1 with a token of its own, which stops working when the attempt ends. Secrets stay in the host. An opencode session carries the address in its metadata, and the OpenFlow plugin (also handed to the server OpenFlow starts, for worktrees; an attached server needs `openflow init` and a restart) offers that session its own tools and no other. A command provider needs `{mcp_config}` in its command (claude: `--mcp-config, "{mcp_config}", --allowedTools, mcp__openflow`), a JSON file of the form `claude` reads; a CLI that only starts commands runs `openflow mcp`, which takes `OPENFLOW_MCP_URL` and `OPENFLOW_MCP_TOKEN` from its environment. A command provider without `{mcp_config}` fails `validate`.

The token is kept from the journal and logs, but opencode stores it with the session and the config file of a command provider can be read by its user while the attempt runs. An agent with an unsandboxed shell could find the token of another attempt running at the same time.

## Records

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

A field is declared like an input, or is a `link` (with a `title` if you like). `''` in a link, a number, a yes/no, a date or an enum field is an empty field, in a node, an import and the page; a text keeps `''`. In a node, `''` there, written or given by a template, empties the field; a template that gives nothing (`null`) still leaves it as it is. `id`, `kind`, `title`, `status`, `body`, `created_at`, `updated_at`, `updated_by`, `fields` and `hash` are taken. A new record gets the first status. With `title_field: name`, a record without a `title` takes that field. `deadline: true` on a field with `format: date` or `datetime` says that an open record should not pass that day: the page then shows it as late. `openflow validate` checks kinds, with line numbers.

A record is `.flows/records/<kind>/<id>.md`: front matter with `title`, `status`, `created_at`, `updated_at`, `updated_by` and `fields`, then the body in Markdown. Ids are `INV-1`, `INV-2`: the next free number. A change edits only what changed, so key order, comments and the body stay as they were. Links are checked when written, and a record that others link to cannot be deleted. A file edited by hand that no longer fits its kind is listed as a problem with its line and is never repaired in silence; the others are still read. A flow does not get such a record from `get` or `find`. Symbolic links are not followed.

A field may say `personal: true`, and a kind how long its records are kept: see Personal data.

Only the host writes them: through a `record` node, or through the `record` gesture of a command or of the web page. With no host running, a command writes by itself under the same lock. A gesture's `base` is the hash the person saw; when the file differs it is refused with `conflict`, saying what is there now, and nothing is written. `updated_by` is the run id, or `owner`.

```yaml
- { id: save, type: record, action: create, kind: invoice, fields: { title: "{{ item.supplier }}", supplier: "{{ item.supplier }}", amount: "{{ item.amount }}" } }
- { id: late, type: record, action: find, kind: invoice, where: "record.status == 'approved' && record.amount > 100", sort: due, limit: 50 }
- { id: pay, type: record, action: update, kind: invoice, record: "{{ inputs.invoice }}", fields: { status: paid } }
```

| `action` | Keys | Output |
| --- | --- | --- |
| `create` | `fields`, `body`, `key` | the record; with `key` also `created` |
| `update` | `record`, `fields`, `body`, `add` | the record; `fields` are merged, a written `null` removes one, a template that gives nothing changes nothing |
| `get` | `record`, `required` | the record, or `null` when there is none (an empty id too); with `required: true` a missing one fails with `unknown_record` |
| `find` | `where`, `sort`, `limit` (100) | a list |
| `delete` | `record` | `{id, deleted}` |
| `note` | `record`, `text` | the record; the text is added to its history |
| `duplicates`, `merge`, `ignore` | `limit`; `record`, `with` | see One person in two records |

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

`.flows/records/<kind>/<id>.log.jsonl` is the history of a record, in git beside it. It is only appended to, one JSON line per entry: `{at, by, type, changes?, text?}`, where `type` is `created`, `changed` or `note`, `by` is the run id, the id of a person or `owner`, and `changes` is `{<field, title, status or body>: [before, after]}`. A value over 200 characters is cut (a list keeps whole items and ends in `…`), and the body is only named. The entry is written after the record, so a crash can lose an entry and never a change. Writing the same values again adds nothing. A line that cannot be read is skipped with a warning (`records check`, `record log`, the page of the record). A log that is a link or larger than 10 MB is neither read nor written. A record without a log, or changed by hand, still shows from its front matter when it was made and last changed. Deleting a record deletes its history; an id is used again only when both files are gone.

A note is Markdown of at most 10,000 characters. It does not touch the record file, takes no `base` and never conflicts: the `record` gesture with `action: note`, `kind`, `id` and `text`, `openflow record note <id> "text"`, or a node:

```yaml
- { id: say, type: record, action: note, kind: invoice, record: "{{ inputs.invoice }}", text: "Reminder sent for {{ inputs.invoice }}." }
```

A node writes its note once for a run, node and item (the entry keeps them as `source`): not again when the same visit is run again after a crash, nor with the same text when the run is retried. Each round of a loop writes its own.

`openflow kinds` (a field with a `format` shows it, `money EUR`, in place of its type), `records [kind]` (`--where`, `--sort`, `--limit`, `--json`), `records check` (files that do not fit and broken links, exit 1; and as a warning a `share_of` that is over, after a file was edited by hand or records were merged), `record <id>`, `record new <kind> name=value...`, `record set <id> name=value... [--status s]`, `record delete <id>`, `record note <id> "text"`, `record log <id>` (`--json`; newest first). `name=` clears a field; `--body` or `--body-file` writes the text; `--base <hash>` (printed by `record <id>`) refuses the change if the record moved on. `search <words>` looks through records and through run ids, flows and titles (`search --in` is under Knowledge).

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

A person can be one record that others link to. `contact` is a kind that packs bring along (see PACKS.md); the property, support, sales, events and finance packs have an optional `person` field that links to it.

### One person in two records

`openflow records duplicates [kind]` lists pairs with the same email, phone number or name (accents, case, punctuation and word order aside). Without a kind it looks through the kinds that have a `name` field. It changes nothing. A pair is an offer: a family shares a phone, a company an address, two people a name.

`records duplicates --ignore <a> <b>` says that two are not the same. `.flows/records/ignored.jsonl` keeps their ids and the hashes of their two files, no value of either; the pair is not listed again until one of the two records changes. A record is then paired with the next oldest that has the value. The page finds these pairs as `ignored` beside `pairs`, and says it with the gesture `{type: distinct, a, b}`.

A flow does the same with a `record` node: `duplicates` (with `limit`) gives `[{keep, gone, same}]`; `merge` with `record` (kept) and `with` joins them, `ignore` says they are two. Both follow ids that were merged meanwhile, so a pair already joined answers `merged: false` or `ignored: false`. When one of the two was joined with a third since the question, `merge` joins nothing and answers `merged: false, changed: true`: nobody saw that pair. A `merge` counts as a deletion for `on_due`. The `contacts` pack asks about each pair once a month: join, not the same, later.

#### Who a new record is about

`like: true` on a link field of a kind, or on an input with `kind`, offers the records that match what is being written. `record new` lists them after writing and prints the command that links one; nothing is linked without it. The page asks `GET /api/flow/records/like?kind=contact&email=&phone=&name=`, which answers `{matches: [{id, title, same, label}]}`. The values of a new record are its `email` (or `format: email`) field, its `phone`, and the first of `name`, `contact`, `customer`, `tenant`, `reported_by`.

`matches(kind, {email, phone, name})` in an expression gives the same list, at most 10, best first: an email counts more than a phone, a phone more than a name, and records whose status is done come after the others. The three may also be given one after another: `matches('contact', inputs.email, '', inputs.name)`. It reads the records as they are when the node runs; keep what it found in a `set` node. The mail and message intakes of `support`, `sales` and `property` show who was found in their question, and link the one a person enters there.

`openflow records merge <keep> <gone> [--yes]` shows, field by field, what each holds and what stays: the kept record wins and an empty field of it is filled. It also lists the records whose links are turned to the kept one. Then it asks. The history of `<gone>` moves to `<keep>`, with what is not kept in it (a text that is dropped becomes a note), and `.flows/records/merged.jsonl` keeps the two ids: the old one still leads to the record, in `record <id>`, in a `record` node, and in a link written with it (which is stored as the new id). The old id cannot be deleted or forgotten, and is not given again. A node run again after its record was merged away writes to the record it went into, and makes no new one. Records of two kinds are not merged. A plan that changed since it was shown is refused; a merge that was stopped halfway is run again. The page reads `GET /api/flow/records/duplicates?kind=` and `GET /api/flow/records/<keep>/merge?with=<gone>`, and sends the `merge` gesture `{keep, gone, plan}`.

## Packs

A pack is a folder with `pack.yaml` (`name`, `version`, `title`, `description`, `field`, `needs: {connections, secrets, scripts, models}`) and any of `flows/ domains/ kinds/ prompts/ skills/ roles/ scripts/ tests/ knowledge/`, which go to the same paths under `.flows/`. Writing one: docs/PACKS.md.

| Command | Does |
| --- | --- |
| `openflow packs` | the built-in packs, each with what it does, and the installed ones |
| `openflow add <name\|folder\|git address>` | installs one. `--yes`, `--dry-run`, `--replace <path>`; without a terminal and `--yes` it says first that nothing is written, then what it would install. What changed between the listing and the yes is not overwritten: run it again |
| `openflow packs update [name]` | the newer files from where the pack came. `--yes`, `--dry-run` |
| `openflow packs remove <name>` | deletes the files the lock names that you did not change. `--dry-run` |
| `openflow init --pack <name>` | config and one built-in pack, without the software templates |

Built in: `finance` (check and approve invoices from `inbox/invoices/`, chase late payers, monthly summary) and `support` (triage, draft and approve a reply, escalate, help pages from solved tickets). A person decides on each invoice and each message to a customer.

`flow-maker` writes flows: `make-flow` talks through what you want, you accept a plan, an agent writes it under `flow-draft/` in a worktree (agents may not write `.flows/`), a script runs `validate` and `test` on it and sends failures back up to 3 times, and you accept the steps and the diff before it is merged. `change-flow` does the same for a flow you have. It needs your `.flows/` committed, and writes no config, rules or secrets. Its skill `openflow-authoring` is a short reference for writing flows.

`translation`, `production` (film, video, games), `construction` and `insurance` (claims made) work the same way: the model drafts, a person corrects the rows and sends.

`compliance` (evidence for controls, exceptions, questionnaire answers), `grants` (calls, applications, reports due), `property` (repairs, lease renewals) and `community` (welcome, moderation, appeals, newsletter): in each a person decides and sends.

`contacts` (the `contact` kind, a page of people, and the monthly look for doubles).

`health` (practice mail, appointments, missing papers, recalls), `public` (requests of residents, deadlines in working days, decisions an official makes), `agriculture` (plots, field jobs, harvest record, stock) and `logistics` (shipments, proof of delivery, carrier claims).

- Before anything is written, `add` lists the files, what the pack needs and whether the project has it, its scripts, and what its flows start by themselves or run. Then it asks; without a terminal it needs `--yes`. Nothing from a pack runs at install.
- A file that is there with other content is a conflict: all are listed and nothing is written, unless `--replace <path>` names each.
- `update` replaces a file only when it is as the pack wrote it. For one you changed, the new version of a changed file is written beside it as `<file>.new`. A file you deleted stays deleted. A file the pack dropped is deleted when unchanged.
- Records and runs are never touched.
- A git address is `https`, `ssh` (also `user@host:path`) or `file`, without a token in it. It is cloned shallow to a temporary folder, with hooks off and no submodules.
- A pack holds no link, at most 500 files and 10 MB, and writes nothing outside the folders above. Files are not written through a link in the project.
- A pack is code you take in: a script, a `{run: true}` test or an agent prompt of it acts with your rights once you run it.
- Web: `GET /api/flow/packs` (each built-in and installed pack with its version, the installed one, how many of its files you changed, what it brings (`flows`, `domains`, `kinds` and `roles`, each `{name, title}`) and needs), `GET /api/flow/packs/:name/plan` (the files, each `new`, `same` or `changed`; conflicts; what starts by itself) and `POST /api/flow/packs/:name` (write mode: add or update; `409 pack_conflicts` with the list, nothing written). The page names built-in packs only, never a folder or an address. A change to a pack sends the `flows` stream event.

## Testing a flow

`openflow test [flow] [--case name] [--json]` runs the cases of `.flows/tests/<flow>.yaml` with no model and no network. `openflow test --init <flow>` writes a first file. `openflow init` installs the tests of the template flows. Each case runs in a scratch copy of `.flows/`, made a git repository only when the flow asks git for something (a worktree, `access: read`); with several test files they are shared out between as many processes as the machine has cores. No model is asked, so each name under `models:` stands for a maker of its own and a case does not fail for the models a project happens to name.

```yaml
version: 1
cases:
  - name: a rejection goes back to the builder
    inputs: { task: Add a flag }
    nodes:
      commit: { output: { stdout: "abc123" } }
      test: { fail: "1 test failed", times: 1 }
      review: [ { output: { verdict: reject, notes: no } }, { output: { verdict: accept, notes: ok } } ]
      approve: { choice: merge }
    expect:
      status: succeeded
      visits: { build: 3, approve: 1 }
      path: [build, commit, test]
      skipped: [stuck]
      outputs: { merged: true }
```

`nodes.<id>` is one step or a list:

| Step | For | Meaning |
| --- | --- | --- |
| `{output}` | agent, script, subflow, set, record, http, tool | the node's output. It must fit the output schema; an agent without one gives `{text}`; a text script gives `{stdout, stderr, exit_code}`, missing keys filled in; a subflow gives its `outputs` |
| `{fail, code}` | the same | the attempt fails with this message. A number as `code` is a script's exit code, a string the error code. A failed script has the message as `stderr` |
| `{choice, note, fields}` | human | the answer |
| `{says, choice, output}` | chat | the person says each of `says`, one per turn, then chooses `choice` (else the recommended or first option); `output` is what the agent writes, confirmed with the same choice. All may be left out |
| `{due: true}` | human with `on_due` | nobody answers and the date passes |
| `{run: true}` | script, subflow, record | run it for real |

A step is for one visit (every attempt and every `for_each` item of that visit gets it); in a list the last one repeats. With `times: n` it covers `n` visits, and after the last step's `n` visits the node gives its default answer again. The default answer is: for an agent, the smallest value that fits its output schema (or `{text}`); for a script, `{stdout: "", stderr: "", exit_code: 0}`, or the smallest value for its schema with `output_as: json`; for a subflow, each of the child's outputs as `null`; for a person, the recommended option, else the first; for a record node, an empty list (`find`) or an empty record `TEST-1`. `set` nodes compute their values as usual. A `file` node's default goes by the rendered path (`[]` for a `.csv`). Waits, retry delays and node timeouts take no time. A case takes `now: 2026-01-31T09:00` to set the clock at its start. Due dates and reminders never act by themselves in a test: only a `{due: true}` step lets a date pass. A case starts with nothing saved by `save` or `once`, and with no records: `records: { invoice: [ { title: Paper, amount: 40, status: approved } ] }` puts some there first (ids count from 1 in the order given), and record nodes without a step then work on them for real.

`expect.status` is `succeeded` when not given. `visits` counts node starts. `path` is an ordered subsequence of the node starts. `skipped` names nodes that did not run: skipped, or never reached. `outputs` compares the run's outputs, one key at a time. `records: { invoice: [ { id: INV-1, status: paid } ] }` looks at the records after the run: each entry must be part of a record of its own (`id`, `title`, `status`, `body` or a field), other records may be there too, and `[]` means none of that kind. A case that expects records runs its record nodes without a step for real. A failed case prints the path taken and the first difference; the exit code is 1.

A mistake in a test file is printed with its line and column. The parser, the scheduler, the fold and the engine are the real ones. Prompts, `run` strings, environment variables and subflow inputs are rendered under a stub, and an error there fails the case even if an edge handles it; `independent_of` is checked as in a run. Each case runs in a temporary git repository holding a copy of `.flows/`, so nothing is written to the project; a record node that runs for real works on the records of that copy. A case with `{run: true}` gets a copy of the whole project instead: the script runs in that copy (sandboxed as in a run, and free to reach whatever `sandbox: false` lets it reach), with 60 seconds of real time for the case. The nodes of a subflow that runs for real take steps under `parent.child`. A case that starts more than 300 nodes is stopped as endless.

When every case of a file runs, a coverage line names the nodes and edges none of them took.

## A dry run

`openflow run <flow> --dry [name=value ...] [--answer step=value ...] [--json]` tries a flow against the real world before it is trusted: it reads for real, sends nothing, and leaves the project as it was. `openflow test` checks the paths of a flow with invented answers; a dry run shows what this flow would do with today's data.

The run happens in a private copy of the project, removed when it ends. No host is needed, nothing is added to `runs`, no notification is sent and no trigger or following flow starts.

| Step | In a dry run |
| --- | --- |
| `http` with `GET` or `HEAD`, a `tool` with `effect: read` | made for real |
| any other `http` or `tool` | not made: listed with what it would have sent |
| `record`, `file`, `search` | done in the copy, and listed as changes to records, files and branches |
| `script` | run in the copy, with no network, and able to write only there; with `sandbox: false`, or where no sandbox works, not run |
| `agent` and `chat` on opencode | asked for real, so it costs what it costs and counts towards the daily caps. Its commands are held like a script, its file tools write only in the copy, its connections read for real and their writes are written down. Tools you gave opencode yourself (MCP servers, plugins) are refused, and opencode keeps the session in its own history |
| `agent` of a command provider (`claude`, `codex`) or of an opencode server with `url` | not run: OpenFlow cannot hold its tools |
| `wait` | passed at once, with the date or the thing it would have waited for |
| `human` | asked when you are at a terminal; else the `--answer`, else the recommended option |

A step that is not made or not run gives the smallest answer that fits, as in `openflow test`, and the report says that later steps may differ. Give a real one with `--answer`: `--answer send='{"id": 42}'` (for `http`, the body or `{status, headers, body}`; for a script, what it prints), `--answer ok=send` or `--answer ok='{"choice":"send","fields":{"amount":12}}'` for a person. A step with an answer is not run, which also serves for a service that reads with `POST`. The name is the step's, in the flow or in a flow it calls. When two called flows have a step of the same name, give its path as the output prints it: `--answer spec/approve=accept --answer build/approve=merge`. Models are asked for real and paid as in a real run: the steps that will be are named before it starts, and a step given its answer is not asked. A dry run that is stopped says what it had cost, and the project counts it.

A `GET` is made as it is written: a service that changes something on a `GET` does so in a dry run too. A link that leads out of the project can be read through and not written through. The folder is copied whole, `node_modules` too, so a large project takes a moment.

It exits with 0 when the flow ran to its end, 1 when it failed, and 3 when it stopped at a question or a cap. `--json` prints `{flow, status, error?, outputs?, sent, not_run, waits, chosen, records, files, branches, cost_usd, left?}`.

## Evaluation

Whether a new prompt or a cheaper model is as good. `.flows/evals/<name>.yaml`:

```yaml
version: 1
flow: ticket-triage
node: sort                 # one agent node; without it every agent node of the flow asks its model
models: [writer, openai/gpt-6.2-sol]     # default: the node's own
prompts: [support-triage.md, short.md]   # files in .flows/prompts/; default: the node's own
repeat: 3
cases:
  - name: charged twice
    inputs: { message: "I was charged twice" }
    nodes: {}              # answers of earlier nodes, as in a test; `now` and `records` work too
    checks:
      - "output.category == 'billing'"          # over output, inputs and nodes
      - { judge: reviewer, ask: "Is the summary true to the message?" }
```

`openflow eval <name> [--models a,b] [--prompts x.md] [--repeat n] [--max-cost 2]` shows the calls per model and an estimate from catalog prices, then asks; with no terminal it needs `--yes`, and `--dry-run` only shows the plan. A call with no known price is counted as unpriced, never as free. `openflow eval` lists them.

- Each case runs on the engine in a throwaway folder, as a test does: only the evaluated nodes ask a model, scripts, people and subflows answer as in a test, and tools that write are refused. An evaluation judges one attempt, so `proposals` are left out, and the plan says so. The folder holds `.flows/` and the opencode settings, or the whole project for a node with `knowledge`, `access` or a worktree, or with `project: true` in the file.
- `--max-cost` and the daily caps are asked before every call, and what was spent counts for the caps like the calls of a run. An evaluation that stops says how far it got.
- A judge is a model name or a role, whose model and instructions it takes. A failed check shows the value it saw. An amount above zero and under a cent reads `<$0.01`.
- A judge sees the question, the inputs and the answer, never the model or the prompt name. One of the same family as the judged model is reported.
- A case that did not run (a provider failed, a judge gave no verdict) is counted apart from one that failed its checks; a reply that breaks the output schema fails. With `repeat` a case reads `3 of 5`.
- The table is by model and prompt: cases and checks passed, cost, time, and the cases that differ. Each result is kept in `.flows/evals/results/` with hashes of the prompts, the flow and each case. `openflow eval compare <name>` holds the last two against each other (or name two result files) and says which rows are not comparable.
- `openflow eval add <run> <node> [--eval name]` turns a real run into a case: its inputs, the answers of the nodes before, and as checks what a person corrected afterwards (an edited field of a question, a record field changed by hand). With no correction the checks only repeat the model: edit them. The file goes into git, so take personal data out first.
- One evaluation runs at a time in a project, from the terminal or the page.
- `--json` on each; `GET /api/flow/evals` and `/api/flow/evals/:name` read them.

**From the page.** `GET /api/flow/evals/:name/plan?models=&prompts=&repeat=` gives the calls and estimate per model, the unpriced calls, notes and a `hash` of what the plan depends on. The gesture `{type: "eval", name, models?, prompts?, repeat?, max_cost_usd, allow_unpriced?, plan: <hash>}` starts it in the running host (write mode; the plugin has no tool for it). It is refused without a positive limit, when the plan has changed, for unpriced calls without `allow_unpriced`, when one is already running, when a daily cap is reached, and without an `openflow up` host. Runs go on beside it. It stops between calls at the limit, at a cap and on `{type: "eval_stop", name}`; a closing host gives the call in hand 5 seconds. A later host does not continue it, and it reads as interrupted. `GET /api/flow/evals/:name` has `progress` (`running`, `done`, `total`, `spent_usd`, `stopped`, ...), and the stream sends `eval` events. An evaluation started in a terminal shows there too and is stopped there.

## Journal events

`run_created` (flow, def, inputs, parent, trigger, title, by?: the person who started it), `run_started`, `run_paused` (reason, message, day?: the daily cap that holds the run; providers?: what it waits for), `run_resumed` (spent, day: where budgets count from; or midnight), `run_finished` (status, outputs, error), `run_retried` (node?, all?), `node_started` (node, visit, kept?, order?: with proposals, which unit is `A`, `B`, ...), `attempt_started` (node, visit, index?, attempt, model?, worktree?, item?), `attempt_finished` (node, visit, index?, attempt, status, output?, error?, session?, model?, usage?, exit_code?, artifacts?, suspended?; with code `over_budget` also doing?, and it is not a failure), `node_held` (node, visit, index?, why, for?), `run_held` (by: the run it waits behind, or why and for), `node_waiting` (node, visit, index?, request or until), `node_approved` (node, visit, index?, choice, by, approvals: those who chose it so far, where it takes more people), `node_decided` (node, visit, index?, choice, note, fields, by, rule?), `child_started` (node, visit, index?, run), `node_finished` (node, visit, status, output?, error?, failed?), `edges_resolved` (node, edges: {id: status}, loop?: {edge, reset: [node]}), `node_skipped`, `node_interrupted`, `node_reminded`, `chat_message` (node, visit, index?, by: agent or person, text, usage?, model?), `chat_ending` (node, visit, index?, choice, note, by), `chat_retried` (node, visit, index?), `write_sent` (node, visit, index?, attempt), `tool_called` (node, visit, index?, attempt, connection, tool, arguments_hash, ok). A `node_waiting` whose request is of kind `tool` leaves the attempt running. `node_started` carries `now`, with `once` the kept `once` keys and `left_out`; `run_started` carries `state`. `node_started` also carries `items` and `needs` (indices), `node_started` also carries `off` (the items `for_each.when` skips), `node_finished` carries `skipped` and, with proposals, `picked` (`{id, index, why}`), the `loop` of `edges_resolved` carries `renew` (the edges set back), `node_waiting` carries `child` when a subflow waits, `edges_resolved` carries `exhausted`, and `run_retried` carries `reset`. State is a pure fold of these events; nothing else is authoritative. Outputs and items over 256 KB are stored in the node folder and journaled as `{"$file": path}`.

## Command line

`status` and `needs` name the failed items of a fan-out, with the `log <run> <node> --index <n>` that shows why.

`openflow --help` lists the commands by what you want to do, one line each, and `openflow <command> --help` prints one. A mistyped command or flow name is answered with the nearest one.

A run is named by its id, by a unique start or end of it, or by `last` (the newest top-level run). `status` with no run says how the project stands: whether a host runs, what needs you, what is open and what ended last. `runs --limit n` gives the newest n.

Every command that only reads takes `--json`: `list`, `show`, `runs`, `status`, `needs`, `files`, `verify`, `roles`, `packs`, `rules`, `doctor`, and `records`, `stats`, `models` and the rest. `log` prints text as it is.

`run <flow> name=value...` takes inputs as arguments (also `--input k=v` or `-i k=v`, and `--input-file`). A missing or unknown input prints the usage line of the flow with the type, default and description of each input, and a misspelled one the name that is close (`validate` does so too).

With no host running, `decide`, `resume` and `retry` start one for that run (it fires no schedules), apply the gesture, follow the run from its top to its end or to the next question, and exit with the codes of `run`: 0 succeeded, 1 failed, 3 waiting for a person. A run that only waits for a date more than 5 minutes away is left: they say until when, exit 3, and `openflow up` carries it on (`run` does the same). A run of a flow without `outputs:` prints the output of its last node in short: a record as its id and title, a text as its first line. Like `run`, that host also carries the other unfinished runs and waits for them. `pause` and `cancel` apply and return without starting any node. `--detach` queues the gesture for the next host instead (exit 2). With a host running, gestures go to it as before. A gesture the run cannot take is refused before anything is queued: `retry` of a run that has not ended, `resume` of one that is not paused, `pause` or `cancel` of a finished one. With no host, a subflow run cannot be paused: pause its parent.

When another host runs (`openflow up`, or another `openflow run`), these commands hand their run to it and follow. If that host stops, they wait 3 seconds for it to come back, then carry the run on themselves.

`decide <run> <choice>`, with no node, answers the question of the run or of its subflows when only one waits. For a question asked inside a subflow, the parent run also takes its node's name or the flow node that called (`--index` picks the item of a `for_each` node); when more than one waits, the command of each is printed. `status <run>` shows the duration, model, tokens and cost of each node (`mock, asked as <model>` where the mock provider answered) (subflows included, and in the total of the run; the duration counts from the first start, also after a retry), and under `next:` the commands that move the run on, those of questions asked in its subflows included. A step tried more than once in its current visit adds how many attempts and the time, tokens and cost of the last one after those figures (`(2 attempts, last 3m55s  183854 tokens  $0.2397)`); a list that ran once per item does not. `log <run> <node>` prints the log, or with `--prompt` or `--output` what the agent was asked and what the node returned; `--visit n` picks an earlier visit. `needs` prints each question in full with its command (a pick between proposals by its first line), and so does the end of a `run` that waits, before the command. `status` and `digest` show the first line of a question. `run <flow> --help` lists that flow's inputs (type, required, options, description) with an example command. `list` shows required inputs, triggers and the last run of each flow. `show <flow> --mermaid` prints the graph as Mermaid; `show <run> <node>` lists the files beside a question.

`talk <run> [node]` holds the conversation of a `chat` node in the terminal: type a message, `/done` or another option id (words after it are a note), `/retry` after a failed turn, or `/quit` to leave it waiting; lines may be piped in. `say <run> [node] "text"` sends one message and, like `decide`, carries the run on and prints the reply, also while another host runs the flow (exit 3 while it is the person's turn). `run` in a terminal also asks at a conversation. The gesture is `say {run, node, index?, text}`, also for the web.

`add` and `packs` are under Packs.

Inside a git worktree that has its own `.flows/`, `validate` and `test` check that copy, not the main checkout's, and say so; every other command works on the main checkout.

`new <flow>` writes a small commented flow that validates and runs; `new <flow> --from <other>` copies one of the project's flows; `new --kind <name>` writes a small commented record kind (see Records).

`init --provider <opencode|claude|codex|gemini|mock>` sets `default_provider`, uncommenting the block of a command provider. Without it, a new config gets the first of those CLIs found on PATH (else `mock`) and `init` says which; an existing choice is kept. The flags of `codex` and `gemini` are not checked. A new config for `claude` names its aliases under `models:` (builder `sonnet`, reviewer `opus`, writer `sonnet`), which are one maker: a review with `independent_of` needs another provider. For `codex` and `gemini` the block is commented out, to be filled in. The `mock` provider answers with the smallest value that fits, so lists are empty; `mock: { type: mock, items: 1 }` puts that many items in each, and `cost_usd: 0.05` makes each reply cost that, so money limits can be tried without a model.

## Domains and screens

A domain groups flows and says how to follow their work. A screen is one way of looking: a board, a graph, a list of what waits for you.

```yaml
# .flows/domains/engineering.yaml
version: 1
title: Engineering
color: "#3b82f6"
flows: [spec-change, build-task, bug-fix, chore]
screens:
  - { id: work, type: board, title: Work, columns: [
      { id: queued, status: [queued] },
      { id: building, nodes: [build, commit, test] },
      { id: review, nodes: [review] },
      { id: you, title: Needs you, status: [waiting, paused] },
      { id: done, status: [succeeded] } ] }
  - { id: map, type: graph }
  - { id: links, type: connectors }
```

Keys: `version`, `title`, `description`, `color` (a name or `#rrggbb`), `flows`, `screens`, `timezone` (see Time zones). The file name is the domain name. A flow may be in several domains. An unknown flow or key is an error; `openflow validate` checks domains too. A flow file takes `screens:` as well, checked against its own inputs and nodes. Without `screens`, a flow has `graph`; a domain has `board`, `graph`, `needs` and `connectors`.

Every screen takes `id` (default: its type), `type`, `title` and, in a domain, `flows` (a subset of the domain's).

| Type | Keys | Shows |
| --- | --- | --- |
| `board` | `columns: [{id, title, status, nodes, when}]`, `card: [{title, value, format, unit}]` | one card per run, at most 50 sent per column, with the exact count. `card` adds at most 6 values to each card |
| `graph` | `flow` | a domain: the flows, their subflow calls and flow triggers, with run counts. A flow, or with `flow:`, its nodes and edges |
| `timeline` | `days` (7) | runs that are still going or ended in the window, at most 200 |
| `table` | `columns: [{title, value, format, unit}]` | the newest 100 runs, one expression per cell, cut to 200 characters |
| `needs` | | decisions, writes an agent asks to make, interrupted nodes and runs paused over their budget, in child runs too |
| `records` | `kind`, `view` (`table`, `board`, `calendar`, `tree`), `columns` (fields), `where`, `group_by`, `date_field` | the records of a kind, the newest 1000 of a longer list. A board groups by `group_by` (`status`), with the newest 100 of a column and the count of all; a calendar has every record of the weeks shown and uses `date_field` (`created_at`), and with `until: <date field>` a record spans the days up to it (a stay, a lease); a tree hangs on a link to the same kind |
| `figures` | `kind`, `where`, `figures`, `by`, `measure` | sums and counts over the records of a kind, and a bar per group or period |
| `connectors` | | per flow: providers and models, skills, scripts, prompts, subflows, triggers, notify targets and command binaries, each `ok`, `missing` or `problem` |
| `metrics` | `days` (30) | runs, success rate (succeeded out of succeeded and failed), median duration, cost, per day and per flow |
| `form` | `flow`, `intro`, `submit` | a page to start `flow` from: its inputs, a button labelled `submit`, the 10 latest runs of it |
| `documents` | `value`, `name`, `format` | what runs wrote, read as pages |
| `calendar` | `date` | a month of runs on their day, and what schedules will start |
| `dashboard` | `blocks: [{screen, width}]` | other screens of the same owner side by side |

```yaml
screens:
  - { id: report, type: form, flow: incident-triage, intro: Say what you saw., submit: Write it up }
  - { id: docs, type: documents, value: nodes.draft.output.text, name: inputs.request, format: markdown }
  - { id: due, type: calendar, date: inputs.due }
  - { id: home, type: dashboard, blocks: [ { screen: docs, width: half }, { screen: due, width: half } ] }
```

```yaml
  - id: value
    type: figures
    title: Open value
    kind: deal
    where: "record.status != 'lost'"
    figures:
      - { title: Open amount, of: amount }
      - { title: Largest, of: amount, as: max }
      - { title: Deals }
    by: status
    measure: { of: amount }
```

**figures**: `where` picks the records the screen counts, and each of at most 6 `figures` may narrow them with its own. `as` is `count`, `sum`, `average`, `min` or `max`; without `of` it is `count`, with `of` it is `sum`. `of` names a number field, or for `min` and `max` also a date field (or `created_at`, `updated_at`). Without `figures` there is one count. `sum` of nothing is 0; `average`, `min` and `max` of nothing are `null` and read "None yet". Sums and averages are rounded to two decimals.

`by` draws the bars: `status`, `title` (one bar per record), a field that is not long text, a list or data, or `{ field, every: week | month | quarter | year }` for a date; a date field named alone is by month. Weeks start on Monday. Periods between the first and the last with no records are there with zero; only the latest 60 are sent (`by.earlier` counts the records before them, `by.undated` those without a date). Other groups follow the order of the statuses or choices, else the largest first, records without the value last; a group exists only when it has records, and after 20 the rest is one group "Other". `measure` (`of`, `as`, numbers only) says what each group shows, by default the count.

The payload is `{ type: "figures", kind: { name, title }, total, figures: [{ title, value, look, amounts?: [{ value, unit? }] }], by?: { title, every?, undated?, earlier?, others?: [{ unit?, count }] }, measure?: { title, look }, groups?: [{ id, title, value, count, where? }], hidden? }`. A group's `where` selects its records; "Other" and periods of a time field have none. `amounts` is there when the records have several units (`unit_from`), and `value` is then `null`; `others` counts the records whose unit the groups do not show. `hidden` is the number of records when the screen's `where` leaves none. `openflow board <domain|flow> <screen>` prints a figures screen.

**form**: `flow` is required in a domain with more than one flow; a flow's own form needs none.

**documents**: `value` is an expression with the same names as a table cell; a run where it is null or fails has no document. `name` gives the title, else the run title, else the flow title. The list is newest first (by end, or creation while running), at most 100, each with a plain-text excerpt of up to 200 characters; the newest 500 runs are looked at, and `total` counts the documents among them. The one asked for with `?run=`, else the newest, is sent whole, cut at 1 MB with a problem. Its look is the screen's `format`, and the `title`, `format` and `unit` of the output schema when `value` is a plain `nodes.x.output.y` path.

**calendar**: days are those of the domain's time zone, weeks start on Monday, and `?month=YYYY-MM` picks the month (else the current one); `from` and `to` cover the weeks it touches. A run sits on the day it was created, or on the day `date` gives (a `YYYY-MM-DD`, or an ISO date and time, taken as its local day); runs whose `date` gives no day are counted in `undated` (with `date`, the newest 1000 runs are looked at). At most 500 runs are sent. `planned` holds what `cron` and `every` triggers of the screen's flows will start from now to the end of the range, at most 200; for `every` it counts from the host's last firing.

**dashboard**: `screen` is the id of another screen of the same owner, never a dashboard or a form; `width` is `full` (default), `half` or `third`. The payload names each block's title and type, and the page reads each screen on its own.

A **card** is a run of one of the screen's flows that has no run of those flows above it: a `build-task` run started by `bug-fix` is part of the `bug-fix` card, and is a card of its own on a screen that has `build-task` but not `bug-fix`. A card at a subflow node shows the nodes of the child runs, and `nodes:` in a column matches those as well as the subflow node.

A run goes to the first column whose keys all match: `when` (an expression over `run`, `nodes` and `inputs`), `nodes` (one of them is at work) and `status`. Runs that match none go to a last column `other`, shown only when it has some. Without `columns`: queued, running, needs you (waiting, paused), done, failed (failed, cancelled). An expression that fails is listed in the payload's `problems` and the screen is shown without it.

Connectors are read from the files and `PATH` only: no provider is run and nothing goes over the network. Of a notify URL only the host is shown.

The `cost_usd` of a card and of metrics includes subflows, and each run is counted once. A card's `started_at` and duration count from the first start, also after a retry.

A run summary (`RunSummary`) has `usage` (the run's own attempts) and `usage_total` (subflows included; `GET /api/flow/runs/:id` answers it beside `run`), `first_started_at` (only after a retry), `flow_title`, `def_hash` (of the pinned definition), `steps` (node id to status) and `track` (edge id to status). `GET /api/flow/runs/:id/events` puts values stored beside the journal back, up to 8 MB per reply; past that they stay `{"$file": path}`. The first one of a reply is always put back, so `after=<seq - 1>` reads any event whole.

Saving a flow and `POST /api/flow/validate` run the checks of `openflow validate` with the unsaved text in place of the file: subflow inputs, cycles, flow triggers, cron expressions and the commit warning. Only errors of that flow refuse a save; errors it would cause in other flows are warnings that name them.

Payloads (`DomainsPayload`, `DomainPayload`, `ScreenPayload` in `web/contract.ts`) hold titles, statuses, ids, times and counts, never prompts, outputs or logs; table cells, card values and documents are what the screen asked for. `GET /api/flow/domains`, `/api/flow/domains/:name`, `/api/flow/screens/<flow|domain>/:owner/:id`. A change to a domain file sends the `flows` stream event.

`GET /api/flow/domains/:name` also has the file's `source` and `hash`, for a file that does not load too, so it can be fixed. `PUT /api/flow/domains/:name` `{source, base_hash}` saves it by the rules of saving a flow: write mode only, a domain name, no link out of the project, `409 domain_changed` when the file is no longer the one read (omit `base_hash` to create it), `422 invalid_domain` with `problems` when it has errors, and the file is replaced in one step. The reply is `{domain, hash}`. `POST /api/flow/domains/:name/validate` `{source}` answers `{domain}` as the unsaved text would read.

`openflow domains`, `openflow domain <name>` and `openflow board [domain|flow]` show the same in a terminal; `--json` prints the payload. `domain` also takes the title of a domain, or the pack that brought it. `board` with no name covers every flow.

## Safety

Agents and sandboxed scripts cannot write `.flows/`. Gestures come from the CLI, the web page in write mode, or the owner agent; an agent node cannot decide a human node. Text from inputs, outputs and people is data.

`openflow doctor` fails on a problem of a provider that an agent node names, and only warns about one no flow uses. It also lists problems of `rules.yaml` and says whether the service of Running unattended is installed. It warns when a project was set up by another version of openflow, and names files of `init` that are missing: `openflow init` brings both up to date.

## Triggers

A host started by `openflow up` starts runs from the `triggers` of each flow. A host that only carries one run (`openflow run`) starts none; it records where new triggers begin, and the next `openflow up` starts what became due in the meantime.

```yaml
triggers:
  - { type: schedule, every: 1d }                    # or cron: "0 9 * * 1"
  - type: flow
    flow: build-task                                 # or flows: [build-task, chore]
    on: failed                                       # succeeded (default) | failed | finished
    when: "run.error.code != 'loop_exhausted'"
    inputs: { issue: "Look at run {{ run.id }} of {{ run.flow }}" }
  - type: git
    branch: main                                     # default: the checked out branch
    paths: ["src/**"]
    inputs: { issue: "{{ git.branch }} moved from {{ git.before }} to {{ git.after }}" }
```

`inputs` of flow and git triggers are templates over `run` (`id, flow, status, inputs, outputs, error`) or `git` (`branch, before, after`). Loading a flow checks the names they read, the input names, and that every required input is given. A value that turns out wrong when the trigger fires is logged and the run is not started; the host goes on.

A flow trigger watches top-level runs, never subflow runs. `finished` means succeeded, failed or cancelled. It fires once for a run and trigger: a run that is retried and ends again fires only if it has not fired for it before. A triggered run records `trigger` and `cause: {run, depth}`; a chain deeper than 8 is refused and logged, which also stops a flow that triggers itself.

A git trigger compares the commit the branch points at with the last one seen. With `paths` (globs, relative to the project) it fires only when a matching file differs between the two commits, so a rebase or a reset counts by what it changes. If the old commit no longer exists, a trigger with `paths` logs it and does not fire. A branch that is missing is waited for; with no `branch`, each branch that gets checked out is followed on its own. A run's own commits and merges move the branch too: `validate` and `doctor` warn when a flow whose scripts run git commands that move a branch has a git trigger without `paths`.

The first time a trigger is seen it only records a baseline: runs that ended and commits made before never fire it. Changing what a trigger watches (`flows`, `on`, `when`, `branch`, `paths`) makes it new; changing its `inputs` does not. `.flows/state/watch.json` holds the baselines and, before each start, the run that is about to be started under an id derived from its cause (`r-<date>-<time>-<8 hex>`), so a host that dies in between starts it exactly once on the next start.

### Files

```yaml
- { type: files, paths: [inbox/**], on: added, inputs: { path: "{{ file.path }}" } }
```

One run per new file, or with `on: changed` per new or changed one. `inputs` see `file.{path,name}`, `path` relative to the project. A file is taken once its size and time have stayed the same for 2 seconds. Dot files, dot folders, links that lead out of the project and linked folders are not looked at. The first sight only records what is there; a file deleted and made again counts as new. At most 10,000 files per trigger are watched.

### Record

```yaml
- { type: record, kind: story, when: record.status == 'approved', inputs: { story: "{{ record.id }}" } }
- { type: record, kind: ticket, on: created, inputs: { ticket: "{{ record.id }}" } }
```

`on` is `becomes` (default with `when`): one run each time a record comes to fit `when`, new or changed; `created` (default without `when`): one run for each new record; or `changed`: one run for each change, of the records that fit `when` if it is there. `when` and `inputs` see `record`: its fields, `id`, `title`, `status`, `body`, `updated_by`.

Who changed it does not matter: a person on the page or a board, the command line, a flow, or an edit of the file. The first time a trigger is seen it only notes how the records are. Changes made while no host ran start one run, for how the record is now. With `changed`, what a run of the same flow wrote starts nothing. A run started by what another run wrote has `cause: {run, depth}`, and a chain deeper than 8 is refused and logged, so two flows that set each other off stop. `.flows/state/record-triggers.json` holds what was seen, and what is still to be started.

### Webhook

```yaml
# .flows/config.yaml:  secrets: { hook: { env: MY_HOOK_SECRET } }   web: { port: 4400 }
triggers:
  - { type: webhook, secret: hook, inputs: { title: "{{ request.body.title }}" } }
```

`POST /hook/<flow>` on the server of `openflow up` (or `web`, which queues the start for the next host), loopback only; `up` prints the address. The body is JSON, at most 1 MB, with `content-type: application/json`. The caller sends `x-openflow-signature: sha256=<hex HMAC-SHA256 of the body>`, or `authorization: Bearer <secret>`; the page's token is not asked for, and `--read-only` refuses hooks. The answer is 202 with `{run}`. An unknown flow, a flow without a webhook and a wrong signature all get the same 401. `inputs` see `request.{body,query}`; the query is not covered by the signature. Missing or wrong inputs get 400. A repeated `x-openflow-delivery` id starts nothing and answers the first run with `repeated: true`, also after a restart. A flow has one webhook trigger. Reaching the server from another machine needs a tunnel that sends a local `Host` header.

Templates come with no flow or git trigger switched on. `spec-change.yaml` has a commented one that takes over from `incident-triage`.

### Occurrence

```yaml
- { type: occurrence, kind: rent, before: 3d, inputs: { id: "{{ record.id }}", on: "{{ occurrence }}" } }
```

One run for each date of each record of a kind with `repeat:`, `before` it (`3d`, `2wd`, `12h`; default none), counted from the start of the day or the datetime. `inputs` see `record` and `occurrence` (the date, `2026-03-01`). Records with a `done` status start nothing. A date is answered once, also after a restart; a date edited afterwards is a new one. Dates that came due while nothing ran start once, unless the date itself passed more than 7 days ago: a record made ten days before its date, with `before: 30d`, starts at once, and a day already over when the trigger is first seen starts nothing. `.flows/state/occurrences.json` holds what was answered.

### Poll

```yaml
- { type: poll, every: 5m, connection: mail, tool: search, arguments: { folder: inbox },
    items: result.messages, key: item.id, when: "item.unread", inputs: { id: "{{ item.id }}" } }
- { type: poll, every: 1h, connection: desk, get: /tickets, query: { status: open }, key: item.id, inputs: { id: "{{ item.id }}" } }
```

One run per item not seen before. `tool` asks an `mcp` connection, `get` an `http` one (the answer must be JSON). `items` (default `result`) is an expression over the answer that gives the list; `key` tells items apart; `when` and `inputs` see `item`. `arguments` and `query` may use functions such as `{{ today() }}`, and no names. `docs/CONNECT.md` has a worked example.

- The tool must say that it only reads (`readOnlyHint`). For one that says nothing, `effect: read` is your word for it; one that says it writes is always refused.
- The first poll only notes what is there; `backlog: true` starts runs for it too. At most `max` runs a poll (20), the rest at the next. An item that `when` leaves out is looked at again next time.
- Keys, the newest 5,000, are kept in `.flows/state/polls.json` with the runs still to be started, saved in one step before anything starts: an item starts one run, also when the host dies in between. A change of `connection`, `tool`, `get`, `arguments`, `query`, `items` or `key` starts over.
- A failing poll waits twice as long each time, up to a day. From the third failure `openflow needs` (and `polls` of `GET /api/flow/needs`) says so.

`openflow poll <flow>` asks now and shows what the poll triggers of the flow would start, with their inputs, and what would wait for `max`; it starts nothing and remembers nothing (`--json`).

### Calendar address

`openflow calendar key` makes a key and prints `http://127.0.0.1:<port>/calendar/<domain>.ics?key=...` for each domain; `openflow calendar off` turns it off, and a new key ends the old one. It is off until a key is made, is shown once (only its hash is kept), and is served by `up` and `web` to this machine. It lists, as events: the dates shown by the domain's `records` screens with `view: calendar`, and every `deadline` date of open records of the kinds the domain works with (a date a kind repeats on gives each of its dates); where the screen has `until`, the event ends there. An event is a record's title (its id when the title is `personal`) and a date, nothing else. `GET /api/flow/domains/:name/calendar` answers `{made, address}`, null while there is no key; `POST` (write mode) makes or changes the key and answers the address with `?key=`, the only time it holds the key.

## Notifications

```yaml
# .flows/config.yaml
notify:
  - { on: [needs, failed, limit_near], command: [notify-send-openflow] }
  - { on: [needs, failed, succeeded, paused], flows: [spec-change], url: "https://example.test/hook", secret_env: OPENFLOW_HOOK_SECRET }
```

Every host notifies, also the one of `openflow run`. A `command` is run without a shell in the project directory and gets one line of JSON on stdin; exit code 0 is success. A `url` gets it by POST; a 2xx answer is success and redirects are not followed. Both have 10 seconds. With `secret_env` the request carries `X-OpenFlow-Signature: sha256=<hex hmac of the body>`; while the variable is not set nothing is sent there (`validate` and `doctor` warn). Its value is masked like a secret's.

The object is `{id, event, at, project, run, flow, flow_title?, title?, node?, node_title?, index?, status, reason?, options?, assignee?, due?, files?, reminder?, hint}`: `event` is `needs`, `failed`, `succeeded` or `paused`, `reason` of a pause is `owner` or `budget` (a suspended provider asks as `needs` with reason `provider`), `options` are the ids and labels of a decision, and `hint` is the command to type. It never holds prompts, inputs, outputs, logs or error messages. `needs` comes from any run, the others from top-level runs; `flows` matches the run's flow or the flow of its parent. An entry without `on` hears `needs`, `failed`, `paused` and `limit_near`.

`limit_near` is about a level of the daily caps and no run (see Daily caps): `{id, event, at, project, level, name, day_cost_usd, spent_usd, hint}`, with `level` `all`, `provider`, `domain` or `flow`. With `flows`, a target hears of those flows' caps and their domains', and of the caps on everything and on a provider. It is sent once a day for each level, also across a restart of the host.

Delivery never holds up a run. Each event gets up to three tries per target, and is delivered at least once: what was sent or given up is kept in `.flows/state/notify.json`, and a host that starts again sends what is missing, with the same `id`. A target seen for the first time (or changed) hears only what happens from then on. A host that closes gives each untried notification one try and leaves retries to the next one.

`quiet: "22:00-07:00"` at the top of `config.yaml` (in the config's `timezone`) holds every notification and digest until the window ends; a question answered meanwhile is then not sent. Due dates are not held.

### Digest

```yaml
notify:
  - { on: [digest], at: "08:00", command: [send-mail] }
quiet: "22:00-07:00"
```

At `at` each day (or at the next start of a host, when none ran then) the target gets `{id, event: "digest", at, since, project, waiting, failed, spent: {cost_usd, tokens}, over?, rules, text, hint}`: what waits and what of it is late, and since the last digest the runs that failed, the answers of rules and the spend (of attempts that were cut off or stopped late and of evaluations too), and the caps that will be passed by midnight. `text` says it in words. No prompts, inputs or outputs. With nothing to say nothing is sent; `flows` limits it. A target seen for the first time gets its first digest the next time `at` comes. `openflow digest [--days n] [--json]` prints it without sending.

The web page reads and changes `quiet`, the digest entries, `knowledge` and `calendar` (`{days, holidays, hours}`, `null` removes it) through `GET/POST /api/flow/config`, keeping comments and checking the text as reading the file does; a save with a stale `base` is refused. A digest entry from the page takes `on`, `at` and `url`; a command is only written by hand, and command entries stay as they are. `knowledge_files` names the sources kept in `.flows/knowledge/`; a save does not copy them into the config. `converters` is shown and never taken: a converter is a command.

## Answering from a phone

Off until you turn it on. A paired phone lists the questions that wait, shows their text, files and fields, and answers them; it does nothing else. It reaches your computer through [Tailscale](https://tailscale.com), a private network between your own devices: nothing is opened to the internet, and an address opened to everyone (Funnel) is refused.

1. Install Tailscale on the computer and on the phone, with the same account, and turn on MagicDNS and HTTPS certificates for your network.
2. `openflow phone on`, then keep `openflow up` running.
3. `openflow phone add` shows a code to scan with the phone. The phone asks for your fingerprint, face or screen lock and shows a number; say yes at the desk if it is the same.

| Command | Does |
| --- | --- |
| `openflow phone [--json]` | whether it is on, the address, the paired phones |
| `openflow phone on` | lets `openflow up` open `https://<computer>.<network>.ts.net:8443` for the devices of your Tailscale login; the address closes when `up` stops. Needs a terminal |
| `openflow phone add` | pairs one phone. The code works once, for two minutes. Needs a terminal |
| `openflow phone remove <name\|id>` | takes a phone out at once |
| `openflow phone off` | closes the address; the paired phones are kept |

Every answer is confirmed with the phone's fingerprint, face or screen lock, for that question as it was shown: when the question or one of its files has changed, the phone has to read it again. Before you confirm, the page says which steps the answer can lead to that send, publish, delete or merge, and names the programs and agents that can go on, of which nobody can tell what they send. It works this out from the flow, not from what an agent wrote. An answer counts within seconds or not at all, and is refused while no host runs. The journal keeps which phone gave it: `node_decided` has `phone: {id, name}` beside `by: you`.

These stay at the desk: conversations, steps that were cut off, a question with `phone: false`, and one with a required field that is not text, a number, a yes/no or a choice and has no proposed value. Other such fields are shown and sent as proposed.

"Notify me when a question waits" on the page asks the phone's browser for notifications. They say "OpenFlow needs you" and nothing of the project; the browser's push service (Google, Mozilla, Apple or Microsoft) learns only that something was sent. `quiet` holds them.

A phone that is not used for 30 days is taken out. The list is in `.flows/state/phone/`: sandboxed scripts can neither read nor change it, agents' file tools are refused it, and a backup leaves it out. While it is on, they are kept from the `tailscale` command too where that is possible.

One project at a time can be reached from a phone.

`openflow up` looks every 15 seconds that the address still leads to it, and to nothing beside it. If it leads elsewhere, or was opened to the internet, everything is turned off, every phone is removed, and `up` says so: another page at that address could have had a phone confirm something else than it showed. Clear the page's data on the phone before you pair it again. After `up` was killed (not stopped), start it again or run `openflow phone off`: until then the address leads to a port that nobody holds.

If you lose a phone, `openflow phone remove` it, and take it out of your Tailscale network. [docs/THREAT_MODEL.md](THREAT_MODEL.md) says what is defended and what is not.

## Running unattended

`openflow service install [--yes] [--env-file f]` keeps `openflow up` running: a systemd user unit on Linux, a LaunchAgent on macOS, one per project. It prints the file and the commands, asks, then writes and starts it. The unit holds absolute paths of node, openflow and the project, and no keys: settings and keys come as `NAME=value` lines from a file of yours (`~/.config/openflow/<name>.env`, made private, with your `PATH`). A LaunchAgent does not get your shell's `PATH` or keys, only what that file sets. On Linux it stops at logout unless `loginctl enable-linger` allows it to stay. The host writes to `.flows/state/service.log` (5 MB, two older kept), which has the address of the page. `service status` shows the unit, the host, the log and that address; `service remove` takes it out and keeps the env file and the log.

| Command | Does |
| --- | --- |
| `openflow poll <flow> [--json]` | what a poll trigger would start now, starting nothing (see Poll) |
| `openflow calendar [key\|off]` | the calendar address: whether it is on, a new key, or off (see Calendar address) |
| `openflow backup [file]` | `.flows/` into one private file, without `secrets.env` and other `*.env`, caches, the lock and gestures not yet applied; links are not followed. It never overwrites a file |
| `openflow restore <file> [--force]` | puts it back, after checking every file against its hash. Refused while a host runs, and, without `--force`, where there are runs, records that differ, or flows of its own (not in the backup, or different there). Files the backup does not have stay |
| `openflow repair <run>` | cuts a damaged journal after its last good event and keeps the rest beside it (`events.ndjson.cut-<time>`). An unfinished run is left paused: steps whose end was cut run again, and may send their writes twice. Not while a host runs |

## Statistics

`openflow stats [--days n] [--flow f] [--json]` and `GET /api/flow/stats?days=&flow=` give the same figures, read from the journals. The default is 30 days. A run is in the window when the top-level run it belongs to was created in it.

- `total` counts top-level runs, or with `--flow` the runs of that flow. A flow row counts every run of that flow, also those started as a subflow.
- Cost, tokens, waiting time, loop rounds and reviews of a row include the subflows of its runs. So the rows of the flows do not add up to the total.
- `success rate` is succeeded / (succeeded + failed). Cancelled and unfinished runs are left out.
- `median` and `p90` duration are nearest-rank percentiles of `ended_at - started_at` over succeeded and failed runs, waiting for people included; after a retry, from the first start. A retry resets `started_at`, which timeouts count from, and keeps the first one in `first_started_at`.
- `waiting` adds up, for every question to a person (interrupted nodes too), the time from `node_waiting` to `node_decided`, or to the end of the run or the reset of the node, or to now while it is open. Questions open at the same time count each.
- `cost` and `tokens` add up what providers reported on attempts, retries and loop visits included.
- `loops` counts loop edges taken.
- `first pass` is over runs in which a node with `independent_of` reached its first result: the share where each such node succeeded and took no loop edge then.
- A node row has `runs` (runs that started it), `visits`, `attempts`, `failed` attempts, median and p90 duration of succeeded and failed attempts, waiting and cost. A `flow` node has no cost of its own; it is in the rows of the child flow.
- A model row counts the attempts of agent nodes by the model they used; `(provider default)` when none is known.
