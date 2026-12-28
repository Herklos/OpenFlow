# Reviews with one maker, costs known before, agents that see less, a format with fewer gaps (0.22)

Built in 0.22.0. This was the contract for its parts. `docs/FLOWS.md` is the reference: when a part is built its section goes there, and where the two differ, FLOWS.md wins.

Every key is optional, a flow without it behaves as before except where a part says so, and a journal of 0.21 still folds. No new dependency. Everything is tested without a paid model and without the network.

## R. Agents that see only what they need

- `access: { files: [paths] }` on an agent or chat node: it can read these files of the project (templates, globs, folders ending in `/**`) and nothing else. No shell, no edits, no other tool than reading, and never `.flows/secrets.env`. With opencode it is done with permission rules and proven against the real program: a read outside the list is refused, also through a link or `..`. A provider that cannot hold to it (a command) is refused by `validate`. If opencode cannot hold a rule for its search tools, those are denied.
- An entry that renders to nothing is left out. With none left the agent has no tools, as `access: none`.
- Steps of the packs and templates that still have every tool: a document that fits a prompt is read by a `file` node before it and the step gets `access: none`; data that is searched or counted gets `access: { files }`; a step that needs the project gets `access: read`; only one that writes files keeps all. A comment in the flow says why when it keeps all.
- A test lists the agent steps of all packs and templates with full access. Adding one means adding its reason there.

## S. A review with one maker

- `independent_of: build` stays. `independent_of: { nodes: build, at_least: model }` accepts another model of the same maker; `at_least: maker` never does.
- `independence: maker | model` in `config.yaml` is what holds when the flow says nothing. Default `maker`.
- With `model`, the same model is still refused, code `same_model`: through another gateway (`openrouter/x-ai/grok-4.7` and `xai/grok-4.7`), with another `effort`, or as an alias. Two models of unknown makers are accepted when their names differ.
- What was accepted this way is said: `independence: "model"` on the node's state and in `attempt_finished`, `(another model of the same maker)` in `status`, and in what `openflow run` prints before it starts. `validate` says it as a note, not a warning.
- `openflow init` and `openflow models pick`, with one maker signed in, take its two best models with tools, set `independence: model` and say what that means and how to go back. With one model only, they say what is missing.

## T. Gaps of the format

- `sum_of(rows, 'qty * price')`: the sum of an expression over the rows, which names their keys. Rows where it gives nothing are left out. A mistake in the text is found by `validate` when it is written out.
- `groups(list, 'key')`: `[{key, items}]` in the order met, so that a `for_each` over groups has `item.key`. `group_by` stays.
- `{starts:time}` in `lines()`: `5 Mar 2026, 14:30`.
- One rule for nothing in a record: `''` in a link, a number, a yes/no, a date or an enum field is an empty field, in a node, an import and the page. A text keeps `''`. A `record` node with an empty id and without `required` gives `null`.
- An input or question field with `kind` and `when`: a record that `when` leaves out is refused with `record_not_offered` when a person starts a run or answers, from the command line or the page. Triggers and flows that call flows are not held to it.
- `share_of: { link: sitting, field: places, except: [cancelled] }` on a number field of a kind: the sum of this field over the records that link to the same record, those with a status in `except` left out, never passes the number the linked record holds. Checked where a record is written, under the same lock, so that two runs cannot both take the last place. Code `out_of_range`, naming what is left. A linked record without that number sets no limit. The restaurant pack uses it.
- A kind that does not load is named as such by a flow that uses it, not as unknown.

## V. What it will cost

- `cost` of a flow: over the runs of the last 30 days that succeeded, with their subflows: `{runs, median_usd, high_usd}` (`high` is the 90th percentile). Nothing under 3 runs, and nothing when none cost anything. In `openflow list`, `openflow show <flow>`, before `openflow run` starts, on `FlowSummary.cost` and `RecordFlow.cost`.
- `forecast_usd` of a level of the caps by midnight: what is spent, plus the larger of (a) what is usually spent from this time of day to midnight (average of the last 14 days, from 3 days with a run on) and (b) what the runs at work and the schedules still to fire today usually cost. Left out when neither is known. On `LimitRow.forecast_usd`, in `openflow limits` as `by midnight`.
- A level whose forecast passes its cap is said in the digest and in `openflow limits`. A notification `limit_near`, once a day for each level, when `limits.warn_at` (a part, default 0.8) of its cap is spent; `warn_at: 0` turns it off. `notify.on` takes `limit_near`; it is in the default list.
- An estimate of a stopped request prices what the step before had cached at the cached price of the catalog, when it has one.

## Who builds what

| Part | Branch | Own folders | Shared files touched |
| --- | --- | --- | --- |
| R | `next-files` | `src/flow/providers/opencode.ts`, `src/flow/run/exec/access.ts`, `templates/` (not `packs/restaurant`) | `types/nodes.ts`, `def/{nodes,edges}.ts`, `talk/parse.ts`, `run/exec/agent.ts` |
| S | `next-maker` | `src/flow/catalog/{families,check,pick}.ts`, `src/flow/cli/{init,providers/}` | `types/{nodes,project,runtime}.ts`, `def/{nodes,config}.ts`, `run/exec/agent.ts`, `run/launch.ts`, `run/fold.ts` |
| T | `next-gaps` | `src/flow/def/functions/`, `src/flow/records/`, `templates/packs/restaurant` | `types/nodes.ts`, `web/writes.ts`, `cli/run.ts` |
| V | `next-cost` | `src/flow/stats/`, `src/flow/limits/`, `src/flow/ops/`, `src/flow/providers/usage.ts` | `web/contract.ts`, `host/notify.ts`, `cli/{flows,run}.ts`, `types/project.ts` |
