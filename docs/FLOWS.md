# OpenFlow: flows, runs and the engine

A flow is a graph. Its nodes run agents, scripts, people or other flows; its edges decide what comes next. One instance runs any number of flows at once. Definitions and history are plain files in the repository, under `.flows/`. The shapes are in `src/flow/types.ts`.

The reference is in parts, one for each subject. This page is where to start: the files, a flow, values, expressions and what a flow keeps. The rest:

| Part | What it says |
| --- | --- |
| [How a run moves](flows/running.md) | What the engine does with a run: visits, loops, retry, worktrees, artifacts, budgets and caps. |
| [Agents and models](flows/agents.md) | Roles, conversations and proposals, what an agent may see and do, who may review whom, providers and models. |
| [People and waiting](flows/people.md) | Questions and who answers them, waiting for a time or for something outside, rules that answer, answering from a phone. |
| [Connections and secrets](flows/connections.md) | `http` and `tool` nodes, secrets, and agents that use connections. |
| [Files, documents and knowledge](flows/files.md) | Reading and writing files and tables, documents of all kinds, and passages found for an agent. |
| [Records](flows/records.md) | What outlives a run: kinds, records, their history, import and export, personal data. |
| [Triggers](flows/triggers.md) | What starts a flow: a schedule, a file, a record, a webhook, a date, a poll, git, another flow. |
| [Domains and screens](flows/screens.md) | Groups of flows and what the page and the terminal show of them. |
| [Testing a flow](flows/testing.md) | Test cases without a model, a dry run, and evaluation with one. |
| [Packs](flows/packs.md) | Installing, updating and removing a field of work. How to write one is in [PACKS.md](PACKS.md). |
| [Running OpenFlow](flows/operating.md) | The command line, safety, notifications, running with no terminal open, and statistics. |

## Files

