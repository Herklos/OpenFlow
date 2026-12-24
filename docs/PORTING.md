# From OpenBoard to OpenFlow

The templates in `templates/flows/` are what `openflow init` copies to `.flows/`. This page maps OpenBoard's workflows and guards to them, and lists what is not covered.

## Workflows

| OpenBoard workflow (domain) | Flow | How |
| --- | --- | --- |
| coding-task (engineering, security) | `build-task` | `build` (worktree), `commit`, `test`, `review`, `approve`, `merge` |
| bug-fix | `bug-fix` | calls `build-task` with the repro, expected, actual and failing test |
| chore | `chore` | calls `build-task` |
| spec-change | `spec-change` | `spec` (calls `decision-record`), `split`, `order`, `tasks` (`build-task` per task) |
| decision-record | `decision-record` | `draft`, `check`, `critique`, `approve`, `save` |
| spike | `spike` | `investigate` in a throwaway worktree, `approve`, `save` |
| product-change (product) | `decision-record` | pass `kind` (idea, brief, persona, vision, goal, experience) and `dir` |
| discovery (product) | `product-discovery` | `research`, then `decision-record` |
| context-scan, rule-scan | `decision-record` | pass `kind` and `dir`, for example `kind="product context"`, `dir=docs/context` |
| suggestion-revise | the `changes` choice | every approval step sends a note back to the author |
| roadmap-change, roadmap-planning (projects, growth, security) | `roadmap-plan` | `gather`, then `decision-record` |
| roadmap-review | `roadmap-review` | cron `0 9 * * 1`, `gather`, `summarize`, `approve`, `save` |
| release-prepare, release-initial | `release` | `checks`, `notes`, `review`, `approve`, `save`, `tag` |
| release-run | `release` | the `approve` step; the releaser checklist is `release-checks.sh` |
| deploy-release (ops) | `deploy` | `preflight`, `plan`, `gate`, `deploy`, `verify`, `accept`, `save` |
| incident-triage (ops) | `incident-triage` | `report` (calls `decision-record`), `follow`, `fix` |
| audit-deployment (ops) | `audit` | `audit`, `approve`, `save` |
| handoffs (incident to spec, brief to epic, epic to spec) | `follow` / run the next flow | only incident to fix is wired; the others are started by hand |

`hello` and `triage-files` have no OpenBoard counterpart. They show a flow with no model, and a fan-out over a script's output.

Cards that OpenBoard kept as records are Markdown files that a script writes and commits: `docs/specs/`, `docs/decisions/`, `docs/discovery/`, `docs/roadmap/`, `docs/reviews/`, `docs/releases/`, `docs/incidents/`, `docs/deployments/`, `docs/audits/`, `docs/spikes/`. Agents never write under `.flows/`.

## Domains

OpenBoard's domains grouped workflows, roles and a board. Here a domain (`.flows/domains/<name>.yaml`) groups flows and their screens; see "Domains and screens" in FLOWS.md.

| OpenBoard domain | OpenFlow domain | Flows |
| --- | --- | --- |
| engineering | `engineering` | `spec-change`, `build-task`, `bug-fix`, `chore`, `spike`, `triage-files`, `hello` |
| product | `product` | `product-discovery`, `decision-record` |
| projects | `projects` | `roadmap-plan`, `roadmap-review`, `release`, `decision-record` |
| ops | `operations` | `deploy`, `audit`, `incident-triage` |

The card board of OpenBoard is the `board` screen, with runs as cards. Its columns follow the node at work, not a status someone sets.

## Guards and rules

| OpenBoard | Here |
| --- | --- |
| `tests_pass` | the `test` script node runs the check itself; no self-reported exit code |
| `spec_rows_approved` | `spec-change` only splits and builds after the specification is approved. `build-task` run by hand does not check it |
| `tasks_cite_spec` | the `split` output schema requires `cites`. The text of `cites` is not verified |
| `no_dependency_cycle` | `order-tasks.mjs` (tasks) and `check-doc.mjs` (`Depends on:` lines) |
| `links_resolve` | `check-doc.mjs`: relative Markdown links and `Depends on:` names |
| `dates_ordered` | `check-doc.mjs`: `Date:` lines, only within one document |
| `epic_has_acceptance` | `check-doc.mjs`: each `## Epic:` needs `Acceptance:` |
| `release_content_done` | not covered. `release-checks.sh` checks a clean tree, the tag name and the check command, not that planned work is finished |
| `schema_valid` | `output` schemas on agent and script nodes |
| different model family for the verifier | `independent_of`, refused with `same_family` |
| three rejected rounds go to a person | `loop: { max: 3 }` with an `exhausted` edge to a human node |
| only the owner decides | human nodes; an agent node cannot decide one |
| rules OB1 to OB9 | written into `skills/` as text; nothing enforces them |
| a card branch must not change `.board/` | `commit.sh` and `merge.sh` refuse a branch that changes `.flows/` |

