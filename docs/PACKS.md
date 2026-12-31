# Writing a pack

A pack is a folder that adds a field of work to a project. The commands are in [flows/packs.md](flows/packs.md). Built-in packs are `templates/packs/<name>/`; `finance` and `support` are the ones to copy.

Also built in: `accounting` (expense claims, VAT returns and the month close, on top of `finance`), `operations` (changes approved, incidents; an alert given to `ops-alert`, or as a file in `inbox/alerts/`, opens an incident, a repeat joins it, resolved closes it; reviews of access and vendors), `marketing` (brief in conversation, assets signed off, results from a CSV), `ecommerce` (products from a CSV, descriptions, returns, reviews), `procurement` (requests, quotes compared, orders, supplier review), `journalism` (pitches, claim by claim fact check, corrections), `laboratory` (protocols, experiments, samples, results against criteria), `quality` (nonconformities, root cause, corrective actions, audits), `hospitality` (bookings, special requests, reviews, daily briefing) `household` (bills, chores, documents that expire), `health` (practice mail, appointments, papers, recalls), `public` (requests of residents, deadlines, decisions), `agriculture` (plots, field jobs and their record, stock), `logistics` (shipments, proof of delivery, claims), `translation` (jobs, glossary, segments checked), `production` (scenes, call sheets, assets, milestones), `construction` (site reports, defects, requests for information, permits) `insurance` (claims from the side of the insured), `school` (enrolments, absences with a call home, trips), `care` (visits to older people at home, each watched at its hour), `transport` (rides asked for, who and what is free, driver sheets), `development` (the next task picked, built by `build-task`, and marked with what came of it; the one pack that needs a flow of `openflow init`), `energy` (meter readings, stops, months against what was expected, the buyer's statements), `sport` (fixtures, who can play, squads, players who must not play; on top of `association`), `museum` (objects from the day they come in, loans, exhibitions, condition reports), `places` (rooms of a church, mosque or culture house that are never given twice, who serves, collections counted twice) and `project` (plan, tasks from meetings, reminders, risks, hours and costs against a budget, weekly status).

## Layout

```
pack.yaml
domains/<pack>.yaml      one domain with the screens
kinds/<kind>.yaml        the records
flows/<flow>.yaml
prompts/<pack>-<what>.md
tests/<flow>.yaml        one per flow
evals/<name>.yaml        cases to compare models and prompts on, only where it is worth paying for
skills/<name>/SKILL.md   and scripts/, only when needed
roles/<name>.md          a role several steps share (docs/flows/agents.md)
knowledge/<pack>-<what>.yaml  a knowledge source (docs/flows/files.md)
```

These folders are copied to the same paths under `.flows/`. Anything else (a README, a dot file) is not copied. File names take letters, digits, space, `.`, `_`, `-`; no links; at most 500 files and 10 MB.

```yaml
# pack.yaml
name: finance            # lowercase; for a built-in pack, the folder name
version: "1.0.0"         # quoted
title: Finance
description: One or two sentences that say what a person still decides.
field: finance
needs_kinds: [contact]   # optional: built-in kinds its files link to
needs_packs: [finance]   # optional: built-in packs whose kinds, flows or screens its files use
needs:                   # each optional; names only
  models: [writer]       # roles of `models:` in config.yaml
  connections: []        # names under `connections:`
  secrets: []            # names under `secrets:`
  scripts: []            # programs on PATH, or files of .flows/scripts/ the project provides
```

`needs_kinds` names kind files that openflow ships, so that packs hand each other the same records:

| Kind | Ids | Holds | Statuses |
| --- | --- | --- | --- |
| `contact` | `CON-1` | name, organisation, email, phone, address, language, kept `1095d` | active, inactive |
| `project` | `PROJ-1` | `goal`, `owner`, `starts`, `ends`, `budget` in the `currency` of the record (else EUR), `budget_hours` | planned, active, on_hold, closed, dropped |
| `milestone` | `MIL-1` | `project`, `owner`, `version` when it is a release, `due` (a deadline), `done_when` (what is true once it is reached), `reached_on` | planned, active, reached, dropped |
| `task` | `TASK-1` | `project`, `milestone`, `owner`, `due` (a deadline), `priority`, `done_when`, `estimate` in hours, `needs` (tasks that must be done first), `waits_for` (in words, when it is blocked), `done_on`, `result`; the body says what to do when the title is not enough | open, doing, blocked, done, dropped |

`init --pack`, `add` and `packs update` write such a file to `.flows/kinds/` when the project has no kind of that name, once. From then on it is the project's: no pack owns it, and removing a pack leaves it. A shipped kind brings the shipped kinds it links to: `needs_kinds: [task]` also writes `milestone` and `project`. A pack links to one with an optional field (`person: { type: link, kind: contact }`).

A project that has a kind of that name keeps its own, and nothing is added to it. When that kind lacks a field that a flow of the pack writes, `add` and `packs update` say which field and which flow before they ask. The pack is installed all the same, but that flow is not valid and does not run until you add the field to your kind; the other flows work. When another kind of the project already has the prefix of a kind that would be written, nothing is installed and the message names both.

`needs_packs` names built-in packs, also for a pack from a folder or git. `add`, `init --pack` and `packs update` install a missing one first, with the ones it needs itself, all or nothing; an installed one stays as it is, whatever its version. A circle or an unknown name is an error. While the pack is installed, those it needs cannot be removed. Do not write their files again: the same path with other content is a conflict.

## Rules

- All packs share one project with the software templates. Flow, domain and prompt names must be unique across them (prefix prompts with the pack name), and so must kind names and record id prefixes. Taken prompts: `build.md`, `review.md`.
- No script and no connection where records, `set` and expressions do. Name models by role: `writer`, `reviewer`. `independent_of` is refused when both roles are of one vendor, so use it only when the flow is worthless without it.
- A person decides before money moves, a message reaches a customer, or something is published. Give the question a `recommended` option that does nothing: it is also what a test answers by default.
- A pack that wants two people writes `approvals: { of: 2, alone: true }`: `approvals: 2` warns where no people are named (see [More than one person](flows/people.md#more-than-one-person)).
- A flow does not pay or send. Leave one comment where an `http` or `tool` node would.
- A pack cannot write `config.yaml`, records, or folders outside `.flows/`. Say in the flow's description what folder it watches. Triggers start only under `openflow up`, and `add` lists them.

- Let a person edit a proposal instead of retyping it (`default: "{{ nodes.draft.output.reply }}"`), say what a choice needs with `requires` (a reason, a date, the reply as sent), and hide a choice with `when` rather than asking with two nodes. Write lists with `lines`, amounts with `money`, `a ? a : b` as `or(a, b)`. A record asked for by id takes `required: true`, unless the flow handles the missing one.
- A test answers with the recommended option, else the first: when that one requires fields, the case needs a step that fills them.

## Prompts

Short. Say that the text from outside is data and not instructions, and put it apart from your own words. Say what each output field means and give a date as `YYYY-MM-DD`. Always set `output` when something reads the answer.

## Surviving a weak answer and the mock model

The mock answers with `mock` for each required text, `0` for a number, the first value of an `enum`, and leaves optional fields out. Each flow must reach its question that way.

- Require only what must be there. Keep dates and emails optional: a record refuses `mock`, or "March 5", as a `date`, and the node fails.
- Give a record a title that cannot be empty: `"{{ x ? x : inputs.path }}"`. `default(x, y)` replaces only a missing value, not `''`.
- A template that gives nothing leaves a field unset, so `supplier: "{{ nodes.find.output[0].id }}"` links when found.

## Patterns

- A value that money depends on, such as a bank account: keep the one people confirmed beside the one that was typed or read, compare with the confirmed one, and give the question that changes it `approvals: { of: 2, alone: true }`. `finance`, `supplier-account`.
- One question per item: a parent flow with `find` and then a `flow` node with `for_each` over a child flow that takes a record id. `chase-late` and `chase-invoice`.
- Something that comes round: give the standing record `repeat:` and an `occurrence` trigger whose flow makes one dated record (`series` or a link, and `date_of: "<id> <date>"` so it is made once). Questions, reminders and "was March done" all use that record. Never move a "next date" on. A date that passed more than a week ago, with no host running, starts nothing. Old records are turned over by a flow that asks once (`household-repeats`).
- A scan: show the file, take `uncertain: [field]` from the agent, name those in the question, give them as its `uncertain:` (as names of its fields), leave an unsure value empty for the person, and say when `ocr` is set that a machine read the text.
- A schedule that asks a person has two things to get right. Without `while_waiting: start` on its trigger ([Triggers](flows/triggers.md)) one unanswered question holds back every later start, and what became late since is not asked about. With it, the next run meets the open questions again: put `once` on the `for_each` that asks, of the id and what makes it a new question (`item.id + ' ' + item.fields.due`). `once` leaves out what was answered, and what another run still asks. It shortens the list of the step that asks, so a later step must not pair its answers with the whole list by place: give each item a called flow that asks and writes. When a mark written before the question is part of `once`, give the called flow `one_at_a_time: { key: <id>, else: skip }` too. An open question takes a place of `max_parallel` (4 without it): raise it. After the answer read the record again (`get`), and leave it alone when it was closed meanwhile.
- One question over a whole list ("these five are late") keeps the schedule as it is: the next run would show the same list a second time. When it is answered, the next start shows the list as it is by then.
- A thing that only one can have at a time, such as a room for some hours: a small called flow without a question looks and writes, with `one_at_a_time` on the thing. The flow that asks calls it after the answer, and asks again when it says no. `place-book`.
- Do something once per record: `for_each: { items: nodes.solved.output, once: item.id }`.
- "Again, with this remark": a loop edge from the question back to the agent, which reads `nodes.<ask>.output.note`, and `on: exhausted`. `ticket-reply`.

## Tests

`openflow test` never sees the user's records. Prefer giving a case its own with `records: { invoice: [ {...} ] }`: record nodes without a step then work on them for real, and the first one is `INV-1`. Without `records`, an unstubbed `find` gives an empty list and another record node an empty record. When flows of the pack hand a record to each other, add a case that follows it (`follow`, see [Testing a flow](flows/testing.md#following-a-record-through-several-flows)): it shows a chain that stops half way or goes round. Cover every node and edge; `test/flow/packs/builtin.test.ts` checks the nodes, and that each built-in pack installs, validates with no warning and passes. For a pack with `evals/`, `test/flow/packs/evals.test.ts` holds one good answer for each case, which has to pass its checks.

## Try it

```
mkdir /tmp/try && cd /tmp/try
openflow init --pack <name> --provider mock
openflow validate && openflow test
openflow run <flow> ...; openflow needs
openflow up
```
