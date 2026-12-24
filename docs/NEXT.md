# Step 1 of the roadmap: the contract

Built in 0.15.0. `docs/FLOWS.md` is the reference; where the two differ, it wins. The steps that follow are in `docs/ROADMAP.md`.

Shapes are in `src/flow/types.ts`. Each part becomes a section of `docs/FLOWS.md` when it is built. Every key is optional and a flow without it behaves as before. A journal written by 0.14.0 must still fold.

## A. Command line and authoring

Found by using it on a real project:

1. `decide`, `cancel`, `pause`, `resume` and `retry` with no host only queue. They now start a host for that run, apply, follow it to its end or the next question, and exit with the codes of `run`. `--detach` keeps today's queueing. `pause` and `cancel` apply and return.
2. A gesture the run can not accept (retry of a run that has not ended, resume of one not paused) is refused before anything is queued.
3. `run <flow> name=value` works without `--input`. A missing required input prints the usage line of that flow, with each input's type and description.
4. Runs are named by full id, by a unique prefix or suffix, or by `last`.
5. `no flow helo` and unknown commands suggest the nearest name. `<command> --help` prints that command alone.
6. Problems carry `line` and `column` in the YAML file, printed as `file:line:column: error: path: message`. A missing `version` says `add "version: 1"`.
7. `sandbox_unavailable` says what to install (bubblewrap on Linux) and that `sandbox: false` opts out; `init` runs the same check and warns.
8. `status` prints duration, model, tokens and cost of each node, and the ways forward (the exact `decide` or `retry` command). `log` gains `--prompt`, `--output` and `--visit n`. `needs` keeps line breaks.
9. `list` shows required inputs, triggers and the last run. `show --mermaid` prints the graph as Mermaid.
10. `new <flow> [--from <flow>]` writes a small commented flow that validates and runs.
11. `validate` warns on an output path that the source node's `output` schema does not have.
12. `init --provider <opencode|claude|codex|gemini|mock>` sets the default provider; with none given it picks what is on PATH and says so.

## B. Engine and format

- `models:` in the config names models: `models: { builder: xai/grok-4.7, reviewer: [openai/gpt-6.2-sol, google/gemini-3-pro] }`; a node says `model: reviewer`. An exact name wins over a model reference. The rest of the list goes before the node's own `fallback_models`. The run pins what it resolved to. The templates use `builder`, `reviewer` and `writer`.
- `budget: { cost_usd, tokens }` on a flow, and `limits:` in the config (`run_cost_usd`, `run_tokens`, `day_cost_usd`). Before an agent attempt starts, a run over its budget gets `run_paused {reason: budget, message}`. `run_resumed` starts a new allowance of the same size: usage counts from the last resume. A subflow's usage counts in its parent, and a child over budget pauses the top run. Running attempts are not cut.
- `for_each: { items, max_parallel, on_error: continue|stop, key, needs }`. `stop` starts no further item after a failure. With `key` and `needs`, items run in dependency order and in parallel where they can; an item whose need failed is skipped; an unknown need or a cycle fails the node with `invalid_items` before anything runs. Skipped items count in `items.skipped`; the output has `null` for them, and any failed item still fails the node.
- `loop: { max, renew: true }`: taking the edge sets the loop counts of other edges leaving nodes in its region back to zero. Its own count stays, so a run still ends.
- `access: read` on an agent: the engine compares HEAD and `git status --porcelain=v1 -uall` plus content hashes of the changed files before and after, and fails the attempt with `wrote_files` (not retryable), naming the files. It never reverts anything. Providers also pass what they can (a read-only mount for a sandboxed command provider, denied edits for opencode).
- `spec-change` uses `key` and `needs` instead of one task at a time; `approve -> build` in `build-task` uses `renew`; review nodes use `access: read`.

## C. Domains and screens

`.flows/domains/<name>.yaml`:

```yaml
version: 1
title: Engineering
flows: [spec-change, build-task, bug-fix, chore]
screens:
  - { id: work, type: board, title: Work, columns: [
      { id: queued, status: [queued] },
      { id: building, nodes: [build, commit, test] },
      { id: review, nodes: [review] },
      { id: you, title: Needs you, status: [waiting] },
      { id: done, status: [succeeded] } ] }
  - { id: map, type: graph }
  - { id: links, type: connectors }
```

