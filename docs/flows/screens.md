# Domains and screens

Groups of flows and what the page and the terminal show of them. Part of the [reference](../FLOWS.md).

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

Keys: `version`, `title`, `description`, `color` (a name or `#rrggbb`), `flows`, `screens`, `timezone` (see [Time zones](../FLOWS.md#time-zones)). The file name is the domain name. A flow may be in several domains. An unknown flow or key is an error; `openflow validate` checks domains too. A flow file takes `screens:` as well, checked against its own inputs and nodes. Without `screens`, a flow has `graph`; a domain has `board`, `graph`, `needs` and `connectors`.

Every screen takes `id` (default: its type), `type`, `title` and, in a domain, `flows` (a subset of the domain's).

| Type | Keys | Shows |
| --- | --- | --- |
| `board` | `columns: [{id, title, status, nodes, when}]`, `card: [{title, value, format, unit}]` | one card per run, at most 50 sent per column, with the exact count. `card` adds at most 6 values to each card |
| `graph` | `flow` | a domain: the flows, their subflow calls, their flow triggers and the records they hand on (`via task`: one flow writes a `task`, another has a `record` trigger on it), with run counts. A step that gives a status the trigger does not ask for draws no line. A flow, or with `flow:`, its nodes and edges |
| `timeline` | `days` (7) | runs that are still going or ended in the window, at most 200 |
| `table` | `columns: [{title, value, format, unit}]` | the newest 100 runs, one expression per cell, cut to 200 characters |
| `needs` | | decisions, writes an agent asks to make, interrupted nodes and runs paused over their budget, in child runs too |
| `records` | `kind`, `view` (`table`, `board`, `calendar`, `tree`), `columns` (fields), `where`, `group_by`, `date_field` | the records of a kind, the newest 1000 of a longer list. A board groups by `group_by` (`status`), with the newest 100 of a column and the count of all; a calendar has every record of the weeks shown and uses `date_field` (`created_at`), and with `until: <date field>` a record spans the days up to it (a stay, a lease); a tree hangs on a link to the same kind |
| `figures` | `kind`, `where`, `figures`, `by`, `measure` | sums and counts over the records of a kind, and a bar per group or period |
| `connectors` | | per flow: providers and models, skills, scripts, prompts, subflows, triggers, notify targets and command binaries, each `ok`, `missing` or `problem` |
| `metrics` | `days` (30) | runs, success rate (succeeded out of succeeded and failed), median duration, cost, per day and per flow; and, from 5 runs in each, those against the `days` before, each figure with its guard and a verdict ([Statistics](operating.md#statistics); the median is the one the screen shows) |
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

A run summary (`RunSummary`) has `usage` (the run's own attempts) and `usage_total` (subflows included; `GET /api/flow/runs/:id` answers it beside `run`), `first_started_at` (only after a retry), `after` (the run that set it off), `chain` (`{runs, usage}`: how many runs it set off, directly or not, and what all have used with this one; `GET /api/flow/runs/:id` adds `count` and `next`, the newest 50 of those that came straight after it), `flow_title`, `def_hash` (of the pinned definition), `steps` (node id to status) and `track` (edge id to status). `GET /api/flow/runs/:id/events` puts values stored beside the journal back, up to 8 MB per reply; past that they stay `{"$file": path}`. The first one of a reply is always put back, so `after=<seq - 1>` reads any event whole.

Saving a flow and `POST /api/flow/validate` run the checks of `openflow validate` with the unsaved text in place of the file: subflow inputs, cycles, flow triggers, cron expressions and the commit warning. Only errors of that flow refuse a save; errors it would cause in other flows are warnings that name them.

Payloads (`DomainsPayload`, `DomainPayload`, `ScreenPayload` in `web/contract.ts`) hold titles, statuses, ids, times and counts, never prompts, outputs or logs; table cells, card values and documents are what the screen asked for. `GET /api/flow/domains`, `/api/flow/domains/:name`, `/api/flow/screens/<flow|domain>/:owner/:id`. A change to a domain file sends the `flows` stream event.

`GET /api/flow/domains/:name` also has the file's `source` and `hash`, for a file that does not load too, so it can be fixed. `PUT /api/flow/domains/:name` `{source, base_hash}` saves it by the rules of saving a flow: write mode only, a domain name, no link out of the project, `409 domain_changed` when the file is no longer the one read (omit `base_hash` to create it), `422 invalid_domain` with `problems` when it has errors, and the file is replaced in one step. The reply is `{domain, hash}`. `POST /api/flow/domains/:name/validate` `{source}` answers `{domain}` as the unsaved text would read.

`openflow domains`, `openflow domain <name>` and `openflow board [domain|flow]` show the same in a terminal; `--json` prints the payload. `domain` also takes the title of a domain, or the pack that brought it. `board` with no name covers every flow.
