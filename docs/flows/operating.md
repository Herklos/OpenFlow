# Running OpenFlow

The command line, safety, notifications, running with no terminal open, and statistics. Part of the [reference](../FLOWS.md).

## Command line

`status` and `needs` name the failed items of a fan-out, with the `log <run> <node> --index <n>` that shows why.

While a list runs, `run` and the commands that follow a run say how far it is (`tests: 30/40 items`), at most ten times however long it is, and each failed item at once with its name and why. With `--json` they do not.

`openflow --help` lists the commands by what you want to do, one line each, and `openflow <command> --help` prints one. A mistyped command or flow name is answered with the nearest one.

A run is named by its id, by a unique start or end of it, or by `last` (the newest top-level run). `status` with no run says how the project stands: whether a host runs, what needs you, what is open and what ended last. `runs --limit n` gives the newest n.

Every command that only reads takes `--json`: `list`, `show`, `runs`, `status`, `needs`, `files`, `verify`, `roles`, `packs`, `rules`, `doctor`, and `records`, `stats`, `models` and the rest. `log` prints text as it is.

`run <flow> name=value...` takes inputs as arguments (also `--input k=v` or `-i k=v`, and `--input-file`). A missing or unknown input prints the usage line of the flow with the type, default and description of each input, and a misspelled one the name that is close (`validate` does so too).

With no host running, `decide`, `resume` and `retry` start one for that run (it fires no schedules), apply the gesture, follow the run from its top to its end or to the next question, and exit with the codes of `run`: 0 succeeded, 1 failed, 3 waiting for a person. A run that only waits for a date more than 5 minutes away is left: they say until when, exit 3, and `openflow up` carries it on (`run` does the same). A run of a flow without `outputs:` prints the output of its last node in short: a record as its id and title, a text as its first line, a list as its count and, for the first items that passed, their name and last line (`item 2 (docs): 14 passed`). When a list fails the run, the items that failed come first, each with its error and its `log` command. Like `run`, that host also carries the other unfinished runs and waits for them. `pause` and `cancel` apply and return without starting any node. `--detach` queues the gesture for the next host instead (exit 2). With a host running, gestures go to it as before. A gesture the run cannot take is refused before anything is queued: `retry` of a run that has not ended, `resume` of one that is not paused, `pause` or `cancel` of a finished one. With no host, a subflow run cannot be paused: pause its parent.

When another host runs (`openflow up`, or another `openflow run`), these commands hand their run to it and follow. If that host stops, they wait 3 seconds for it to come back, then carry the run on themselves.

`decide <run> <choice>`, with no node, answers the question of the run or of its subflows when only one waits. For a question asked inside a subflow, the parent run also takes its node's name or the flow node that called (`--index` picks the item of a `for_each` node); when more than one waits, the command of each is printed. `status <run>` shows the duration, model, tokens and cost of each node (`mock, asked as <model>` where the mock provider answered) (subflows included, and in the total of the run; the duration counts from the first start, also after a retry), the run that set it off and how many runs it set off, with what all of them cost, and under `next:` the commands that move the run on, those of questions asked in its subflows included. A step tried more than once in its current visit adds how many attempts and the time, tokens and cost of the last one after those figures (`(2 attempts, last 3m55s  183854 tokens  $0.2397)`); a list that ran once per item does not. `log <run> <node>` prints the log, or with `--prompt` or `--output` what the agent was asked and what the node returned; `--visit n` picks an earlier visit. `needs` prints each question in full with its command (a pick between proposals by its first line), and so does the end of a `run` that waits, before the command. `status` and `digest` show the first line of a question. `run <flow> --help` lists that flow's inputs (type, required, options, description) with an example command. `list` shows required inputs, triggers and the last run of each flow. `show <flow> --mermaid` prints the graph as Mermaid; `show <run> <node>` lists the files beside a question.

