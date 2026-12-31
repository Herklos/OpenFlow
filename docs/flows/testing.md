# Testing a flow

Test cases without a model, a dry run, and evaluation with one. Part of the [reference](../FLOWS.md).

`openflow test [flow] [--case name] [--json]` runs the cases of `.flows/tests/<flow>.yaml` with no model and no network. `openflow test --init <flow>` writes a first file. `openflow init` installs the tests of the template flows. Each case runs in a scratch copy of `.flows/`, made a git repository only when the flow asks git for something (a worktree, `access: read`); with several test files they are shared out between as many processes as the machine has cores. No model is asked, so each name under `models:` stands for a maker of its own and a case does not fail for the models a project happens to name.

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
| `{output}` | agent, script, subflow, set, record, http, tool | the node's output. It must fit the output schema; an agent without one gives `{text}`; a text script gives `{stdout, stderr, exit_code}`, missing keys filled in; a subflow gives its `outputs` |
| `{fail, code}` | the same | the attempt fails with this message. A number as `code` is a script's exit code, a string the error code. A failed script has the message as `stderr` |
| `{choice, note, fields}` | human | the answer |
| `{says, choice, output}` | chat | the person says each of `says`, one per turn, then chooses `choice` (else the recommended or first option); `output` is what the agent writes, confirmed with the same choice. All may be left out |
| `{due: true}` | human with `on_due` | nobody answers and the date passes |
| `{run: true}` | script, subflow, record | run it for real |

A step is for one visit (every attempt and every `for_each` item of that visit gets it); in a list the last one repeats. With `times: n` it covers `n` visits, and after the last step's `n` visits the node gives its default answer again. The default answer is: for an agent, the smallest value that fits its output schema (or `{text}`); for a script, `{stdout: "", stderr: "", exit_code: 0}`, or the smallest value for its schema with `output_as: json`; for a subflow, each of the child's outputs as `null`; for a person, the recommended option, else the first; for a record node, an empty list (`find`) or an empty record `TEST-1`. `set` nodes compute their values as usual. A `file` node's default goes by the rendered path (`[]` for a `.csv`). Waits, retry delays and node timeouts take no time. A case takes `now: 2026-01-31T09:00` to set the clock at its start. Due dates and reminders never act by themselves in a test: only a `{due: true}` step lets a date pass. A case starts with nothing saved by `save` or `once`, and with no records: `records: { invoice: [ { title: Paper, amount: 40, status: approved } ] }` puts some there first (ids count from 1 in the order given), and record nodes without a step then work on them for real.

`expect.status` is `succeeded` when not given. `visits` counts node starts. `path` is an ordered subsequence of the node starts. `skipped` names nodes that did not run: skipped, or never reached. `outputs` compares the run's outputs, one key at a time. `records: { invoice: [ { id: INV-1, status: paid } ] }` looks at the records after the run: each entry must be part of a record of its own (`id`, `title`, `status`, `body` or a field), other records may be there too, and `[]` means none of that kind. A case that expects records runs its record nodes without a step for real. A failed case prints the path taken and the first difference; the exit code is 1.

A mistake in a test file is printed with its line and column. The parser, the scheduler, the fold and the engine are the real ones. Prompts, `run` strings, environment variables and subflow inputs are rendered under a stub, and an error there fails the case even if an edge handles it; `independent_of` is checked as in a run. Each case runs in a temporary git repository holding a copy of `.flows/`, so nothing is written to the project; a record node that runs for real works on the records of that copy. A case with `{run: true}` gets a copy of the whole project instead: the script runs in that copy (sandboxed as in a run, and free to reach whatever `sandbox: false` lets it reach), with 60 seconds of real time for the case. The nodes of a subflow that runs for real take steps under `parent.child`. A case that starts more than 300 nodes is stopped as endless (1500 with `follow`).

When every case of a file runs, a coverage line names the nodes and edges none of them took.

