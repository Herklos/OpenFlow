# From OpenBoard to OpenFlow

The templates in `templates/flows/` are what `openflow init` copies to `.flows/`. This page maps OpenBoard's workflows and guards to them, and lists what is not covered.

## Workflows

| OpenBoard workflow (domain) | Flow | How |
| --- | --- | --- |
| coding-task (engineering, security) | `build-task` | `prepare` (worktree), `build`, `commit`, `test`, `facts`, `proof` (with a proof command), `review`, `weigh`, `approve`, `merge`, `catch_up`, `retest` and `caught_up` (when the base moved on) |
| bug-fix | `bug-fix` | calls `build-task` with the repro, expected, actual and failing test, and has it show that the test fails without the fix |
| chore | `chore` | calls `build-task` |
| spec-change | `spec-change` | `spec` (calls `decision-record`), `split`, `order`, `tasks` (`build-task` per task, by `depends_on`) |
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

OpenBoard's domains grouped workflows, roles and a board. Here a domain (`.flows/domains/<name>.yaml`) groups flows and their screens; see [flows/screens.md](flows/screens.md).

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
| `release_content_done` | the flow `release-ready` of the `development` pack asks about a release once every task of its milestone is done or dropped. `release` run by hand checks a clean tree, the tag name and the check command only |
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
- A builder that changes nothing is not sent on: `commit.sh` answers exit 3 when the branch has no difference from the base, and exit 4 when a review or a person was the last to send the work back and no new commit came. `build-task` then asks at `stuck`, with that reason. After exit 3 `override` ends the run without an approval; after exit 4 the branch has work, and `override` goes on to `approve`. After a failed check the same commit is checked again, within the limit of that loop.
- What `build-task` tests is what it merges: `check.sh` gets the commit (as `TESTED_COMMIT`, which the check itself does not see) and answers exit 75 when tracked files, or new files git does not ignore, differ from it as the check starts, or when someone else changes them while it runs. The files are named and go back to the builder, to be committed or put back. `.board/log` and `.flows/records` do not count. A check may write such files itself (generated code, a report), since it does the same to the merged commit. To know which are its own, a check that passed and left such files runs a second time, in a copy of the commit with the ignored files linked in, so it takes twice as long; ignore or commit what it writes to avoid that. Only names are compared: an edit of a file the check writes too is not seen, and a file it names differently each time has to be ignored in `.gitignore`. A file it writes only at times (when a stamp is out of date, or by a rule of `make`) can be named too: commit it as the check leaves it. Files left by a check that was cut off, as when the host stops, count as changes. `review-branch` gives `check.sh` no commit, so nothing is compared there.
- The question about the merge can show the work. Give `build-task` or `review-branch` a `proof` command, such as a script that takes screenshots: what it prints and the files it leaves in the folder `$PROOF_DIR` stand beside the question, and the reviewer reads the same. `proof.sh` runs it on the commit in question after the check. It must print or leave something, else the work goes back to the builder. The files are kept with the run and never committed; those of an earlier commit are not shown for a later one. Without a proof command the question of `build-task` shows the end of what the check printed.
- Only what was checked reaches the base branch. When it moved on since the check, `merge.sh` merges nothing and answers exit 5. `catch-up.mjs` then merges the base branch into the branch of the work, and the check runs on both together. If it passes, that commit is merged without a second question: the person approved the work, and it did not change. The `proof` command is not run again for it. A conflict, or a check that fails on both together, goes to the builder with the reason, and the result is checked, reviewed and approved again. `commit.sh` refuses files that still have the marks of a conflict, and a picture or a deleted file that nobody decided on. Commits on the branch that no review saw, and a conflict somebody solved without one, are not merged either: they go through the same rounds. After three such rounds without an end the run fails or asks at `stuck`, and the base branch is as it was. Changes somebody left in the worktree are put into `git stash`.
- `quick` is a shorter command, such as lint and types, that runs before the check and saves it when it fails.
- `facts.mjs` counts, for the reviewer and the person: files and lines, the tests in the changed test files before and after, tests switched off, package files, and files that match `sensitive` (git path patterns, one on each line). It knows the usual names of test files and packages in the common languages. It is a count and no proof: a test that was emptied still counts, and tests inside files of code are not seen.
- With `fails_before`, which `bug-fix` sets, `unfixed.sh` runs the check on the code as it was, with only the changed test files put in. It has to fail there, else the work goes back. It can not tell why the check failed, so the reviewer is asked to. Set `proven: false` on `bug-fix` when no test can show the fault, or when tests stand in the same files as the code.
- The outputs of `build-task` keep the `findings` of all reviews as data, and what the builder and the reviewer say `hindered` them. `trial` holds a rule against the person: would accepted work with only minor findings, at most 200 changed lines, no fewer tests, and no package or sensitive file have been merged without asking? `agreed`, `wrong` (it would have merged what was sent back or rejected) or `asked` (it would have asked too, and `against` says why). Nothing acts on it: a person decides on each merge, and the question does not say what the rule thinks.
- `rules` are given to the reviewer beside the task, and a finding names the rule it comes from.
- The agents of `build-task` can run the check: `prepare` makes the worktree, and `lend-packages.sh` puts a `node_modules` in it with a link to each package installed in the main checkout (of `repository`, when one is named). Both prompts say so. It is a folder that git ignores, so it is neither committed nor counted as a change of the reviewer, and an install in the worktree replaces links there and leaves the main checkout alone. What package managers and tools keep beside the packages (`.modules.yaml`, `.yarn-state.yml`, `.prisma`, a cache) is copied, and the stores `.pnpm`, `.store` and `.bun` are folders with links as well, so a script that asks whether the install is complete gets the same answer. A package of the project itself (a workspace) is the one of the main checkout, as in the check. With no `node_modules`, as in a project that is not JavaScript, or one git does not ignore, nothing is lent and nothing is said.

