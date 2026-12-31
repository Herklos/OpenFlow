# People and waiting

Questions and who answers them, waiting for a time or for something outside, rules that answer, answering from a phone. Part of the [reference](../FLOWS.md).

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

The output is `{arrived: true, record}`, `{arrived: true, result}` or `{arrived: true, file}`. `up_to` is a duration (`3d`, `2wd`, `4wh`) or a date; when it has passed the run goes on with `arrived: false` and `null`. Branch on it: `{ from: paid, to: remind, when: "!output.arrived" }`. Without `up_to` it waits for as long as it takes. (`timeout` makes the step fail instead.)

- What is there already counts, also what came while no host ran: a run whose `up_to` passed meanwhile is looked at once more before it goes on without it.
- A host looks once a second at records and files, and asks a service every `every`. The run holds no place, and a restart does not start the wait again. A paused run goes on waiting.
- A service that does not answer is asked again, less and less often, at most 10 minutes apart. From the third failure, and at once for a mistake that will not go away by itself, `status` and the page say so.
- Something that calls OpenFlow, such as a payment service, starts a flow with a `webhook` trigger. Let that flow change a record, and the waiting run sees it, whichever came first. The same goes for an alert that is resolved, and for a mail that a flow reads and files.
- `openflow run` stays for 5 minutes, then leaves the wait to `openflow up`. `openflow test` takes it as arrived: `{output: {arrived: false}}` tries the other way. A dry run takes the record or the file as it is now.

A `human` node also takes:

