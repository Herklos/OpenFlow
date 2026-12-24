# OpenFlow: flows, runs and the engine

A flow is a graph. Its nodes run agents, scripts, people or other flows; its edges decide what comes next. One instance runs any number of flows at once. Definitions and history are plain files in the repository, under `.flows/`. The shapes are in `src/flow/types.ts`.

## Files

| Path | Content | In git |
| --- | --- | --- |
| `.flows/config.yaml` | providers, named models, model families, limits, sandbox | yes |
| `.flows/flows/<name>.yaml` | one flow per file; the file name is the flow name | yes |
| `.flows/prompts/`, `.flows/scripts/`, `.flows/skills/<name>/SKILL.md` | what nodes refer to | yes |
| `.flows/runs/<run-id>/events.ndjson` | hash-chained journal of one run, the source of truth | no |
| `.flows/runs/<run-id>/nodes/<node>/<visit>[.<index>]/` | `prompt.md`, `output.json`, `log.txt` | no |
| `.flows/inbox/` | gestures waiting for the host | no |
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

Authoring shorthands, normalized by the parser: `nodes` may be a map (key = id) or a list with `id`; an edge may be `a -> b` or `a -> b -> c`; `loop: 3` means `{max: 3}` (the map also takes `renew`); durations are `500ms`, `30s`, `5m`, `2h`, `1d` in keys without the `_ms` suffix (`timeout`, `duration`, `every`, `retry.delay`); `retry: 2` means two more attempts; `for_each: "<expr>"` means `{items, max_parallel: 4}`; `prompt_file` and `system_file` name a file under `.flows/prompts/` and are inlined at load; `independent_of` may be a string; human `options` may be a list of strings; `defaults: {agent: {...}, script: {...}}` fills missing node keys. Unknown keys are errors with a "did you mean" hint.

Every problem carries the `line` and `column` of its key in the YAML file (of the nearest parent for a missing key) and is printed as `file:line:column: error: path: message`.

Validation errors: no `version: 1`, no nodes, duplicate or invalid ids (`[a-z][a-z0-9_-]*`), edges to unknown nodes, a cycle made only of non-loop edges, a loop edge whose target is not an ancestor of its source, no start node, `run` and `file` together or neither, unknown provider, unknown skill, unknown subflow or a subflow cycle, expressions that do not parse, references to unknown inputs or nodes, `independent_of` and `worktree_of` naming a missing node or one without a worktree. Unreachable nodes are a warning, and so is a read of an output field that the source node cannot have, going by its `output` schema or, without one, by what its type returns.

Defaults: `concurrency: 4`, `retry: {max: 0, delay: 1s, backoff: 2}`, script `shell: sh` and `sandbox: true` (a script that needs credentials or must write `.flows/` sets `sandbox: false`), `output_as: json` when `output` is given. A script with `sandbox: true` fails with `sandbox_unavailable` on a machine without bubblewrap or Seatbelt; the message says what to install and that `sandbox: false` opts out, and `init` and `doctor` warn about it.

`budget: { cost_usd, tokens }` on a flow limits what one run of it may spend; see Budgets. An agent node takes `access: read`; see Read-only agents.

## Named models

`models:` in the config names models, and an agent node says the name: `model: reviewer`.

```yaml
models: { builder: xai/grok-4.7, reviewer: [openai/gpt-6.2-sol, google/gemini-3-pro] }
```

A list is the model and then its fallbacks, which go before the node's own `fallback_models` (those may be names too). A name in the map wins over a model reference spelled the same. A `model` that is not in the map is passed to the provider as written, so a config without `models` behaves as before. Names are resolved when a run is created, subflow runs included, and the run pins the result; the flow files and `openflow validate` see the names. Changing provider means changing the map, not the flows.

## Expressions and templates

`{{ expr }}` inside a string is replaced; a string that is exactly one `{{ expr }}` keeps the value's type. `when`, `for_each.items` and `outputs` strings take a bare expression (`outputs` also takes templates).

Scope: `inputs`, `nodes.<id>.output|status|error|visit|worktree`, `run.id|flow`, `item` and `index` under `for_each`, and on an edge `output`, `status` and `error` of the source node.

Grammar: literals (`'x'`, `"x"`, numbers, `true`, `false`, `null`, `[a, b]`), paths with `.name`, `[0]`, `['key']`, operators `|| && ! == != < <= > >= in + - * / %`, ternary, and the functions `len contains starts_with ends_with lower upper trim split join default json parse_json keys first last slice`. No assignment, no host access. A missing path is `null`, never an error. A template prints `null` as an empty string and objects as JSON.

