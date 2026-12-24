# OpenFlow: flows, runs and the engine

A flow is a graph. Its nodes run agents, scripts, people or other flows; its edges decide what comes next. One instance runs any number of flows at once. Definitions and history are plain files in the repository, under `.flows/`. The shapes are in `src/flow/types.ts`.

## Files

| Path | Content | In git |
| --- | --- | --- |
| `.flows/config.yaml` | providers, model families, limits, sandbox | yes |
| `.flows/flows/<name>.yaml` | one flow per file; the file name is the flow name | yes |
| `.flows/prompts/`, `.flows/scripts/`, `.flows/skills/<name>/SKILL.md` | what nodes refer to | yes |
| `.flows/tests/<flow>.yaml` | the test cases of a flow, see Testing a flow | yes |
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

Authoring shorthands, normalized by the parser: `nodes` may be a map (key = id) or a list with `id`; an edge may be `a -> b` or `a -> b -> c`; `loop: 3` means `{max: 3}`; durations are `500ms`, `30s`, `5m`, `2h`, `1d` in keys without the `_ms` suffix (`timeout`, `duration`, `every`, `retry.delay`); `retry: 2` means two more attempts; `for_each: "<expr>"` means `{items, max_parallel: 4}`; `prompt_file` and `system_file` name a file under `.flows/prompts/` and are inlined at load; `independent_of` may be a string; human `options` may be a list of strings; `defaults: {agent: {...}, script: {...}}` fills missing node keys. Unknown keys are errors with a "did you mean" hint.

Validation errors: no nodes, duplicate or invalid ids (`[a-z][a-z0-9_-]*`), edges to unknown nodes, a cycle made only of non-loop edges, a loop edge whose target is not an ancestor of its source, no start node, `run` and `file` together or neither, unknown provider, unknown skill, unknown subflow or a subflow cycle, expressions that do not parse, references to unknown inputs or nodes, `independent_of` and `worktree_of` naming a missing node or one without a worktree. Unreachable nodes are a warning.

Defaults: `concurrency: 4`, `retry: {max: 0, delay: 1s, backoff: 2}`, script `shell: sh` and `sandbox: true` (a script that needs credentials or must write `.flows/` sets `sandbox: false`), `output_as: json` when `output` is given. A script with `sandbox: true` fails with `sandbox_unavailable` on a machine without bubblewrap or Seatbelt.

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

After a crash the host replays the journals. A node that was running is `interrupted`: `on_interrupt: rerun` (default for agent, set, wait, flow) starts a new attempt that does not count as a retry; `ask` (default for script, which may have had side effects) waits for a person with the choices `rerun`, `skip` (counts as success with null output) and `fail`; `fail` fails the node. A human node keeps waiting and a wait node keeps its original deadline.

Agent output: with `output`, the engine appends the contract to the prompt, takes the last JSON value in the reply (fenced or bare), validates it, and on a mismatch makes one repair turn in the same session before failing with `invalid_output`. Without `output` the node output is `{text}`.

`independent_of` compares model families from `families` in the config; the same family, or a model that is not known, refuses the node with `same_family`. A provider failure moves to the next `fallback_models` entry.

## Testing a flow

`openflow test [flow] [--case name] [--json]` runs the cases of `.flows/tests/<flow>.yaml` with no model and no network. `openflow test --init <flow>` writes a first file. `openflow init` installs the tests of the template flows.

```yaml
version: 1
cases:
  - name: a rejection goes back to the builder
    inputs: { task: Add a flag }
    nodes:
      commit: { output: { stdout: "abc123" } }
      test: { fail: "1 test failed", times: 1 }
      review: [ { output: { verdict: reject, notes: no } }, { output: { verdict: accept, notes: ok } } ]
      approve: { choice: merge }
    expect:
      status: succeeded
      visits: { build: 3, approve: 1 }
      path: [build, commit, test]
      skipped: [stuck]
      outputs: { merged: true }
```

`nodes.<id>` is one step or a list:

| Step | For | Meaning |
| --- | --- | --- |
| `{output}` | agent, script, subflow, set | the node's output. It must fit the output schema; an agent without one gives `{text}`; a text script gives `{stdout, stderr, exit_code}`, missing keys filled in; a subflow gives its `outputs` |
| `{fail, code}` | the same | the attempt fails with this message. A number as `code` is a script's exit code, a string the error code. A failed script has the message as `stderr` |
| `{choice, note, fields}` | human | the answer |
| `{run: true}` | script, subflow | run it for real |

A step is for one visit (every attempt and every `for_each` item of that visit gets it); in a list the last one repeats. With `times: n` it covers `n` visits, and after the last step's `n` visits the node gives its default answer again. The default answer is: for an agent, the smallest value that fits its output schema (or `{text}`); for a script, `{stdout: "", stderr: "", exit_code: 0}`, or the smallest value for its schema with `output_as: json`; for a subflow, each of the child's outputs as `null`; for a person, the recommended option, else the first. `set` nodes compute their values as usual. Waits, retry delays and node timeouts take no time.

`expect.status` is `succeeded` when not given. `visits` counts node starts. `path` is an ordered subsequence of the node starts. `skipped` names nodes that did not run: skipped, or never reached. `outputs` compares the run's outputs, one key at a time. A failed case prints the path taken and the first difference; the exit code is 1.

The parser, the scheduler, the fold and the engine are the real ones. Prompts, `run` strings, environment variables and subflow inputs are rendered under a stub, and an error there fails the case even if an edge handles it; `independent_of` is checked as in a run. Each case runs in a temporary git repository holding a copy of `.flows/`, so nothing is written to the project. A case with `{run: true}` gets a copy of the whole project instead: the script runs in that copy (sandboxed as in a run, and free to reach whatever `sandbox: false` lets it reach), with 60 seconds of real time for the case. The nodes of a subflow that runs for real take steps under `parent.child`. A case that starts more than 300 nodes is stopped as endless.

When every case of a file runs, a coverage line names the nodes and edges none of them took.

## Journal events

`run_created` (flow, def, inputs, parent, trigger, title), `run_started`, `run_paused`, `run_resumed`, `run_finished` (status, outputs, error), `run_retried` (node), `node_started` (node, visit), `attempt_started` (node, visit, index?, attempt, model?, worktree?), `attempt_finished` (node, visit, index?, attempt, status, output?, error?, session?, model?, usage?, exit_code?), `node_waiting` (node, visit, index?, request or until), `node_decided` (node, visit, index?, choice, note, fields, by), `child_started` (node, visit, index?, run), `node_finished` (node, visit, status, output?, error?), `edges_resolved` (node, edges: {id: status}, loop?: {edge, reset: [node]}), `node_skipped`, `node_interrupted`. `node_started` also carries `items`, `node_waiting` carries `child` when a subflow waits, `edges_resolved` carries `exhausted`, and `run_retried` carries `reset`. State is a pure fold of these events; nothing else is authoritative. Outputs over 256 KB are stored in the node folder and journaled as `{"$file": path}`.

## Safety

Agents and sandboxed scripts cannot write `.flows/`. Gestures come from the CLI, the web page in write mode, or the owner agent; an agent node cannot decide a human node. Text from inputs, outputs and people is data.