| Path | Content | In git |
| --- | --- | --- |
| `.flows/config.yaml` | providers, named models, model families, limits, sandbox, connections, secret names, other repositories, people | yes |
| `.flows/secrets.env` | secret values, see [Connections](flows/connections.md#connections-secrets-http-and-tool-nodes) | no |
| `.flows/flows/<name>.yaml` | one flow per file; the file name is the flow name | yes |
| `.flows/domains/<name>.yaml` | a group of flows and its screens | yes |
| `.flows/kinds/<kind>.yaml` | what a record of a kind holds, see [Records](flows/records.md) | yes |
| `.flows/records/<kind>/<id>.md` | one record | yes |
| `.flows/records/<kind>/<id>.log.jsonl` | its notes and changes | yes |
| `.flows/prompts/`, `.flows/scripts/`, `.flows/skills/<name>/SKILL.md` | what nodes refer to | yes |
| `.flows/roles/<name>.md` | a role an agent or chat node takes, see [Roles](flows/agents.md#roles) | yes |
| `.flows/.gitattributes` | written by `init`: the history of records merges as a union (`records/**/*.log.jsonl merge=union`) | yes |
| `.flows/tests/<flow>.yaml` | the test cases of a flow, see [Testing a flow](flows/testing.md) | yes |
| `.flows/rules.yaml` | rules that answer questions, see [Rules that answer](flows/people.md#rules-that-answer) | yes |
| `.flows/packs.lock` | the installed packs and the hash of each of their files, see [Packs](flows/packs.md) | yes |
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

`budget: { cost_usd, tokens }` on a flow limits what one run of it may spend, and `max_cost_usd` on an agent or chat node what one attempt may; see [Budgets](flows/running.md#budgets). `one_at_a_time` keeps two runs for the same thing apart; see [One at a time](flows/running.md#one-at-a-time). An agent node takes `access: read`, `access: none` or `access: { files }`; see [Read-only agents](flows/agents.md#read-only-agents), [Agents without tools](flows/agents.md#agents-without-tools) and [Agents that read named files](flows/agents.md#agents-that-read-named-files). `effort` sets how long its model may think.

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

Scope: `inputs`, `nodes.<id>.output|status|error|visit|worktree|failed|artifacts|messages|cost_usd`, `run.id|flow|cost_usd` (see [What a run has cost](flows/running.md#what-a-run-has-cost)), `state.<key>` (see [Keeping things between runs](#keeping-things-between-runs)), `item` and `index` under `for_each`, and on an edge `output`, `status` and `error` of the source node.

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
| `gist(text)` | what a message says without what differs each time, so that two alerts that say the same can be told: `Disk 91% full on db-1 at 11:02` gives `disk full on db-1 at`. Lower case, accents off; dates, times, durations, numbers (also with `%` or a unit, joined or after a space: `4.5GB`, `512 MB`), UUIDs and hexadecimal strings of 8 or more with a digit are dropped; punctuation becomes a space. Names with a digit (`db-1`, `http2`) and IP addresses stay. At most 200 characters, from the first 10,000; nothing gives `''` |
| `or(a, b, ...)` | the first that is not `null`, empty text or an empty list |
| `difference(a, b)`, `count(list, key, value)` | the items of `a` that are not in `b`; how many items have that value |
| `md_table(rows)`, `md_table(rows, columns)` | a list of maps as a Markdown table, for a document |
| `is_workday(d)`, `add_workdays(d, n)`, `workdays_between(a, b)` | by `calendar:` of the config (else Monday to Friday); `add_workdays` keeps the time of day, and `workdays_between` counts after `a` up to `b`, so it undoes it |
| `add_workhours(d, n)`, `workhours_between(a, b)` | working hours by the same calendar; `n` may be a fraction or negative, and the result is a datetime with its offset, as `now()` gives. Time outside working time does not count (without `hours`, a working day counts whole). `workhours_between` gives at most 2 decimals, negative when `b` is earlier, and undoes `add_workhours`. A plain date means its start |
| `money(x, 'EUR')` | `1,234.50 EUR`, with the currency's decimals; `null` for a missing amount |
| `doc_text(output)`, `doc_text(output, 'words for a scan')` | what a `file` node read, whatever the format, as text for a prompt: the text of a document, a mail with its headers, a table in Markdown, a page with its front matter, the files of a `glob` under their paths. A scan nobody read gives `See the attached file.`, or the words given |
| `totals(list, 'fields.amount', 'fields.currency', 'EUR')` | the sum in each currency, as `[{currency, amount, count}]`: amounts in two currencies are never added together. The last word is the currency of an item that names none. `lines(totals(...), '{amount:money currency}')` writes them |
| `xml(x)` | a value to put inside XML, with `&`, `<`, `>` and quotes written as XML wants them |
| `lines(list, 'text with {name}')` | one line of text per item: `{name}` is a key of the item (a dotted path), `{.}` the item, `{price:money EUR}` an amount (`{price:money currency}` takes the code from a key), `{due:date}` a day as `5 Mar 2026`, `{starts:time}` as `5 Mar 2026, 14:30` (a day without a time has none), `{name:xml}` a value inside XML, `{name|none}` what to write for an empty one |
| `cited(text, passages)` | the addresses a text names that are not among the passages, see [Knowledge](flows/files.md#knowledge) |
| `matches(kind, {email, phone, name})` | the records that may be about that person, see [One person in two records](flows/records.md#one-person-in-two-records) |
| `today()`, `now()`, `date(x)`, `is_date(x)` | `2026-03-05`, `2026-03-05T09:00:00+01:00`, the day of a date or datetime, and whether text is one (check what an agent gives before a date field takes it) |
| `day(d)`, `day(d, 'fr')` | a day for people: `30 November 2026`, or in that language; `null` for a missing date |
| `at_zone(d, 'Asia/Tokyo')` | the same moment as the clock shows it there, with its offset: `2026-03-05T17:00:00+09:00`. `format_date` and `day` read it back in the flow's zone, so print Tokyo's clock with `slice(at_zone(d, 'Asia/Tokyo'), 11, 16)` |
| `occurrences(record, from, to)`, `next_occurrence(record, after)` | the dates of a record whose kind has `repeat:` (see [Records](flows/records.md)): those from `from` to `to`, at most 500, and the first on a later day than `after`, or `null` |
| `add_days(d, n)`, `add_months(d, n)`, `days_between(a, b)`, `format_date(d, pattern)` | calendar days; `add_months` gives the last day of a shorter month (31 January and 1 is 28 February); a datetime keeps its time of day across daylight saving. Pattern: `yyyy yy MMMM MMM MM M EEEE EEE dd d HH H mm ss`, text in `[brackets]` as written |

A readable date is `day(d)`, or `format_date(d, 'd MMM yyyy')` for another shape. A list is at most 10,000 items. A value a function cannot use fails with a message naming the function; a missing list is empty and a missing date gives `null`. Dates are `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, with seconds and a zone if wanted, and are days of the flow's time zone (see [Time zones](#time-zones)). `now()` and `today()` are read once when a node starts and journaled with it, so a replay gives the same values. An unknown function or a wrong number of arguments is a validation error.

### Time zones

`timezone: Europe/Paris` in `config.yaml`, and in a domain file for its flows. The domain wins, then the config, then the zone of the machine. A called flow with no domain of its own keeps the caller's zone, and a flow in two domains with different zones uses the first by name (`validate` warns). A run keeps the zone it started with. An unknown zone is an error that names the nearest.

It is the zone of `today()`, `now()`, `day()`, `format_date` and the other date functions, of a datetime written without a zone (also in the calendar address, which gives the right moment), of cron schedules, working hours, `due`, `wait.until` and domain screens. The midnight of daily caps, `quiet` and the `at` of a digest go by the config's alone. `GET /api/flow/config` and the domain payload give `timezone`.

Working hours are hours of the zone's clock, and on a day it changes, those that really pass count. When the clocks change, a time of day that does not exist is the one as long after the jump (02:30 becomes 03:30), and of a time that comes twice the first is meant: a schedule runs once. A cron that names every hour keeps running every real hour.

## Keeping things between runs

```yaml
- { id: mark, type: set, values: { last_seen: "{{ now() }}" }, save: [last_seen] }
```

`save` keeps those keys of the node's output when it succeeds, in `.flows/state/flows/<flow>.json`; later runs read them as `state.last_seen` (`null` when unset). A run reads the file when it starts and keeps that view, also after a retry; what it saves itself is seen by the next run. `save` cannot go with `for_each`.

`for_each: { items, when: "item.open" }` runs the node only for the items for which `when` (over `item` and `index`) is true: another is skipped, its output null at its place, and an item that `needs` it does not wait for it. `once` is different:

`for_each: { items, once: "item.id" }` leaves out the items whose value an earlier run of this flow already finished, so a schedule that polls a list handles each entry one time. Only items that succeeded count, and equal values count once. Up to 5,000 values per node are kept, the oldest dropped. An item that another run of this flow is still at (at work, or its question open) is left out too, and what `needs` it waits with it; when that run is cancelled or its item fails, a later run takes it up. An item whose called flow `one_at_a_time` kept from starting is not finished. Delete the file to start over.