## Trying the flows with `mock`

The mock answers in text and changes no file. So `build-task`, and `bug-fix`, `chore` and `spec-change` through it, stop at `stuck` with "the builder changed nothing": that is the expected end, answer `stop`. To see the approval and the merge without a model, use `openflow test build-task`, whose cases stand in for the commit, or point the builder at a command provider that writes a file.

## Limits of the format met while porting

- **`access: read` detects, it does not prevent.** The reviewer still shares the builder's worktree; a change to it fails the review (`wrote_files`), and only a sandboxed command provider or opencode's edit permission stops the write itself. A check command that leaves files git does not ignore fails a review that runs it. Draft, critique and audit agents run in the main checkout, where someone else's change during a read-only node is counted against it.
- **A task that is not merged still counts as done.** `spec-change` skips the tasks that depend on a failed one, but `build-task` succeeds after `keep` or `reject`, so a dependent task then starts without that work. It is told to stop, and still needs a person's approval.
- **A loop that runs out without an `exhausted` edge fails the run**, and an `exhausted` edge cannot lead back into a loop. This applies to the `changes` choice (five times in `build-task`) and to a task list that stays wrong.

## Engine bug found

A sandboxed script node with a `shell` that is not a POSIX shell fails. `{ type: script, file: x.mjs, shell: node }` ends with `Cannot find module ... 'node' '.../x.mjs'`, because the sandbox wrapper runs `<shell> -c "<command>"` (`src/flow/run/exec/script.ts`, `wrapShell`), and `node -c` means "check syntax". With `sandbox: false` it works. The templates use `run: node "$OPENFLOW_ROOT/.flows/scripts/x.mjs"`.

Also: `openflow init --template` finds a script's helper only when the path is named in a file it already copies, not through a JavaScript `import`. The scripts name `scripts/graph.mjs` in a comment for this.

## Not covered

- Records: ids, statuses, typed relations (`part_of`, `depends_on`, `cites`, `ships_in`), search, tags, attachments, projections and `tree`.
- Screens: board, roadmap timeline, lists per domain, saved views, the "Needs me" grouping of cards with a shared cause, and the context page.
- Domains as installable bundles with their own roles and screens. (Saved in the backlog: a group of flows as a domain, each with its own ways to follow the work.)
- Remote pairing of a phone or another machine, push notifications, desktop app.
- Usage statistics (`openboard stats`) and session limits (`max_sessions_per_day`, repeat budgets). Spending is limited by `budget` and `limits` (cost and tokens); there is no step or idle limit.
- Provider suspension after repeated failures, pause on authentication errors, and switching a model from a banner. `fallback_models` covers provider failures within a run.
- Delegated approvals (`approvals.delegate` and `keep`).
- Per-role shell and edit permissions, and the hooks that refused writes to protected paths. Script and command-provider nodes are sandboxed; opencode agents follow their own permissions.
- The primary agent that answers questions about the board, proposals, handoffs, `board_block` and questions routed to a planner.
- Pushing: nothing is pushed. `merge` and `tag` stay local.
- Signals that file incidents from probes or from repeated runner failures.
- Backup, restore and journal repair commands for `.board/`; existing boards are not migrated.
