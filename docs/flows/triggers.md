# Triggers

What starts a flow: a schedule, a file, a record, a webhook, a date, a poll, git, another flow. Part of the [reference](../FLOWS.md).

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