An `{output}` step of an agent or a subflow takes `cost_usd: 0.4`: what it is said to have cost, for a flow that reads `nodes.<id>.cost_usd` or `run.cost_usd`. Without it a step costs nothing.

### Following a record through several flows

A case is about one run, and no trigger acts in it. With `follow` it goes on into the runs that triggers start, until nothing is started any more:

```yaml
# .flows/tests/article-write.yaml
version: 1
cases:
  - name: from an idea to a sent article
    change: { article: { title: Spring, status: idea } }
    follow: [article-check, article-send]
    nodes: { write: { output: { text: Hello } } }
    flows:
      article-check: [ { judge: { output: { ok: false } } }, { judge: { output: { ok: true } } } ]
      article-send: { ask: { choice: send } }
      article-write: { write: { output: { text: Better } } }
    expect:
      runs: { article-write: 2, article-check: 2, article-send: 1 }
      records: { article: [ { id: ART-1, status: sent } ] }
```

- `follow` names the flows whose `flow` and `record` triggers act, beside those of this flow. `follow: []` is this flow alone. A run of another flow that its triggers would start is not started, and the case does not say so. Schedules, `occurrence`, files, git, mail, web calls and polls never act in a test.
- `flows` gives the steps for the runs of those flows, by flow name: one map for all of its runs, or a list with one map for each run after another, where the last one repeats. The name of this flow stands for its later runs. A run without steps gets the default answers.
- `change` stands in place of `inputs`. A person makes a record, or changes the one named by `id`, and a record trigger of this flow has to start it. A change that starts nothing fails the case, so `when` and the trigger's `inputs` are tested too. `follow: []` goes without saying.
- `expect.runs` says how many runs of a flow succeeded, or how each ended: `{ article-check: [failed, succeeded] }`. Runs of a flow that is not named there must all succeed. The rest of `expect` but `records` is about the first run; `records` are looked at when everything has ended.
- What stops a chain on a host fails the case: inputs of a trigger that do not fit, a refused start, a flow that goes round for the same record (see [Chains](triggers.md#chains)). A start that `one_at_a_time` with `else: skip` leaves out does not.

Triggers look when no run can move on by itself, and before a question is answered; a host looks every second. A `wait` with `for: record` does not see the record a followed run writes: give it a step. A failed case prints the path of each run on a line of its own.

## A dry run

`openflow run <flow> --dry [name=value ...] [--answer step=value ...] [--json]` tries a flow against the real world before it is trusted: it reads for real, sends nothing, and leaves the project as it was. `openflow test` checks the paths of a flow with invented answers; a dry run shows what this flow would do with today's data.

The run happens in a private copy of the project, removed when it ends. No host is needed, nothing is added to `runs`, no notification is sent and no trigger or following flow starts.

| Step | In a dry run |
| --- | --- |
| `http` with `GET` or `HEAD`, a `tool` with `effect: read` | made for real |
| any other `http` or `tool` | not made: listed with what it would have sent |
| `record`, `file`, `search` | done in the copy, and listed as changes to records, files and branches |
| `script` | run in the copy, with no network, and able to write only there; with `sandbox: false`, or where no sandbox works, not run |
| `agent` and `chat` on opencode | asked for real, so it costs what it costs and counts towards the daily caps. Its commands are held like a script, its file tools write only in the copy, its connections read for real and their writes are written down. Tools you gave opencode yourself (MCP servers, plugins) are refused, and opencode keeps the session in its own history |
| `agent` of a command provider (`claude`, `codex`) or of an opencode server with `url` | not run: OpenFlow cannot hold its tools |
| `wait` | passed at once, with the date or the thing it would have waited for |
| `human` | asked when you are at a terminal; else the `--answer`, else the recommended option |

A step that is not made or not run gives the smallest answer that fits, as in `openflow test`, and the report says that later steps may differ. Give a real one with `--answer`: `--answer send='{"id": 42}'` (for `http`, the body or `{status, headers, body}`; for a script, what it prints), `--answer ok=send` or `--answer ok='{"choice":"send","fields":{"amount":12}}'` for a person. A step with an answer is not run, which also serves for a service that reads with `POST`. The name is the step's, in the flow or in a flow it calls. When two called flows have a step of the same name, give its path as the output prints it: `--answer spec/approve=accept --answer build/approve=merge`. Models are asked for real and paid as in a real run: the steps that will be are named before it starts, and a step given its answer is not asked. A dry run that is stopped says what it had cost, and the project counts it.

A `GET` is made as it is written: a service that changes something on a `GET` does so in a dry run too. A link that leads out of the project can be read through and not written through. The folder is copied whole, `node_modules` too, so a large project takes a moment.

It exits with 0 when the flow ran to its end, 1 when it failed, and 3 when it stopped at a question or a cap. `--json` prints `{flow, status, error?, outputs?, sent, not_run, waits, chosen, records, files, branches, cost_usd, left?}`.

## Evaluation

Whether a new prompt or a cheaper model is as good. `.flows/evals/<name>.yaml`:

```yaml
version: 1
flow: ticket-triage
node: sort                 # one agent node; without it every agent node of the flow asks its model
models: [writer, openai/gpt-6.2-sol]     # default: the node's own
prompts: [support-triage.md, short.md]   # files in .flows/prompts/; default: the node's own
repeat: 3
cases:
  - name: charged twice
    inputs: { message: "I was charged twice" }
    nodes: {}              # answers of earlier nodes, as in a test; `now` and `records` work too
    checks:
      - "output.category == 'billing'"          # over output, inputs and nodes
      # or { run: "<command>" }, see "A benchmark from merged work"
      - { judge: reviewer, ask: "Is the summary true to the message?" }
```

`openflow eval <name> [--models a,b] [--prompts x.md] [--repeat n] [--max-cost 2]` shows the calls per model and an estimate from catalog prices, then asks; with no terminal it needs `--yes`, and `--dry-run` only shows the plan. A call with no known price is counted as unpriced, never as free. `openflow eval` lists them.

- Each case runs on the engine in a throwaway folder, as a test does: only the evaluated nodes ask a model, scripts, people and subflows answer as in a test, and tools that write are refused. An evaluation judges one attempt, so `proposals` are left out, and the plan says so. The folder holds `.flows/` and the opencode settings, or the whole project for a node with `knowledge`, `access` or a worktree, or with `project: true` in the file.
- `--max-cost` and the daily caps are asked before every call, and what was spent counts for the caps like the calls of a run. An evaluation that stops says how far it got.
- A judge is a model name or a role, whose model and instructions it takes. A failed check shows the value it saw. An amount above zero and under a cent reads `<$0.01`.
- A judge sees the question, the inputs and the answer, never the model or the prompt name. One of the same family as the judged model is reported.
- A case that did not run (a provider failed, a judge gave no verdict) is counted apart from one that failed its checks; a reply that breaks the output schema fails. With `repeat` a case reads `3 of 5`.
- The table is by model and prompt: cases and checks passed, cost, time, and the cases that differ. Under it stand the rows that no other beats: none passed as large a part of its cases for as little a case, and more or cheaper (`front: true` in `--json`). A row with a call of unknown price, or that passed nothing, is left out of this. Each result is kept in `.flows/evals/results/` with hashes of the prompts, the flow and each case. `openflow eval compare <name>` holds the last two against each other (or name two result files) and says which rows are not comparable.
- `openflow eval add <run> <node> [--eval name]` turns a real run into a case: its inputs, the answers of the nodes before, and as checks what a person corrected afterwards (an edited field of a question, a record field changed by hand). With no correction the checks only repeat the model: edit them. The file goes into git, so take personal data out first.
- One evaluation runs at a time in a project, from the terminal or the page.
- `--json` on each; `GET /api/flow/evals` and `/api/flow/evals/:name` read them.

### A benchmark from merged work

Which model builds best for its price, asked about this project: each case is a change that was merged, started from the commit before it and judged by the tests that came with it.

```yaml
cases:
  - name: keep the order of the list
    at: 4f1c0de                # the commit or tag whose files the case starts from
    hide: ["test/order.test.ts"]   # globs of files left out before the agent starts
    inputs: { task: "The list keeps the order in which entries were added" }
    checks:
      - { run: "node --test test/order.test.ts", from: 9be2a71, files: ["test/order.test.ts"], timeout: 5m }
      - { judge: reviewer, ask: "Is the change no larger than the task needs?" }
```

`openflow eval from-commit <commit> [--eval name] [--check "<command>"]` drafts such a case for the node `build` of `build-task` (into `build-task-build.yaml`): `at` is the first parent, `hide` and `files` are the test files the commit added or changed (`test/**`, `tests/**`, `__tests__/**`, `*.test.*`, `*.spec.*`, `*_test.*`, `test_*`), `inputs.task` is the commit message and the command is `--check`, or the default of the flow's `check`. A commit with no test file is refused. No model is asked. Rewrite the task as a goal before you use it: a commit message often says how the work was done.

- **`at`** gives the case the files of that commit with the `.flows/` and opencode settings of today, as a repository of one commit: no history, no remote, no shared objects. The packages installed in the project are lent: a link to its `node_modules` stands beside the folder, where Node.js and `npm run` find them from the folder and its worktrees, while a tool that looks for `./node_modules` does not. The link names the folder of the project, so an agent that wants to can find the original there, and what it writes into a package is written there. Submodules are left out and large files stay as their pointers. An unknown commit is an error before anything is spent. A commit or tag that reads as a number goes in quotes.
- **`hide`** takes files out of the starting folder, with or without `at`. A glob that names a folder takes all in it. `.flows/` is not looked at.
- **`run`** is asked after the agent answered, in the folder it worked in (its worktree when it has one). The files that match `files` are first taken from the commit `from` and written over its work; `from` and `files` go together and may both be left out. The command runs in the sandbox of script steps with no network and nothing writable but the throwaway folder, for at most `timeout` (10m). A folder without `node_modules` borrows that of the project, read-only. Exit 0 passes; else `why` holds the end of the output. Without a usable sandbox the plan is refused.
- A case file with `at`, `hide` or `run` gives every case a repository of one commit, and `.flows/evals/` is not in it: the agent is told neither the command nor the names of the files.
- After a `run` check that failed, the judges of that case are not asked: their checks count as failed, `not asked`. The estimate of the plan counts them all the same.
- **The proof.** For a case with `at` and a `run` check, `openflow eval` (also with `--dry-run`), the plan of the page and a start first ask the command on the starting files with the hidden files put in. It must fail there, or the case is refused as proving nothing; a command that is not found or does not end proves nothing either. That it passes on the merged work is not asked: try it there once, without a network, before you pay for models. With several `run` checks one must fail. No model is needed for this.
- The command judges what the agent left, its own changes to the test set-up included, such as `package.json`: name such a file in `files` when it matters.

**From the page.** `GET /api/flow/evals/:name/plan?models=&prompts=&repeat=` gives the calls and estimate per model, the unpriced calls, notes and a `hash` of what the plan depends on. The gesture `{type: "eval", name, models?, prompts?, repeat?, max_cost_usd, allow_unpriced?, plan: <hash>}` starts it in the running host (write mode; the plugin has no tool for it). It is refused without a positive limit, when the plan has changed, for unpriced calls without `allow_unpriced`, when one is already running, when a daily cap is reached, and without an `openflow up` host. Runs go on beside it. It stops between calls at the limit, at a cap and on `{type: "eval_stop", name}`; a closing host gives the call in hand 5 seconds. A later host does not continue it, and it reads as interrupted. `GET /api/flow/evals/:name` has `progress` (`running`, `done`, `total`, `spent_usd`, `stopped`, ...), and the stream sends `eval` events. An evaluation started in a terminal shows there too and is stopped there.