## What is better

- The check is run by the engine, on a committed tree, not reported by the builder.
- The merge is an explicit choice, merges exactly the commit that was tested and reviewed, and undoes itself on conflict. OpenBoard left the merge to you.
- The process is one readable file per flow, with loops, fan-out and subflows, and a run pins the definition it started with.
- A rejection, a failed check and a person's note all go back into the same builder session.
- Deploys pass a human gate before every attempt.
- The mock provider runs every flow with no model.

## Limits of the format met while porting

- **No read-only agent.** An agent node has no permission setting. The reviewer shares the builder's worktree and could edit it; its uncommitted edits are not merged, but it is not a clean checkout. Draft and audit agents run in the main checkout. With opencode, an `agent:` profile that denies edits can be set on those nodes.
- **`for_each` does not stop at the first failure.** When one task of `spec-change` fails, the later ones still run, without the work they depend on. The same happens after `keep` or `reject` on a task. Each still needs a person's approval.
- **No dependency-aware fan-out.** `spec-change` runs tasks one at a time (`max_parallel: 1`) in dependency order, even tasks that are independent.
- **A loop that runs out without an `exhausted` edge fails the run**, and an `exhausted` edge cannot lead back into a loop. This applies to the `changes` choice (five times in `build-task`) and to a task list that stays wrong.
- **Loop counts last for the whole run.** After a person sends work back, the review rounds already used are not given back.
- **Models are written in each flow.** Switching to a `command` provider means editing the `model:` lines too. A config-level model per role does not exist.

## Engine bug found

A sandboxed script node with a `shell` that is not a POSIX shell fails. `{ type: script, file: x.mjs, shell: node }` ends with `Cannot find module ... 'node' '.../x.mjs'`, because the sandbox wrapper runs `<shell> -c "<command>"` (`src/flow/run/exec/script.ts`, `wrapShell`), and `node -c` means "check syntax". With `sandbox: false` it works. The templates use `run: node "$OPENFLOW_ROOT/.flows/scripts/x.mjs"`.

Also: `openflow init --template` finds a script's helper only when the path is named in a file it already copies, not through a JavaScript `import`. The scripts name `scripts/graph.mjs` in a comment for this.

## Not covered

- Records: ids, statuses, typed relations (`part_of`, `depends_on`, `cites`, `ships_in`), search, tags, attachments, projections and `tree`.
- Screens: board, roadmap timeline, lists per domain, saved views, the "Needs me" grouping of cards with a shared cause, and the context page.
- Domains as installable bundles with their own roles and screens. (Saved in the backlog: a group of flows as a domain, each with its own ways to follow the work.)
- Remote pairing of a phone or another machine, push notifications, desktop app.
- Usage statistics (`openboard stats`) and spending or session limits (`max_sessions_per_day`, repeat budgets). Runs record usage; `max_runs`, `max_executions` and node `timeout` are the only limits. There is no step or idle limit.
- Provider suspension after repeated failures, pause on authentication errors, and switching a model from a banner. `fallback_models` covers provider failures within a run.
- Delegated approvals (`approvals.delegate` and `keep`).
- Per-role shell and edit permissions, and the hooks that refused writes to protected paths. Script and command-provider nodes are sandboxed; opencode agents follow their own permissions.
- The primary agent that answers questions about the board, proposals, handoffs, `board_block` and questions routed to a planner.
- Pushing: nothing is pushed. `merge` and `tag` stay local.
- Signals that file incidents from probes or from repeated runner failures.
- Backup, restore and journal repair commands for `.board/`; existing boards are not migrated.