`talk <run> [node]` holds the conversation of a `chat` node in the terminal: type a message, `/done` or another option id (words after it are a note), `/retry` after a failed turn, or `/quit` to leave it waiting; lines may be piped in. `say <run> [node] "text"` sends one message and, like `decide`, carries the run on and prints the reply, also while another host runs the flow (exit 3 while it is the person's turn). `run` in a terminal also asks at a conversation. The gesture is `say {run, node, index?, text}`, also for the web.

`add` and `packs` are under [Packs](packs.md).

Inside a git worktree that has its own `.flows/`, `validate` and `test` check that copy, not the main checkout's, and say so; every other command works on the main checkout. `run`, `up` and `web` say so there: a run uses the flows and the files of the main checkout, not those of the worktree.

`new <flow>` writes a small commented flow that validates and runs; `new <flow> --from <other>` copies one of the project's flows; `new --kind <name>` writes a small commented record kind (see [Records](records.md)).

`schema` prints the JSON Schema of a flow file, and `schema --write` writes it to `.flows/flow.schema.json`. An editor with the YAML language server (the YAML extension of VS Code, for one) then completes the keys of each step, says what they mean and underlines a wrong one. It is told which files it is for by a first line `# yaml-language-server: $schema=../flow.schema.json` in a flow, or for all flows by the setting `"yaml.schemas": { ".flows/flow.schema.json": ".flows/flows/*.yaml" }`. It knows one file at a time: what depends on other files, on templates or on two keys at once is checked by `validate`. Write it again after an update of openflow.

`init --provider <opencode|claude|codex|gemini|mock>` sets `default_provider`, uncommenting the block of a command provider. Without it, a new config gets the first of those CLIs found on PATH (else `mock`) and `init` says which; an existing choice is kept. The flags of `codex` and `gemini` are not checked. A new config for `claude` names its aliases under `models:` (builder `sonnet`, reviewer `opus`, writer `sonnet`), which are one maker: a review with `independent_of` needs another provider. For `codex` and `gemini` the block is commented out, to be filled in. The `mock` provider answers with the smallest value that fits, so lists are empty; `mock: { type: mock, items: 1 }` puts that many items in each, and `cost_usd: 0.05` makes each reply cost that, so money limits can be tried without a model.

## Safety

Agents and sandboxed scripts cannot write `.flows/`. Gestures come from the CLI, the web page in write mode, or the owner agent; an agent node cannot decide a human node. Text from inputs, outputs and people is data.

`openflow doctor` fails on a problem of a provider that an agent node names, and only warns about one no flow uses. It also lists problems of `rules.yaml` and says whether the service of Running unattended is installed: that is a warning when a flow has a trigger or an answer at a due date, because after a restart of the computer nothing starts it. It warns when a project was set up by another version of openflow, and names files of `init` that are missing: `openflow init` brings both up to date.

## Notifications

```yaml
# .flows/config.yaml
notify:
  - { on: [needs, failed, limit_near], command: [notify-send-openflow] }
  - { on: [needs, failed, succeeded, paused], flows: [spec-change], url: "https://example.test/hook", secret_env: OPENFLOW_HOOK_SECRET }
```

Every host notifies, also the one of `openflow run`. A `command` is run without a shell in the project directory and gets one line of JSON on stdin; exit code 0 is success. A `url` gets it by POST; a 2xx answer is success and redirects are not followed. Both have 10 seconds. With `secret_env` the request carries `X-OpenFlow-Signature: sha256=<hex hmac of the body>`; while the variable is not set nothing is sent there (`validate` and `doctor` warn). Its value is masked like a secret's.

The object is `{id, event, at, project, run, flow, flow_title?, title?, node?, node_title?, index?, status, reason?, options?, assignee?, due?, files?, reminder?, hint}`: `event` is `needs`, `failed`, `succeeded`, `paused` or `restarted`, `reason` of a pause is `owner` or `budget` (a suspended provider asks as `needs` with reason `provider`, and a run with a damaged journal with reason `damaged`), `options` are the ids and labels of a decision, and `hint` is the command to type. It never holds prompts, inputs, outputs, logs or error messages. `needs` comes from any run, the others from top-level runs; `flows` matches the run's flow or the flow of its parent. An entry without `on` hears `needs`, `failed`, `paused` and `limit_near`.

`limit_near` is about a level of the daily caps and no run (see [Daily caps](running.md#daily-caps)): `{id, event, at, project, level, name, day_cost_usd, spent_usd, hint}`, with `level` `all`, `provider`, `domain` or `flow`. With `flows`, a target hears of those flows' caps and their domains', and of the caps on everything and on a provider. It is sent once a day for each level, also across a restart of the host.

`restarted` says that the host was away and is not in the default list: `{id, event, at, from, to, how, steps_cut, waiting, starts_missed, hint}`, with `how` `cut` (a crash, a kill or a power cut), `stopped` or `slept`, and `waiting` the cut steps that ask a person. See [After a stop](#after-a-stop).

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

## Running unattended

`openflow service install [--yes] [--env-file f]` keeps `openflow up` running: a systemd user unit on Linux, a LaunchAgent on macOS, one per project. It prints the file and the commands, asks, then writes and starts it. The unit holds absolute paths of node, openflow and the project, and no keys: settings and keys come as `NAME=value` lines from a file of yours (`~/.config/openflow/<name>.env`, made private, with your `PATH`). A LaunchAgent does not get your shell's `PATH` or keys, only what that file sets. On Linux it stops at logout, and starts at login only, unless `loginctl enable-linger` allows it to stay: `install` asks whether to run that. It is a setting of your whole account, so `--yes` does not cover it. A LaunchAgent starts when you log in. The host writes to `.flows/state/service.log` (5 MB, two older kept), which has the address of the page. `service status` shows the unit, the host, the log and that address; `service remove` takes it out and keeps the env file and the log.

| Command | Does |
| --- | --- |
| `openflow poll <flow> [--json]` | what a poll trigger would start now, starting nothing (see [Poll](triggers.md#poll)) |
| `openflow calendar [key\|off]` | the calendar address: whether it is on, a new key, or off (see [Calendar address](triggers.md#calendar-address)) |
| `openflow backup [file]` | `.flows/` into one private file, without `secrets.env` and other `*.env`, caches, the lock and gestures not yet applied; links are not followed. It never overwrites a file |
| `openflow restore <file> [--force]` | puts it back, after checking every file against its hash. Refused while a host runs, and, without `--force`, where there are runs, records that differ, or flows of its own (not in the backup, or different there). Files the backup does not have stay |
| `openflow repair <run>` | cuts a damaged journal after its last good event and keeps the rest beside it (`events.ndjson.cut-<time>`). An unfinished run is left paused: steps whose end was cut run again, and may send their writes twice. Not while a host runs |

### After a stop

A crash, a power cut or a sleep loses no run. A host notes each minute that it is alive (`.flows/state/host.json`). When it starts again, or wakes after more than 5 minutes, it says from when to when it was away, which steps were cut and how many scheduled starts were missed: in its log, for a day in `status` and on the page, and to targets with `restarted`. A stop by a person with nothing cut or missed is not reported. What happens to the steps is in [Agents](agents.md#after-a-stop), and to the schedules in [Triggers](triggers.md).

- State files are written to the disk before they take their name, so a power cut leaves the old or the new one. One that still cannot be read is not taken for a first start in silence: it is set aside as `<file>.broken-<time>` in `.flows/state/`, and `needs`, `status` and the page say what may be missing. `openflow needs --leave <file>`, or **I have seen it** on the page, deletes it.
- `keep_awake: true` in `config.yaml` keeps the computer from falling asleep by itself while a run is at work, with `caffeinate` on macOS and `systemd-inhibit` on Linux. A run that only waits does not count. Closing the lid still puts it to sleep.
- OpenFlow receives nothing while it is down, and keeps no second copy on another machine: `openflow backup` is yours to run.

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
- `previous` of `total` and of a flow row holds `runs`, `succeeded`, `success_rate`, `first_pass_rate`, `median_ms`, `waiting_ms`, `cost_usd` and `loop_rounds` of the period of the same length just before. It is left out when that period had no runs.
- `pairs` of the same rows hold a figure against that period together with the one that guards it, so that a gain is one only when its guard holds: `median_ms` by `first_pass_rate` (by `success_rate` when that fell, since a run that fails ends sooner), `cost_per_success_usd` (all cost of the runs, by the ones that succeeded) by `success_rate`, and `runs` by `success_rate`. Each has `now`, `before`, `guard_now`, `guard_before` and a `verdict`: `better` (the figure improved, the guard holds), `not a gain yet` (the figure improved, the guard fell), `worse` (the figure got worse, or stayed and the guard fell) or `same`. A figure within 2% of what it was is the same; a guard holds while it fell by less than 2 points. Nothing is said with under 5 runs in either period, when a figure or a guard has nothing to be computed from, or of the cost of runs that cost nothing. The text says each in a line under `against the 30 days before`.
- A node row has `runs` (runs that started it), `visits`, `attempts`, `failed` attempts, median and p90 duration of succeeded and failed attempts, waiting and cost. A `flow` node has no cost of its own; it is in the rows of the child flow.
- A model row counts the attempts of agent nodes by the model they used; `(provider default)` when none is known, as for a command without `{model}`.
