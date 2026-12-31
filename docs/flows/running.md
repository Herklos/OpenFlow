# How a run moves

What the engine does with a run: visits, loops, retry, worktrees, artifacts, budgets and caps. Part of the [reference](../FLOWS.md).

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

A retried run does not create a second record: see [Records](records.md). It does send an `http` or `tool` write a second time, so when the run already sent a write that would run again (also in a subflow of a node that runs again; of one that goes on where it stopped, only what comes after), `retry` lists each one and does nothing: the command takes `--yes`, and the `retry` gesture is refused with `resends_writes` unless it has `resend: true` (the web API answers 409 with the list in `writes`). Writes made by scripts and agents cannot be seen and are not listed. A run keeps the flow, the prompts and the models it was started with, and so does its retry: when they have changed since, `retry` says so.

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
- A dry run works on copies of the other repositories. In `openflow test` neither a named branch nor a repository has to exist, and a name that comes from an input need not be declared.

### Silence

`idle_timeout: 10m` on an `agent` or `script` node ends an attempt that has given no output, and no event from its provider, for that long: it fails with `idle` and is retried like any failure.

### Time nearly up

An attempt that reaches its `timeout` fails, and what it had found is lost and paid for again by the next one. `finish_after: 15m` on an `agent` node, shorter than `timeout`, asks for the answer before that:

- When the attempt has worked that long, the call at work is stopped and the same session is continued, in the same attempt: time is nearly up, use no more tools, answer now with what you have, say what you did not get to. With `output`, the contract follows, and the usual repair turn still applies. The log says `[status] told to finish after 15m`.
- It is not a failure, a retry or a strike against the provider, and it happens once in an attempt. What both calls used counts. `timeout` and `idle_timeout` still hold, and a tool question a person is being asked is time for neither. Each attempt, each item of `for_each` and each proposal counts from its own start. When the finishing turn itself fails, the attempt fails: no `fallback_models` entry is asked, since it would have no tools to do the work with.
- A write through a connection that is under way ends first, and no further tool of a connection is called. For opencode the session also gets every tool refused; other providers have only the words. Anything else the agent was doing is stopped where it was.
- It needs a session that is known by then. opencode has one from the start. A `command` provider names its session in its result, so it can be asked only where the attempt goes on in an earlier session (`session: continue`, or after a cap); otherwise the step just goes on. `validate` warns when the command has no `{session}`. A command that is stopped reports no cost for that call.
- `chat` nodes do not take it.

### Artifacts

`artifacts: ["out/*.pdf"]` on an `agent` or `script` node copies what matches into `.flows/runs/<id>/files/<node>/<visit>[.<item>]/` when an attempt succeeds. Globs are relative to the folder the node works in (its `cwd`, its worktree, else the project) and take templates, whose values match only themselves. Nothing outside that folder is read and links are not followed. A file is at most 20 MB and a run keeps at most 100 MB: past that the node fails with `artifacts`, saying which file. `nodes.<id>.artifacts` lists them as `{name, path, size, type, visit, index?}`; `path` is under the run's folder, so a script reads `.flows/runs/{{ run.id }}/` followed by it. Pruning a run removes its files. Under `for_each` the items work in one folder, so `validate` warns when no part of a path (or of `cwd`) depends on `item` or `index`, unless each item has its own worktree.

`openflow files <run> [--copy dir]` lists the files of a run and its subflows, or copies them to `dir/<node>/[<item>/]<name>`. `GET /api/flow/runs/:id/files/<node>/<name>` (`?index=` picks the item; `<visit>[.<item>]/<name>` also works) serves one, with the token. Only images, plain text and PDF are shown in place; HTML, SVG and everything else is a download, never a page of this origin.

## Budgets

