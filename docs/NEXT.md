# Caps that stop in time, steps that say why they wait, packs that use what 0.19 added (0.20)

Built in 0.20.0. This was the contract for its parts. `docs/FLOWS.md` is the reference: when a part is built its section goes there, and where the two differ, FLOWS.md wins. Runs with real models go on beside it and will be described in `docs/REAL-MODELS.md`; what they call for comes first.

Every key is optional, a flow without it behaves as before except where M says so, and a journal of 0.19 still folds. No new dependency. Everything is tested without a paid model and without the network.

## M. A cap that stops in time

- What a call has used is known after each step of the agent (`usage.json`, the `usage` of an event). When that takes a run budget, a run limit or a daily cap over its figure, the attempt is stopped: the journal gets `attempt_finished` with `status: failed`, code `over_budget`, not counted as a failure and not retried, with its usage and its session; the run pauses with reason `budget` and names the cap and what the agent was doing last.
- `resume` grants as much again, as today, and starts an attempt that continues the same session, told that it was interrupted and where it was. A provider that can not continue a session starts again, and the pause says so before the person answers.
- `limits.on_over: stop | finish` in the config, and `on_over` in the budget of a flow. `stop` is the default; `finish` lets the call end, as in 0.19.
- An attempt that let a write leave is stopped the same way, and is never made again by itself: resume asks first.
- `max_cost_usd` on an agent or chat node: the same for one attempt.
- Several attempts at once under one cap: the check uses the sum of all of them, and stops only as many as it needs, the latest started first.

## N. Why a step waits

- Event `node_held` `{node, index?, why, for?}` when a step that is due does not start, once per change, never twice for the same reason: `slots` (config `max_executions`), `flow_slots` (`concurrency` of the flow), `cap` (which level), `provider` (suspended). It ends with the next `attempt_started`. A test with 200 waiting items writes no more than one event per node and reason.
- `NodeState.held?: {why, for?, since}`, in `status`, in the lines of `openflow run`, in the needs of nobody. The page gets it with the run.
- A run that waits for a place under `max_runs` says so the same way on `RunState.held`.

## O. Repeats and checked scans in the packs

- `repeat` and the `occurrence` trigger replace the "next date" that a flow moves on: household (bills, chores), property (rent, inspections), agriculture (jobs), operations (reviews of assets), education (classes), and any other pack where the grep for `next_on`, `every_days`, `repeats` finds one. A record made with the old fields goes on working: the fields stay, a flow of the pack turns them once, with a person's yes, and says what it changed.
- What is done on a date is kept as a record or a note of that date, so that "was the rent of March paid" has an answer.
- Scans: finance (invoices), insurance (claims) and logistics (delivery notes) show the scan beside the fields read from it, ask the agent for `uncertain: [field]`, and name those in the question. When `ocr` is set, the question says that the text was read by a machine.
- Every pack keeps a flow test per branch, `packs update` from the version of 0.19 is tried by hand for each changed pack, versions go up.

## P. Joining people

- Pack `contacts`: the `contact` kind, a page with people, their records and doubles, and a monthly flow that lists the pairs and asks about each: join, not the same, later. "Not the same" is remembered (`records duplicates --ignore a b`, and `ignored` in the web payload) and never asked again unless one of the two changes.
- `like: true` on a link field of a kind or an input: when a person writes a new record whose email, phone or name matches a contact, `record new` and the page's payload offer it (`GET /api/flow/records/like?kind=&email=&phone=&name=`). Nothing is linked without a yes.
- A flow can do the same: `matches(kind, {email, phone, name})` in expressions gives the ids, best first, with what matched. The mail intakes of support, property and sales use it to link the person, and show who was found.
- A run made again after its record was merged away writes to the record it went into, not to a new one.

## Who builds what

| Part | Branch | Own folders | Shared files touched |
| --- | --- | --- | --- |
| M, N | `next-stop` | `src/flow/limits/`, `src/flow/run/` | `types/{runtime,nodes,project}.ts`, `cli/{follow,runs}.ts`, `web/contract.ts` |
| O | `next-packs` | `templates/packs/` except support, sales, contacts and `property/flows/property-request.yaml` | `docs/PACKS.md` |
| P | `next-contacts` | `src/flow/records/`, `templates/packs/{contacts,support,sales}/`, `templates/packs/property/flows/property-request.yaml` | `def/functions`, `web/{records,contract}.ts`, `cli/records/` |
| Web | `web-next` | `apps/openflow/` | |