| Key | Meaning |
| --- | --- |
| `assignee`, `except` | who is asked, and who may not answer; see [More than one person](#more-than-one-person) |
| `due` | a duration from the question (`2d`, `2wd` in working days, `4wh` in working hours) or a date, as written or from a template (`"{{ item.urgent ? '4h' : '2d' }}"`); a plain date is due when that day is over |
| `remind` | a duration (`4h`, `1wd`, `2wh`) or a date; sends one more `needs` notification with `reminder: true` |
| `on_due` | the option taken by itself when `due` passes, with `by: due` and the fields' defaults. Without it the question stays open and is shown as late |
| `phone` | `false` keeps the question at the desk: a paired phone is told only that one waits, and in which step (see [Answering from a phone](#answering-from-a-phone)) |

A field's `default` may be a template, rendered when the question is asked, so the person edits a proposed value instead of typing it again: `amount: { type: number, default: "{{ nodes.read.output.amount }}" }`. A value that does not fit the field (wrong type, format or `enum`), is empty or cannot be computed is left out, and the question still opens. `on_due` does not accept a templated default as filling a `required` field.

An option may have `when`, an expression read when the question is asked (with `item` and `index` under `for_each`): `{ id: pay, when: nodes.read.output.amount < 1000 }`. One whose `when` is false is not offered, to a person, to `on_due` (the question then stays open and is shown as late) or to a flow test. With none left the node fails with `no_options`.

An option may also have `requires: [field, ...]`, such as `{ id: reject, requires: [reason] }`: choosing it needs those fields filled in (empty text and an empty list do not count), otherwise the answer is refused and nothing is journaled. The option in the question carries `requires`, so a page can show it. An `on_due` option that requires a field needs a default written out for it.

Working days are set once for the project:

```yaml
# .flows/config.yaml
calendar: { days: [mon-fri], holidays: [2026-12-25], hours: "09:00-18:00" }
timezone: Europe/Paris   # see Time zones
```

All three are optional. `2wd` after a moment is the same time of day two working days on; a moment outside working days or `hours` counts from the next opening, so what is asked on a Saturday is not late on a Sunday. `4wh` counts only time inside working time: with `hours: "09:00-18:00"`, `4wh` after Friday 16:00 is Monday 11:00, and after Friday 14:00 it is Friday 18:00, the closing time. Without `hours` every hour of a working day counts. On a day the clocks change, the hours that really pass between opening and closing count. A run keeps the calendar it started with.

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

- `assignee` holds an id, a name or a group, in capitals or not; also from a template. Only those may then answer, or speak in a `chat`. A name that nobody in `people` has lets nobody in, and `validate` says so where it can read it. When that leaves nobody, or `except` takes out the only one asked, those with `manage: true` may answer, unless `except` names them too. The same holds for an `assignee` that turns out empty, such as the owner of a record that has none. `anyone` asks everybody: `"{{ or(item.fields.who, 'anyone') }}"`.
- `except` keeps people out. `run.by` is the id of the person who started the run (or the run that called it), and null when a trigger did, or when it is not known who. A field such as `{{ inputs.submitted_by }}` does the same for what came in as a record.
- With `approvals: 2` the first yes leaves the question open and shows who gave it. It counts for the values that were approved: when the next person changes a field, the approvals start again from theirs. One answer that needs no more people ends the question at once. The output has `approvals: [{by, at, note}]` beside `by`, the last of them. A rule, a due date and the owner agent cannot give such an answer.
- `approvals: { of: 2, alone: true }` is for a flow that must also work for somebody who works alone. While the config names no people, the one owner is enough: `validate` does not warn, and the question is asked as if the option had no `approvals`, so the output has no `approvals` either. With `people:` it is exactly `approvals: 2`. A rule, a gateway, `on_due` and the owner agent can not give such an answer in either case. A question that is open when `people:` is added keeps what it was asked with.
- Several people are told of a question by its notification, which names the `assignee`.

**A field that names a person.** A field of a `human` step, or an input of a flow, with `person: true` takes one of the people, so that `except` or `assignee` made from it names somebody: `claimant: { type: string, person: true }`. It goes with `type: string` alone (no `format`, `enum` or `kind`), and not on the fields of a kind. What follows is about a field; [an input](#an-input-that-names-a-person) is checked when the run starts.

- With `people:`, the answer holds the id or the name of exactly one person, in capitals or not, and the id is what is kept. A group, a name nobody has and a name two people have are refused (`invalid_fields`), with the people that can be named. A proposed value is checked like a typed one. An empty value is as for any field.
- The people are those of the config when the answer is given: one added while the question is open can be named.
- Without `people:`, and in a test case or a dry run, any text is taken. A due date leaves out a proposed value that names nobody.
- A record typed by hand and a question that was asked before the field had `person: true` hold what was written. An `assignee` made from a name that nobody has still goes to those with `manage: true`.

#### An input that names a person

With `people:`, an input with `person: true` that has a value is the id or the name of exactly one person when the run starts, and the run gets the id. Anything else is refused (`invalid_inputs`, naming the input) for a person on the page or on the command line, an agent and a flow that calls a flow. An empty value is as for any input; without `people:`, and in a test case or a dry run, any text is taken. `validate` warns of a `default` that names nobody.

A start by a trigger (schedule, webhook, git, files, record, poll, occurrence or another flow that finished) is not refused, since the run is what holds the thing the trigger saw: a value that names one person becomes the id, any other is kept. So `by: "{{ record.updated_by }}"` still works where it is `owner` or the id of a run. A flow called with such a value is held to the rule like any call, so its node fails: give a trigger's text to a called flow's `person` input only when it is always one of the people. No built-in pack does. A start that a trigger was refused, and that somebody starts as it is offered on the page or by `openflow needs`, takes the values of the trigger too.

A run is checked when it is made. One that was waiting, or is retried, keeps its inputs as they are; a called flow that has to be started anew by the retry is checked.

**Signing in.** `openflow people` lists the people and says who you are. On the command line you are the person whose `login` is your account on the machine, or the one whose key is in `OPENFLOW_KEY`. `openflow people key ben` makes a key and prints it once, with the address that opens the page as Ben: `http://127.0.0.1:<port>/#t=<key>`. Making another ends the last one, and so does `--remove`. The address that `openflow up` prints belongs to whoever started it.

On the page everybody who signs in sees everything, starts, pauses, cancels and retries runs, changes records and answers their own questions. The journal of a run keeps who did each of these. Changing flows, kinds, domains, settings and rules, installing packs, running evaluations, and merging or forgetting records take `manage: true`. The page shows who has already said yes, and why you may not answer.

The page listens on this computer only. From another one, reach it through a tunnel such as `ssh -L 4400:127.0.0.1:4400 <computer>`, with the same port on both sides (`web: { port: 4400 }`); a page opened with another port says which one to use. A page without a valid key asks for one, and **Settings > You** signs this browser out, in all its tabs.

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

If you lose a phone, `openflow phone remove` it, and take it out of your Tailscale network. [docs/THREAT_MODEL.md](../THREAT_MODEL.md) says what is defended and what is not.