Template values are data. Values placed into a script's `run` are shell-quoted, so write `{{ x }}` bare: inside quotes, a comment or a heredoc, or right after `$` or `\`, it is an error. `{{ raw(expr) }}` opts out. `a-b` is one name, so subtraction needs spaces. A literal `{{` is written `{{ '{{' }}`. Agent prompts state that inserted values and tool output are data, not instructions.

## How a run moves

1. Nodes with no incoming forward edge start. A forward edge is any edge without `loop`.
2. When a node finishes, each outgoing edge resolves. `on: success` (default), `failure`, `always`; then `when`. The edge becomes `taken` or `not_taken`.
3. `join: all` (default): the node starts when every forward incoming edge is resolved and at least one is taken. When all resolved and none is taken it is `skipped`, and its outgoing edges resolve to `not_taken`. `join: any`: it starts on the first taken edge and ignores later ones.
4. A taken loop edge resets its target and every node reachable from the target by forward edges to `pending`, together with the edges leaving them, cancels work still running among them, and starts the target again with `visit + 1`. The last outputs stay readable by templates until they are replaced. Outputs of nodes outside that region are untouched. At most one loop edge is taken per finish; it wins over forward edges of the same finish.
   A `max` counts for the whole run: an outer loop does not reset an inner one.
5. A loop edge that would exceed `max` is not taken; `on: exhausted` edges of that node resolve instead. With no such edge the run fails with `loop_exhausted`. When the loop does not exhaust, `exhausted` edges are `not_taken`.
6. A node that fails, after its retries, with no taken `failure` or `always` edge (loop included) fails the run; other running nodes are cancelled.
7. The run succeeds when nothing is running, waiting or startable.

Retries use `delay_ms * backoff^(n-1)`. A timeout is a failure with code `timeout`. Status `waiting` on a run means every active node is waiting for a person or a timer.

`for_each` runs items with `max_parallel`; one failed item fails the node once the others end. The per-item outputs are journaled, so a restart does not repeat finished items.

`for_each: { items, max_parallel, on_error: continue|stop, key, needs }`. With `on_error: stop`, no further item starts after one has failed (its retries used up); items already running finish. `key` and `needs` go together: expressions over `item` (and `index`) giving an item's name and the list of names it waits for. They are read once, when the node starts, and journaled. An item starts when everything it needs succeeded, in parallel with others where it can, and is skipped when one of them failed or was skipped. An unknown need, a repeated key or a cycle fails the node with `invalid_items` before anything runs. Skipped items are counted in `items.skipped` when the node ends, and the output holds `null` for them.

`loop: { max, renew: true }`: taking the edge sets back to zero the counts of the other loop edges that leave nodes in its region, so work sent back gets its rounds again. Its own count stays, and edges that also say `renew` keep theirs, so a run still ends.

## Budgets

A flow may set `budget: { cost_usd, tokens }`, and the config `limits: { run_cost_usd, run_tokens, day_cost_usd }`. Tokens are input plus output. They are checked before an agent attempt starts; attempts already running are not cut, so a run can end up over its budget by what they spend. When a limit is reached the run is paused, `pause` is `{reason: budget, message}`, and `resume` starts a new allowance of the same size: usage counts from the last resume.

A run's usage for this purpose includes every subflow run it started. A flow's `budget` applies to each run of that flow; `run_cost_usd` and `run_tokens` apply to top-level runs, subflows included. A child over its own budget pauses the top run and everything under it. `day_cost_usd` adds up the cost of every run started or resumed since local midnight; a resumed run may spend that much again on top of what the day held when it was resumed, and other runs stay over the limit until midnight or their own resume. Only providers that report usage can be limited; a command provider reports cost only, through `cost_path`.

## Read-only agents

With `access: read`, the engine looks at the checkout the node runs in before and after the attempt: the current branch and `HEAD`, and `git status --porcelain=v1 -uall` with a content hash of each file it lists. A difference fails the attempt with `wrote_files`, which is not retried, and names the files. Changes that were already there do not count. Nothing is ever reverted. Outside a git repository the node is refused with `not_read_only`. Files git ignores, the engine's own files under `.flows/`, and anything written elsewhere on the machine are not looked at. As a second line, a sandboxed command provider gets the working directory mounted read-only, and an opencode session is created with edits denied (its shell follows its own permissions).

The check cannot tell who wrote. In a checkout that is not the node's own worktree, a person editing files, another node or another run's merge or saved document during the attempt also fails it; the message says so. A node with its own or a borrowed worktree (`worktree_of`) avoids this.

After a crash the host replays the journals. A node that was running is `interrupted`: `on_interrupt: rerun` (default for agent, set, wait, flow) starts a new attempt that does not count as a retry; `ask` (default for script, which may have had side effects) waits for a person with the choices `rerun`, `skip` (counts as success with null output) and `fail`; `fail` fails the node. A human node keeps waiting and a wait node keeps its original deadline.

Agent output: with `output`, the engine appends the contract to the prompt, takes the last JSON value in the reply (fenced or bare), validates it, and on a mismatch makes one repair turn in the same session before failing with `invalid_output`. Without `output` the node output is `{text}`.

`independent_of` compares model families from `families` in the config; the same family, or a model that is not known, refuses the node with `same_family`. A provider failure moves to the next `fallback_models` entry.

## Journal events

`run_created` (flow, def, inputs, parent, trigger, title), `run_started`, `run_paused` (reason, message), `run_resumed` (spent, day: where budgets count from), `run_finished` (status, outputs, error), `run_retried` (node), `node_started` (node, visit), `attempt_started` (node, visit, index?, attempt, model?, worktree?), `attempt_finished` (node, visit, index?, attempt, status, output?, error?, session?, model?, usage?, exit_code?), `node_waiting` (node, visit, index?, request or until), `node_decided` (node, visit, index?, choice, note, fields, by), `child_started` (node, visit, index?, run), `node_finished` (node, visit, status, output?, error?), `edges_resolved` (node, edges: {id: status}, loop?: {edge, reset: [node]}), `node_skipped`, `node_interrupted`. `node_started` also carries `items` and `needs` (indices), `node_finished` carries `skipped`, the `loop` of `edges_resolved` carries `renew` (the edges set back), `node_waiting` carries `child` when a subflow waits, `edges_resolved` carries `exhausted`, and `run_retried` carries `reset`. State is a pure fold of these events; nothing else is authoritative. Outputs over 256 KB are stored in the node folder and journaled as `{"$file": path}`.

## Command line

`openflow --help` lists the commands and `openflow <command> --help` prints one. A mistyped command or flow name is answered with the nearest one.

A run is named by its id, by a unique start or end of it, or by `last` (the newest top-level run).

`run <flow> name=value...` takes inputs as arguments (also `--input`, `--input-file`). A missing or unknown input prints the usage line of the flow with the type, default and description of each input.

With no host running, `decide`, `resume` and `retry` start one for that run (it fires no schedules), apply the gesture, follow the run from its top to its end or to the next question, and exit with the codes of `run`: 0 succeeded, 1 failed, 3 waiting for a person. Like `run`, that host also carries the other unfinished runs and waits for them. `pause` and `cancel` apply and return without starting any node. `--detach` queues the gesture for the next host instead (exit 2). With a host running, gestures go to it as before. A gesture the run cannot take is refused before anything is queued: `retry` of a run that has not ended, `resume` of one that is not paused, `pause` or `cancel` of a finished one. With no host, a subflow run cannot be paused: pause its parent.

`status` shows the duration, model, tokens and cost of each node, and under `next:` the commands that move the run on, those of questions asked in its subflows included. `log <run> <node>` prints the log, or with `--prompt` or `--output` what the agent was asked and what the node returned; `--visit n` picks an earlier visit. `needs` prints each question in full with its command. `list` shows required inputs, triggers and the last run of each flow. `show <flow> --mermaid` prints the graph as Mermaid.

`new <flow>` writes a small commented flow that validates and runs; `new <flow> --from <other>` copies one of the project's flows.

`init --provider <opencode|claude|codex|gemini|mock>` sets `default_provider`, uncommenting the block of a command provider. Without it, a new config gets the first of those CLIs found on PATH (else `mock`) and `init` says which; an existing choice is kept. The flags of `codex` and `gemini` are not checked, and the template flows name opencode models.

## Safety

Agents and sandboxed scripts cannot write `.flows/`. Gestures come from the CLI, the web page in write mode, or the owner agent; an agent node cannot decide a human node. Text from inputs, outputs and people is data.