A flow may set `budget: { cost_usd, tokens, day_cost_usd, on_over }`, and the config `limits: { run_cost_usd, run_tokens, chain_cost_usd, day_cost_usd, day_cost_by_provider, unpriced, on_over, warn_at }`. Tokens are input plus output. They are checked before an agent attempt starts and while one works (see below). When a limit is reached the run is paused, `pause` is `{reason: budget, message}`, and `resume` starts a new allowance of the same size: usage counts from the last resume, what attempts still at work have used by then included (for the daily caps below, see there).

A run's usage for this purpose includes every subflow run it started. A flow's `budget` applies to each run of that flow; `run_cost_usd` and `run_tokens` apply to top-level runs, subflows included. A child over its own budget pauses the top run and everything under it. Only providers that report usage can be limited; a command provider reports cost only, through `cost_path`.

`limits.chain_cost_usd` holds a run together with all the runs that triggers started after it, called runs included (see [Chains](triggers.md#chains)):

- It is checked where the other limits are, before an attempt and while one works. The run that would go on pauses; those of its chain that ask no model still run, and other chains are not held.
- `resume` on one paused run allows the whole chain as much again, and the runs of the chain that wait for the same reason go on with it. One you paused yourself stays paused.
- It counts from the first run of the chain, over midnight and restarts. A record that a person changes begins a new chain with a count of its own, and so does each start by a schedule, a file or a web call: the daily caps hold all of them together.
- A model whose price is not known adds nothing to it. A run whose journal is no longer kept (`runs.keep_days`) does not count.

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

### What a run has cost

An expression reads `nodes.<id>.cost_usd`, what a node has cost over all its visits, and `run.cost_usd`, the whole run so far. Both are dollars, with the runs that were called. So a loop can stop at a price (`when: "run.cost_usd < 2"`), and a record can keep what its work cost. A model whose price is not known adds 0, and so does a called run that was given up (a node that timed out or was reset by a loop). Attempts still at work count once they end. In a run made by an older version, what its called runs had used by then counts as 0.

A run that a trigger started is a run of its own: its cost is not in `run.cost_usd` of the run before it, which has ended. A flow trigger can hand it on with `inputs: { spent: "{{ run.cost_usd }}" }`. What a run and all the runs it set off have cost together stands in `openflow status <run>`, under `chain` in `status --json`, and on the page of the run. It is worked out from the journals, so it is right for old runs too, and it grows while the chain goes on. A record changed by a person begins a new chain. `limits.chain_cost_usd` limits it (see [Budgets](#budgets)).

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
- `openflow limits` shows every level with what was spent today and what is left. `limits set 5 [--domain d | --flow f | --provider p]` and `limits off [...]` edit the file that holds the cap and keep its comments. With `--chain` they set `limits.chain_cost_usd`, which **Settings > Spending** shows too. `doctor` and `up` warn about a paid provider that no cap covers. `openflow test` ignores daily caps.
- Web: `GET /api/flow/limits` gives the same table, each row with the hash of its file as `base`; `PUT /api/flow/limits` takes `{level, name, day_cost_usd|null, base}` and refuses a stale `base` with 409. The table has `on_over` too; `{on_over: stop|finish, base}`, with the `base` of the row `all`, sets it for the project.

### What it will cost

- The cost of a flow is read from its runs that succeeded and ended in the last 30 days, each with its subflows: `{runs, median_usd, high_usd}`, `high_usd` the 90th percentile. There is none under 3 such runs, or when none cost anything. It is said as `about $0.05 a run, up to $0.12 (18 runs)` in `openflow list`, `openflow show <flow>` and before `openflow run` starts; `GET /api/flow/flows` has it as `cost`, and so do the flows offered for a record.
- How long a flow usually takes is read from the same runs, from 3 on: the time from the first start to the end, without the time a question to a person was open, in the run or in its subflows (two open at once count once; work done beside an open question is left out with it). `{runs, median_ms, high_ms}`, `high_ms` the 90th percentile. It is said as `takes about 4m 10s, up to 9m 2s (18 runs)` beside the cost in the same places, and is `duration` in `GET /api/flow/flows`, in the flows offered for a record and in `openflow show <flow> --json`.
- `forecast_usd` of a level (`openflow limits`, column `by midnight`) is what is spent today plus the larger of two guesses. One is what was spent from this time of day to midnight on average over the last 14 days, from 3 days on which the level spent something; days on which it did not, such as those without a host, are left out. The other is what the runs at work and the schedules still to fire today usually cost at this level (a run at work less what it has spent already); it needs a running host and, for each flow, 3 succeeded runs. With neither there is no forecast.
- A level whose forecast passes its cap is named under the table and in the digest (`over`).
- When `limits.warn_at` (a part of the cap, default `0.8`; `0` turns it off) is spent, a host sends the notification `limit_near`, once a day for each level. It holds nothing back.

## One at a time

`one_at_a_time: "{{ inputs.customer }}"` on a flow: of its runs with the same value, one goes on and the others stay `queued` until it has ended, also while it waits for a person or is paused. It holds for runs started as subflows, across restarts, and a queued run takes no place of `max_runs`. `runs`, `status` and the page (`waits_for`) say which run it waits for. With `one_at_a_time: { key: "{{ inputs.customer }}", else: skip }` the second is not started: a start is refused, and a `flow` node gives `null`. An empty value holds nothing back. The value is read from `inputs` when the run is made. A run never waits for its own parent.

## Journal events

`run_created` (flow, def, inputs, parent, trigger, title, by?: the person who started it), `run_started`, `run_paused` (reason, message, day?: the daily cap that holds the run; chain?: where the limit of its chain counted from, when that holds the run; providers?: what it waits for), `run_resumed` (spent, day, chain: where budgets count from; or midnight; or with_chain: another run of the chain was resumed), `run_finished` (status, outputs, error), `run_retried` (node?, all?), `node_started` (node, visit, kept?, order?: with proposals, which unit is `A`, `B`, ...), `attempt_started` (node, visit, index?, attempt, model?, model_unused?: the command has no `{model}`, so what answered is not known, worktree?, item?), `attempt_finished` (node, visit, index?, attempt, status, output?, error?, session?, model?, usage?, called? (what the runs it called have used), exit_code?, artifacts?, suspended?; with code `over_budget` also doing?, and it is not a failure), `node_held` (node, visit, index?, why, for?), `run_held` (by: the run it waits behind, or why and for), `node_waiting` (node, visit, index?, request or until), `node_approved` (node, visit, index?, choice, by, approvals: those who chose it so far, where it takes more people), `node_decided` (node, visit, index?, choice, note, fields, by, rule?), `child_started` (node, visit, index?, run), `node_finished` (node, visit, status, output?, error?, failed?), `edges_resolved` (node, edges: {id: status}, loop?: {edge, reset: [node]}), `node_skipped`, `node_interrupted`, `node_reminded`, `chat_message` (node, visit, index?, by: agent or person, text, usage?, model?), `chat_ending` (node, visit, index?, choice, note, by), `chat_retried` (node, visit, index?), `write_sent` (node, visit, index?, attempt), `tool_called` (node, visit, index?, attempt, connection, tool, arguments_hash, ok). A `node_waiting` whose request is of kind `tool` leaves the attempt running. `node_started` carries `now`, with `once` the kept `once` keys and `left_out`; `run_started` carries `state`. `node_started` also carries `items` and `needs` (indices), `node_started` also carries `off` (the items `for_each.when` skips), `node_finished` carries `skipped` and, with proposals, `picked` (`{id, index, why}`), the `loop` of `edges_resolved` carries `renew` (the edges set back), `node_waiting` carries `child` when a subflow waits, `edges_resolved` carries `exhausted`, and `run_retried` carries `reset`. State is a pure fold of these events; nothing else is authoritative. Outputs and items over 256 KB are stored in the node folder and journaled as `{"$file": path}`.