- A flow may be in several domains. A flow file may carry `screens:` too. Defaults: a flow has `graph`; a domain has `board`, `graph`, `needs`, `connectors`.
- `board`: one card per top-level run. A run is in the first column that matches: `when` (expression over `run`, `nodes`, `inputs`), else `nodes` (one of them is active), else `status`. Keys in one column must all match. Runs that match none go to a last column `other`, only when there are any. Without `columns`: queued, running, needs you, done, failed.
- `graph`: for a domain, the flows as nodes, with the subflow calls and flow triggers between them as edges, each with its run counts. For a flow, or with `flow:`, that flow's graph.
- `connectors`: what each flow touches: providers with models, skills, scripts, prompts, subflows, triggers, notify targets, and commands of command providers; each with a state where one is known (missing, ok, problem).
- `timeline`: runs as bars over `days` (default 7). `table`: columns of `{title, value}`, expression per run. `needs`: what waits for a person. `metrics`: the figures of `stats` for these flows.
- `src/flow/screens/` resolves a screen to plain data (`ScreenPayload`, in `web/contract.ts`). GET `/api/flow/domains`, `/api/flow/domains/:name`, `/api/flow/screens/<flow|domain>/:owner/:id`. Commands `domains`, `domain <name>` and `board [domain|flow]`.
- The templates group the 15 flows in `engineering`, `product`, `projects` and `operations`.

## D. Triggers, notifications, statistics

- `{ type: flow, flow: x | flows: [..], on: succeeded|failed|finished, when, inputs }` starts a run when another ends (top-level runs only). Fired once per finished run, also across a host restart. `cause.depth` over 8 is refused and logged. A finished run from before the trigger was first seen does not fire.
- `{ type: git, branch, paths, inputs }` starts a run when the branch moves; `paths` are globs over the files changed since the last seen commit. The first sight only records the commit. A run whose own commits moved the branch does fire, so `validate` warns when a flow that commits has a git trigger without `paths`.
- `notify:` in the config: `{ on: [needs, failed, succeeded, paused], flows, command: [..] }` gets a JSON object on stdin, or `{ url, secret_env }` gets it by POST, signed `X-OpenFlow-Signature: sha256=<hmac>` when a secret is named. The object holds ids, titles and links, never prompts, outputs or logs. One delivery per event, three tries, no blocking of the engine; delivered keys are kept in `.flows/state/notify.json`.
- `openflow stats [--days n] [--flow f] [--json]` and GET `/api/flow/stats`: runs, success rate, median and p90 duration, time waiting for a person, cost and tokens, by flow, node and model; loop rounds and first-pass review rate.

## E. Flow tests

`.flows/tests/<flow>.yaml`, run by `openflow test [flow] [--case name] [--json]`. No model, no network, no real script unless asked, nothing written to the project.

```yaml
version: 1
cases:
  - name: a rejection goes back to the builder
    inputs: { task: Add a flag }
    nodes:
      build: { output: { text: done } }
      commit: { output: { stdout: "abc123" } }
      test: { fail: "1 test failed", times: 1 }
      review: [ { output: { verdict: reject, notes: no } }, { output: { verdict: accept, notes: ok } } ]
      approve: { choice: merge }
      merge: { output: {} }
    expect:
      status: succeeded
      visits: { build: 3, approve: 1 }
      path: [build, commit, test]
      skipped: [stuck]
      outputs: { ... }
```

- `nodes.<id>` is one step or a list, used visit by visit; the last repeats. A step is `{output}`, `{fail, code}`, `{choice, note, fields}` for a person, or `{run: true}` to run a script for real in a scratch copy. A step after `times: n` falls through to the default answer. Without a step: the smallest value that fits the output schema, `{stdout: "", stderr: "", exit_code: 0}` for a script, the recommended or first option for a person. Waits take no time. A subflow is stubbed like any node; `{run: true}` runs it.
- `path` is an ordered subsequence of node starts. A failed case prints the path taken and the first difference.
- It uses the real parser, scheduler and fold, with a temporary root. `openflow test --init <flow>` writes a first test file. The coverage line names nodes and edges no case took.
