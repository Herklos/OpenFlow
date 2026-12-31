# Changelog

## Unreleased

### Added
- `build-task` merges only what was checked. When the base branch got other work since the check, the two are merged on the branch of the task and checked together first. If that passes, the result is merged without a second question; a conflict or a failed check goes back to the builder, and the work is reviewed and approved again. Before, two changes that each passed could break the base branch together while both runs succeeded, and a conflict ended the run as failed. Take over the new `build-task.yaml`, `merge.sh`, `check.sh`, `commit.sh`, `catch-up.mjs`, `facts.mjs`, `unfixed.sh`, `undecided.mjs` and both prompts together; a flow of your own that calls the older scripts works as before. `bug-fix` and `development-task` need the new inputs of `build-task` (`fails_before`, `quick`, `sensitive`, `rules`): add them to a `build-task` you changed, or `validate` says which is missing.
- Facts beside the question about a merge, counted by a script: files and lines, tests before and after, tests switched off, package files, and files you name as `sensitive`. `quick` is a shorter command that runs before the check.
- `bug-fix` shows that its test proves something: the check runs on the code without the fix, with the new tests put in, and has to fail there. `proven: false` leaves it out.
- `build-task` gives what the reviews found and what held up the agents as outputs (`findings`, `hindered`), takes `rules` for the reviewer, and holds a rule on trial against your answer (`trial`). The rule merges nothing.
- The development pack (1.3.0) learns from its work. Findings, paper cuts and the rule on trial become records. `development-papercuts` proposes a task for what held agents up three times, `development-rules` and `development-rule` turn a mistake that came again into a rule for the reviewer, attacked by another agent, tried on old changes and accepted by a person, and `development-health` tells each morning which runs failed or cost far more than usual.
- `openflow stats` and the page hold each figure against the period before, together with the one that guards it: faster counts as better only while as much passes the first review. `openflow list` and the page show how long a flow usually takes, without the time a question was open.
- A benchmark from your own merged work. `openflow eval from-commit <commit>` drafts a case that starts from the commit before and is judged by the tests that came with it; `run` checks a case with a command, `at` and `hide` say what the agent starts from. A case that proves nothing is refused before anything is spent, and the result names the models that no other beats on price and success.
- `openflow limits set 10 --chain`, and **Settings > Spending**, set the money limit for a run and all that it sets off. It could only be written in `config.yaml`.
- On a narrow screen a run has **Details**: its inputs, cost, the runs it set off and its outputs, which only a wide one showed.
- `finish_after` on an agent step, shorter than `timeout`: the agent is told to finish with what it has before it is stopped. The review of `review-branch` uses it.
- The development pack (1.2.0) goes on to the release. `release-open` puts a version, its goal and the tasks a person picks into one milestone, `release-ready` asks whether to release when the last of them is done, and `security-check` looks for keys left in the files and, with a command of yours, for packages with a known hole; `security-watch` does it each Monday and tells each finding once. The shared kind `milestone` has a `version`: add that field to a `milestone` kind you have already.
- The flow `release` takes a `repository`, and saves the notes and the tag there.
- The product pack (1.2.0) knows who uses the product and looks at it as they do. A defect becomes a task, and its feedback is fixed when the task is done. `persona-review` keeps what is known about a user, and marks what no feedback shows as an assumption. `design-options` draws two or three designs for an approved brief. `coherence-check` finds what a text says against the vision or the rules of the interface, also while a brief is written. `experience-walk` looks at pictures of the program as a persona would, and a person picks which findings count.
- Proof beside the question about a merge. `build-task`, `review-branch` and `development-task` take a `proof` command that runs on the commit in question: what it prints and the files it leaves in `$PROOF_DIR`, such as screenshots, are shown to the reviewer and to the person. One that fails or shows nothing sends the work back. Without it, `build-task` shows the end of what the check printed.
- `limits: { chain_cost_usd: 10 }` in `config.yaml`: a money limit for a run and all the runs that triggers start after it. The chain pauses where the next model call would begin, or while one works, and one `openflow resume` allows the whole chain as much again. Without the key nothing changes.
- A flow test can follow one record through several flows. `follow` names the flows whose triggers act, `flows` gives the steps of their runs, `change` starts the first flow as a person's change of a record would, and `expect.runs` says how each run ended. A chain that goes round, a start that is refused and a later run that fails all fail the case. Eight packs whose flows hand work to each other have such cases.
- What a chain of flows cost: `openflow status`, its `--json` and the page show how many runs a run set off and what all of them cost with it, and link one run to the next.
- `nodes.<id>.cost_usd` and `run.cost_usd` in expressions, called runs included, and `run.cost_usd` for a flow trigger. The `development` pack writes on a finished task what its build cost. A test step gives a cost with `cost_usd`.
- `person: true` on a field of a question: where the config names people, the answer is one of them and their id is kept. The `accounting` pack asks for the claimant of an expense claim so, and a claimant written as nobody can no longer approve their own claim. It also goes on the inputs of a flow, checked at every start but a trigger's, and `purchase-request`, `change-approval`, `project-hours` and `supplier-account` take who asks, worked or entered so.
- The support pack (1.9.0) answers the many tickets of one outage with one approval: `outage-open` declares it, new tickets about it are linked and get no question of their own, `outage-reply` drafts one message that a person sends, and says when it is over. `help-pages` leaves the tickets of an outage out, and `ticket-waiting` watches those that got the reply to all once it is over.
- The `accounting` pack (1.0.0), on top of `finance`: expense claims from a receipt to approval and payback, VAT returns added up by expressions, and a month close that closes only when its list is done. Nothing is paid or filed by a flow. Invoices of `finance` now keep the VAT on them (`vat`), read by `invoice-intake` and corrected in its question.
- Working hours: a duration `4wh` beside `2wd`, and the functions `add_workhours` and `workhours_between`. The support pack (1.8.0) promises replies in working hours: a ticket's `reply_by` is a date and time, and `ticket-escalate` speaks up only inside working time. A `datetime` field with `deadline: true` also takes a plain date, so tickets made before stay as they are.
- `finance` 1.4.0: a changed bank account holds the payment until it is checked with the supplier, by two people where the config names people (`supplier-account`); a refused first account keeps it held. Suppliers keep the checked account, and invoices the one they name.
- The operations pack (1.3.0) takes in alerts: `ops-alert` opens an incident, a repeat joins it and counts, and resolved closes it, with no model. `ops-alert-file` reads `inbox/alerts/*.json`, also in Alertmanager's form, a person rates each new incident, and the on-call report names the noisiest ones.
- A pack can build on another one: `needs_packs: [finance]` in `pack.yaml`. `add`, `init --pack`, `packs update` and the page install a missing one in the same go, and `packs remove` keeps one that is needed.
- `approvals: { of: 2, alone: true }` on an option: two different people where the config names people, the one owner where it names none. A rule, a due date or the owner agent can never choose it.
- A `record` node with `create` and `key` takes `where`, so that a repeat joins the record that is still open and leaves a closed one alone. The function `gist(text)` gives what a message says without its dates, times and numbers, to compare alerts.
- `pages:` on an `http` node reads every page of a list (`next` address, `Link` header or changed query) and fails rather than give a list cut short. The data pack (1.1.0) has `data-fetch`, which puts such a list into `data/raw/` as CSV after a person approves.
- A pack `project` for project management. A plan from a brief, tasks from the notes of a meeting, one question for each late task, near milestone and risk to look at again, hours and costs that somebody else approves, the budget against what was used (each currency apart, and a word to the owner at 80 % and 100 %), a status of every active project each Friday, and a closing report. The figures come from the records, never from a model.
- `while_waiting: start` on a schedule: a run that only waits for people no longer holds back the next one. A run still at work does, as before, and without the key nothing changes. The reminders and the weekly status of the `project` pack use it.
- `for_each.once` also leaves out the items that another run of the flow is still at, such as a question nobody has answered yet, and takes them up when that run is cancelled. An item whose called flow `one_at_a_time` kept from starting no longer counts as done.
- In 35 scheduled flows of 27 packs an unanswered question no longer holds back the later ones, and an open one is not asked twice. Each record has a question of its own where that was missing, its answer is written at once, and a late answer does not undo what changed meanwhile. The versions of these packs go up. Also mended there: `transport-papers` could write a new date on the wrong vehicle or driver, `ticket-escalate` never escalated a ticket a second time, and a care review put off with "Not now" was not asked about again. After the update, a question that an old run still has open may be asked once more. At a supplier whose order waits for an answer, what runs low meanwhile is asked about with the next order. In the `restaurant` pack, a delivery that came now empties what was noted for the order.
- `compliance-watch` marks new gaps each day, also while nobody has read its last list, and tells what is due soon once for each date. `course-prepare` closes its list before the next morning looks again. When a lease or deal was closed while its question was open, the letter that was sent to the tenant is still kept on the lease, and the deal still notes that a message was sent and the next step written. In `ops-reviews`, a second review date of the same asset is asked about the Monday after the first is answered, not two weeks later.
- Packs share records for a `project`, a `milestone` and a `task`, as they do for a `contact`: `needs_kinds` writes them once, with the kinds they link to, and then they are the project's. A kind of your own with such a name stays, and `openflow add` and `packs update` say which fields it lacks and for which flow. In the `product` pack, adopting a quarter's plan can make its milestone and first tasks in the same answer.
- `openflow phone`: answer the questions that wait from a paired phone, over Tailscale. Each answer is confirmed with the phone's fingerprint, face or screen lock, for the question as it was shown; notifications say nothing of the project. Off until you turn it on. `phone: false` keeps a question at the desk.
- `openflow status` without a run says how the project stands: the host, what needs you, what is open and what ended last. `openflow runs --limit n`.
- `docs/THREAT_MODEL.md` covers OpenFlow: what threatens a project, what stops it, which test shows it, and what is not defended.
- `openflow add <git address>#v1.2` takes a pack from a tag, branch or commit, `openflow packs update <name> --to v1.3` moves it, and `packs.lock` keeps the commit the files came from. `openflow packs update --diff` shows the lines that would change.
- A page without a valid key has a field for it, says when the key was replaced, and tells how to get one. **Settings > You** has "Sign out". A page opened through a tunnel with another port says which port to use, where it showed raw data.
- A refused start that is not wanted can be taken off the list: "Leave it" on the page, `openflow needs --leave <flow>` in the terminal.
- `openflow schema` gives the JSON Schema of a flow file. With `--write` an editor completes the keys of each step, says what they mean and underlines mistakes.
- Pack `school` for the office of a school: enrolments and the papers they need, absences with a call home for every one nobody explained, leave that the head decides on, and trips with an answer from each family. The office sends every message.
- Pack `care` for visits to older people at home: a visit nobody has confirmed half an hour after its hour is asked about until somebody goes, visits of a carer who is away are given to another one by one, and what carers notice is passed on in their words.
- Pack `transport` for rides of passengers: requests, the vehicles with room and the drivers who are free at that hour, a sheet for each driver, and a question before an inspection or a licence runs out.
- Pack `energy` for energy producers: meter readings from a CSV, a plant that stands still asked about until it runs, each month against what was expected, and the buyer's statement against the meter and the agreed price.
- Pack `sport` for teams, on top of `association`: fixtures, answers of the players, squads that refuse whoever must not play or has no valid licence, and players who stay out until somebody has cleared them.
- Pack `museum` for collections: objects from the letter that came with them, loans that show what is needed elsewhere at that time, condition reports before and after, exhibitions, and a monthly look for the objects nobody has seen for longest.
- Pack `places` for places of worship and culture: rooms that are never given twice, regular uses, who serves at each service or concert, and collections counted by two people and compared with the bank slip.
- Pack `development` from the list of tasks to merged work: it shows which `task` records are ready and why the first is first, has `build-task` build the one you pick, and writes on the task what came of it. A task whose work was rejected, left on its branch, failed or was stopped is set to blocked and says where the work is. It needs the flow `build-task` of `openflow init`.
- Eleven more packs bring cases to compare models and prompts on (`openflow eval`): finance, sales, hospitality, ecommerce, property, health, product, logistics, community, compliance and public. They say what a mistake costs: a gas smell called routine, a total that was guessed, an order hidden in a message. They have run with the mock provider only, not with a real model.
- The tests also run on Node 26.
- After a crash or a power cut an agent goes on in the session it had, where the provider keeps one, and is told that it was cut off. One that starts again is told to look at what is there first.
- `needs`, `status`, the page and a notification show a run whose journal is damaged, with `openflow repair <run>`. Until now only `doctor` did.
- OpenFlow says when it was away: from when to when, which steps were cut, how many scheduled starts were missed. In the log, in `status`, on the page, and with `restarted` in `notify`.
- `keep_awake: true` in `config.yaml` keeps the computer awake while a run is at work.
- `doctor` warns when flows start by themselves and no service is installed, and `service install` on Linux offers to let it run while you are logged out.

### Fixed
- `build-task` and the flow maker said "merged" when the project was on a branch made from the work and the base branch did not have it. Only the base branch counts now, and a checkout on another branch is refused.
- A power cut in the middle of a merge left a lock and half a merge behind, and every retry was refused. The same step of the same run takes its lock back and ends the merge from exactly the files that were checked. A run that is cancelled in the middle of a merge no longer keeps the others waiting. When git itself was cut off while it wrote files, the step says what to do.
- A merge no longer trusts git's exit code alone: `build-task` and the flow maker look whether the base branch has the commit. They refuse a base branch that is gone, a staged change of a submodule that git was told to ignore, and a file of yours that git ignores and would write over. They no longer undo a merge that somebody else has open.
- The question of the flow `release` names the branch and the commit that would be released, and a tag that was made just before a stop is no longer a failure.
- A yes to closing a month (`accounting` 1.0.2) that came after something had opened again ended without a word. It now says that the month was not closed, and why.
- `security-watch` (`development` 1.3.1) told the same audit result again each week when only a notice on the error output had changed.
- After two stops in a night, the second of which lost nothing, the page and `status` no longer showed what the first one cost.
- `today()` and `now()` in the `when` and `inputs` of a record or flow trigger go by the `now` of a flow test.
- `openflow test` runs a step in another repository also when its name comes from an input and is not declared, as the reference said.
- A run that had ended and went on after a retry could count for a limit with what it had used before the retry only.
- A power cut could leave a state file empty, and scheduled starts were then missed without a word. Files are now written to the disk first, and one that cannot be read is set aside and named.
- A scheduled start was lost when the host died between noting it and making the run.
- After `kill -9` a script outside the sandbox went on beside its own second copy. What a dead host left at work is now stopped first.
- A webhook whose secret is too short to be used was said to have none: `validate` and the log now say that it is too short.
- A `git` cut in a run's worktree left a lock that failed the step when it was made again.
- OpenBoard on macOS: a line written to a session's log just as the page server started was shown only with the next one.
- OpenBoard on macOS: closing the journal could fail with "file already exists" on the lock file. The lock is then freed under another name.
- By keyboard: Escape in the panel beside a graph goes back to its step instead of losing its place, and in a field it leaves the field first. On the graph itself the arrows go to its steps and Enter opens one, as its label says; with Shift they move the picture.
- On a phone the button that adds a step no longer covers the second line of the step above it.
- `openflow retry --accept` was refused while a host was running.
- A changed record that is not committed no longer stops the merge of `build-task` or the checks of `release`. Changes to other files still do.
- The check of `build-task` could pass on files that were not in the commit that is reviewed and merged. It now fails and names them when tracked files, or new files git does not ignore, differ from the commit as it starts, or when someone else changes them while it runs. A check may still write such files itself: it then runs a second time, in a copy, to see which are its own.
- The journal of a run says who cancelled, paused, resumed or retried it, and `status` and the page who cancelled it.
- A webhook call that is refused says why in the log of the host: no such flow, a flow with errors, no webhook trigger, a secret that is not set, or a signature that does not fit. It blamed the signature for most of them. The caller still learns nothing.
- A start that a trigger asked for and the flow did not take, such as a day where a date and time is needed, was only in the log of the host. `openflow needs`, `status` and the page list it with the reason. `openflow validate` names the common case, `{{ occurrence }}` given to an input with a time.
- A chain of `record` triggers stopped after eight starts whatever the work was, so a list of tasks that make each other ready came to a halt. Eight now counts the starts for the same record; flows that go round in a circle, or keep making new records, stop as before, also when a flow they call does the writing.
- A start that is refused because its chain is too long was only in the log of the host. `openflow needs`, `status` and the page list it, with the way to start it by hand.
- A command provider without `{model}` in its `command` runs one program whatever `model:` says, and two names on it passed as two reviewers. `independent_of` now refuses such a review, `validate` warns of it, and `status` and the page say that the model is not known.
- An answer the owner agent gives with `flow_decide` can say which question it read (`since`), and is refused when another is asked by now.
- `openflow run`, `up` and `web` in a git worktree that has a `.flows/` of its own say that they use the main checkout. They did so without a word, and a check of the worktree checked something else.
- `sum`, `avg`, `sum_of`, `totals` and the figures of a screen add decimals as they are written: `sum([0.1, 0.2])` is `0.3`, so the two sides of an account can be compared. `totals` keeps the three decimals of currencies that have them.
- A kind with more than 1,000 records showed its oldest and called them the newest. The page now has the newest, a board the newest 100 of each column with the true count, and a calendar every record of the weeks shown.
- `prompt.md` of a run, and `openflow log --prompt`, start with the role and the `system` text the model was given.
- An `http` step reads text in the character set the server names, so accents of older servers are kept. A whole number too large for JavaScript stays as it was written, as text, where it was rounded to another one; the same in answers of tools, polls, webhooks and scripts.
- An answer that is no text (a PDF, a picture) became broken text in an `http` step. It is kept as a file. With `output_as: file` it may have 50 MB, not 5, and a name with accents is read from the header.
- Pictures and files in the answer of a `tool` step were dropped, and the step succeeded with an empty text. They are kept with the run and named in `files` and `links`.
- The result of a conversation could only be accepted or dropped once the agent had given its last reply. What the person says about a result now has it written again.
- `openflow talk` on a conversation that has ended prints it, where it refused; `openflow log` had the agent's side alone and now names it.
- The development server of Expo uses `ws` 8.23.4, without the memory fault of GHSA-rx28-c24h-x234. It was never part of the built page.
- What the agents of `build-task` are told and given: a later round names the commit that holds the earlier work and only the notes there are, the reviewer knows that the work is committed, and both find the packages installed in the main checkout, so that they can run the check. The worktree is made by a first step, `prepare`, so its branch is `flow/<run>/prepare`.
- When the check of `build-task` failed for a reason that was the computer's, after a review or a person had sent earlier work back, a builder that rightly changed nothing ended the run at `stuck`. The check now runs again, within the limit of its loop. Work that a review or a person sent back and that comes back unchanged still goes to `stuck`.
- The commits of `build-task` cut a long first line of the task at a word, and keep the whole line in the body.
- The page offered a "Tree" for records that link to several others of their kind, such as the tasks one waits for, and put each under the first. It is for a link to a single parent.

### Changed
- A step that was at work each of the last three times the host stopped asks a person before it starts again. It ran again without limit.
- A list that calls a flow for each item no longer slows down as it grows: 1,000 called runs that took 35 seconds take 7.
- `Go to` on the page finds records too: by title, by id, or by anything written in them.
- A long flow says how many steps it has while some are out of sight (`Show all 8 steps`), and one press then shows them all.
- The map of a domain also joins flows that hand each other records: one writes a kind, the other starts from it. It drew them as if they had nothing to do with each other.
- A misspelled input or step name is met with the one that is close, in `validate` and `run`. `openflow show <run>` points to `status`; `status` names three of the runs a list called, not all; and it says when the mock provider answered in place of a model.
- The reference is one page for each subject (`docs/flows/`), found from `docs/FLOWS.md`.
- Two libraries used to build the page, `cross-spawn` and `node-forge`, are at versions without their known holes. What `npm audit` still names is read when the page is built, or not at all, and is not in what you install.
- `openflow status` of an ended run shows a few lines of what each step gave, not the whole log.
- `openflow run` says how far a list is while it runs (`tests: 30/40 items`, at most ten times), and names a failed item at once, with why.
- The end of a run, and `status`, show the items of a list by name with the last line of each script, not as JSON: a few that passed and a count. `run` shows those that failed with the command for their log. `--json` is unchanged.
- OpenBoard: the epic, agent and filter menus stay on the page when the filters wrap to its left edge.
- `npm test` no longer fails on macOS because its temporary folder is reached through a link. The tests on GitHub install what the tests use, stop and name a test file that never ends, and run once for a commit that is pushed to two branches. Tests of the page no longer click a button before it is ready.

## 0.24.0 - 2026-12-30

### Added
- More than one person: `people:` in the config, with groups. `assignee` then says who alone may answer, `except` who may not (such as `{{ run.by }}`, who started the run), and `approvals: 2` on an option takes two different people. `openflow people key <id>` makes a key that opens the page as that person; only those with `manage: true` change flows and settings there, and they answer where the names leave nobody. Without `people` nothing changes.
- A question whose `assignee` turns out empty, such as the owner of a record that has none, is for those with `manage: true`; `anyone` asks everybody. Who asks for a change (`operations`) or a purchase (`procurement`), or starts that run, cannot approve it, and an appeal (`community`) is not for the person who decided, when `people` names them.
- `worktree` on an agent or script step: work that starts from a branch, tag or commit you name (`from`), or on a branch that is there (`branch`), in this repository or in another one named under `repositories:` in the config. The page has it under "Works in".
- A script can have a named secret: `env: { TOKEN: "${{ secret.deploy }}" }`. It is masked in what the run keeps, and a dry run gives a made-up one.
- An `http` step sends files: `files` as a form, `body_file` as the whole body. A mail draft takes `attachments`. Both name a file of the project or one the run keeps.
- `action: copy` for files, also to put the attachments of a mail where they belong.
- `review-branch`: the check and a review of a branch someone else wrote, read by a person before it is merged. `build-task` takes `repository` and `from`.

### Fixed
- When many starts arrived within a second (a burst of webhook calls), two could get the same run id, and the second was answered as accepted and never ran. The random part of a run id has eight digits in place of four; runs with the shorter ids stay as they are.
- The agent tool `flow_status` said that a run a trigger had started did not exist.
- Two runs that start in the same second no longer take the same id. They shared a journal, and the host could stop.
- The flow editor keeps `unsupported: skip` when the files of an agent step are typed, and a comma inside `{{ }}` or `{a,b}` no longer cuts an entry in two. A comma typed at the end of a list stays.

## 0.23.0 - 2026-12-30

### Added
- `wait` with `for`: a run waits until a record fits (`record`), a service says so (`check`) or a file is there (`files`), found by a key, and `up_to` says for how long. It lasts over a restart, and what came first counts.
- `type: record` triggers: a flow starts when a record is made, is changed, or becomes something, such as a story that becomes approved.
- The support pack follows a ticket that waits for the customer: after five working days without an answer a person chooses to close it, escalate it or wait longer (`ticket-waiting`).
- `openflow status` says when a step was tried more than once in its current visit, with the time, tokens and cost of the last attempt.
- `openflow run <flow> --dry`: the flow runs in a private copy of the project, reads for real, and lists what it would send, change and wait for. Nothing is sent. `--answer step=value` stands in for a step or a person (`spec/approve=...` when two called flows have a step of the same name), and `--json` prints the report. It names the steps whose models it will pay for before it starts, and counts what it cost also when it is stopped.
- `doc_text(output)`: what a `file` node read, whatever the format, as text for a prompt. The packs use it.
- `unit_from: currency` on a money field of a kind: each record in its own currency, and one total for each. `totals()` does the same in a flow, and `validate` says where it is missing.
- `xml()`, and `{name:xml}` in `lines()`, for values inside XML.
- `openflow records check` warns of a record that others take more of than it holds (`share_of`).

### Fixed
- Totals no longer add amounts in different currencies together. The finance and procurement packs say the currency of each amount, and so does the monthly summary.
- A customer's answer by mail goes under its ticket instead of opening a second one (`ticket-followup` in the support pack), found by the mails it answers, or by a ticket number in the subject when it comes from the address of the ticket.
- The sheets of a workbook come in their own order, with their full names.
- A file named `.xml` that would not be valid XML, such as a payment file with a bare `&` in a name, is not written: the step says which line, and how to write it.
- `openflow run` handed to the host of another command carries its run on when that host stops.
- `openflow stats` counts what a stopped item of a `for_each` had spent.
- At the level `maker`, a review is held against the last model of every item of a `for_each`, not only of the last one.
- When a cap stops an agent, its next request no longer leaves; and one that had left is no longer priced as if its input were new.

## 0.22.1 - 2026-12-30

### Fixed
- A step cancelled from another terminal counts what it had used, so a daily cap holds. Before, `openflow limits` showed too little and more could be spent than the cap.
- `openflow retry` goes on inside a called flow that failed or was cancelled, at the step where it stopped, and pays for no finished step twice. `--all` starts it again, and so does a change of the called flow.
- In a project that has OpenBoard too, an opencode started by OpenFlow no longer starts OpenBoard's own paid work, and OpenBoard's log no longer fails read-only steps or stops the commit and the merge of `build-task`.
- On Linux, sandboxed scripts and commands have a `/proc` of their own where the machine allows it. They see only their own processes, as root they can no longer read the environment of other programs, and a sandbox works inside the sandbox.
- The check of the sandbox gives up after 10 seconds instead of waiting for ever.
- `openflow init --provider` works on a config that has no `providers:` yet.

### Added
- `openflow retry <run> --accept`: takes the answer of a read-only step that was refused since files changed while it ran, without asking the model again.
- `openflow retry` says when the flow, a prompt or a model has changed since the run was started: a retry goes on with the old ones.

### Changed
- `build-task`: a builder that says `BLOCKED:` and why goes to a person, and nothing is tested or reviewed. The builder reads the files the task names first, the reviewer rejects changed files the task does not call for, and a commit is named by the first line of the task and its round.
- `spec-change` splits a specification without reading the project.

## 0.22.0 - 2026-12-28

### Added
- A review with one maker: `independent_of: { nodes, at_least: model }` on a step, or `independence: model` in the config, accepts another model of the same maker, never the same model (`same_model`). `status` says when a review was accepted this way. The default stays another maker.
- `openflow models pick` chooses builder, reviewer and writer. With one maker signed in, it and `openflow init --models` take its two best models and set `independence: model`; `init --provider claude` does the same.
- `access: { files: [...] }`: an agent reads the named files of the project and nothing else.
- `openflow list`, `show` and `run` say what a run of a flow has cost: `about $0.05 a run, up to $0.12 (18 runs)`.
- `openflow limits` and the digest say what each cap will have spent by midnight, and which one will probably be passed.
- Notification `limit_near`, when a part of a daily cap is spent (`limits.warn_at`, 0.8 when not set). A `notify` entry may leave out `on`.
- `share_of` on a number of a kind: the records that link to the same record never take more than it holds, also when two runs write at once. The restaurant pack holds its bookings to the places of a sitting.
- `sum_of(rows, 'qty * price')`, `groups(list, 'key')`, and `{starts:time}` in `lines()`.
- `openflow web`: a review made by another model of the same maker is said at the step, in the report and where a person decides. The flow editor sets how different the reviewer must be for a step, Settings, Roles for the project.
- `openflow web`: what a run usually costs, in the list of flows and before a run is started. Spending says what each cap will have spent by midnight, names the caps that will probably be reached, and sets when you are told.
- `openflow web`: an agent can be given some files only, and a number of a kind of record can be a share of a number of a linked record.
- `openflow web`: a refused value is said at its field, also when the server refuses it.
- `openflow web`: a new name for a status is followed by the shares that leave the status out.

### Changed
- Steps of the packs and starter flows see less: a document is read before the agent, and most steps have no tools or cannot change files.
- `''` in a link, number, yes/no, date or enum field of a record is an empty field. `get` with an empty id gives `null`.
- A record that the `when` of an input or a question leaves out is refused (`record_not_offered`) when a person starts a run or answers, as on the page.

### Fixed
- A request to a model that is stopped is priced with the cached price for what was cached: a real one counted $0.0132 where about $0.0024 is right.
- The digest counts what cut-off and late-stopped attempts and evaluations have spent.
- Linux: a sandboxed script starts in a project whose path goes through a link.
- A kind that does not load is named as such by a flow that uses it, not as unknown.
- `openflow web`: a request refused while its body is still arriving, such as one over the size limit, gets its answer. The connection was closed at once, which on macOS could reach the caller as a reset connection instead.
- Tests: the money test no longer depends on the machine's language, the sandbox tests expect the error macOS gives, and the service tests work in a temporary folder behind a link.

## 0.21.0 - 2026-12-28

### Added
- One-line install: `install.sh` installs, updates, repairs and uninstalls a release of OpenFlow, checked against its checksum. It takes over an `openflow` that `npm install -g` linked from a checkout, and leaves an OpenBoard install alone.
- Pushing a tag `openflow-v<version>` builds the archive and publishes the release on GitHub.
- `openflow doctor` says when a project was set up by another version, and that `openflow init` puts a missing file back.

### Changed
- `install.sh` and `scripts/release.sh` are about OpenFlow. OpenBoard is installed from its own repository.
- `openflow service install` goes by the link of the installed version, so the service still starts after an update.

## 0.20.0 - 2026-12-27

### Added
- `max_cost_usd` on agent and chat nodes: the most one attempt may cost.
- A step or a run that is due and has not started says why (`held`): no place, a daily cap, a provider that is suspended, the limit of runs. `openflow show` and `status` print it.
- `uncertain:` on a question names the fields that may have been read wrong, and the page marks them. Finance, insurance and logistics use it.
- `openflow records duplicates --ignore <a> <b>` remembers that two are not the same person.
- `like: true` on a link offers who is on record already, with the same email, phone or name. `matches()` finds them in a flow, and `record` nodes list, join or set apart doubles.
- Pack `contacts`: a monthly check for the same person twice, asked about pair by pair.
- Packs: bills, chores, rent, inspections, farm jobs, asset reviews, classes and research looks come back on fixed dates, with one record or note for each. `household-repeats`, `ops-repeats` and `research-repeats` turn old records over, after asking.
- `access: none` on an agent whose prompt holds all it needs: it gets no tools, which makes it much cheaper and keeps it away from other records. 107 steps of the packs use it, and so does the judge of an evaluation.
- `effort` on an agent sets how long its model may think.
- `validate` and `openflow run` say beforehand that a review will be refused because both models are of one maker.
- `openflow status` shows what an agent at work has used so far.
- A request to a model that is stopped before it says what it used counts at an estimate, named as such. A run stopped again at the same cap suggests a higher one.
- Packs `restaurant`, `association`, `garage`, `buildings`, `library` and `veterinary`.
- `openflow needs` and the terminal prompt show the value a field already holds, and whether it may have been read wrong.
- Web page: Keep as a test case, on a step that asked a model, shows what the case would hold and what was left out as personal, lets the person leave out more, and adds it to an evaluation. `GET /api/flow/runs/:run/case/:node` gives the same draft.
- Web page: a step that is due says why it has not started: the places for steps, the flow's own limit, a daily cap or a provider that stopped working. A run that waits for its place says so too.
- Web page: an agent stopped at a spending cap reads as stopped at a cap, not as a failure, and the run says what resuming does. The flow editor sets the most a run and an attempt may spend.
- Web page: Check side by side, on a question with a picture or text and fields to fill in, keeps the file in view beside the form. Values that were read with doubt are marked until they are changed.
- Web page: while a new record or a request is typed, someone with the same email, phone or name who is on record already is offered.
- Web page: Not the same, on a possible duplicate or while comparing the two, takes the pair off the list. The pairs set apart stay listed below it.
- Web page: Settings, Spending says what happens to an agent at work when a cap is reached.
- Web page: the editor of an agent sets what it may do in the project (`access`) and how long its model may think (`effort`).
- Web page: the replay tells a wait, a stop at a cap, a tool call and a message in words.

### Changed
- A cap stops the call that takes a run past it, instead of only the next one. `limits.on_over: finish`, or `on_over` in the `budget` of a flow, keeps the old behaviour.
- `support`, `sales` and `property` offer the contact a request is probably about.
- The README is about OpenFlow only. The guide of OpenBoard is docs/OPENBOARD.md.
- Web page: opening a picture of a question shows it at its own size.

### Fixed
- An `occurrence` trigger with a long `before` starts for a record made late, as long as its date is ahead.
- A node run again after its record was merged writes to the record that stayed, and makes no second one.
- Finance: the due date is counted from terms such as "payment due within 30 days".
- Support: the summary of a ticket says only what the message says.

## 0.19.0 - 2026-12-27

### Added
- `show:` on a question puts files beside it: photos, scans, letters. The page serves them by number, and says when a file changed since.
- Scanned pictures and PDF pages are read as text with `tesseract`, when it is installed. What was read this way is marked `ocr`.
- `min` and `max` on number fields, held where a record is written, so that two runs cannot both take the last of a stock.
- A `contact` kind that five packs link to. `openflow records duplicates` finds the same person twice, `records merge` joins two records with its plan shown first, and `forget --linked` takes what links to a record.
- Kinds with `repeat:`: rent, visits and upkeep are entered once. Each date is in the calendar and its address, `occurrences()` and `next_occurrence()` give them, and the `occurrence` trigger starts one run per date.
- `timezone:` for the project and for a domain, and `at_zone()`. Schedules hold when the clock changes.
- Web page: the log of an agent reads as what it said and which tools it called, with what it has used so far, how long it has been quiet, and the raw log a press away.
- Web page: when a provider refuses calls (a limit, an overload) the step says so, with the time of the next try. An attempt that failed says what that means and where to go.
- Web page: the cost of a run by step, with every finished attempt counted, its budget, and models without a known price named as such.
- Web page: photos, text and PDF files that a question names are shown beside the answer.
- Web page: a number field says its limits, and a form refuses an amount past them before it is sent.
- Web page: the editor of a kind of record sets the limits of a number, and lets a date come back every week, month or year.
- Web page: a record that repeats is on each of its dates in a calendar, and says its next date elsewhere. It is not marked late.
- Web page: More, Merge with another shows field by field what stays and what goes to the history before two records become one. Contacts and other kinds with a name list their possible duplicates.
- Web page: Forget can take the records that link to it too.
- Web page: Settings, Calendar and the editor of a domain set the time zone. A domain with another clock than the reader says so.
- Web page: the flow editor sets the files a question shows, and the trigger that starts a run for each date that repeats.

### Changed
- Web page: Delete and Forget on a record are under More.
- Web page: a step that was started and waits for its turn is drawn as queued, not as running.
- Web page: Settings, Providers says that a sign-in was refused, or a limit reached, instead of "Signed in".

### Fixed
- `record new` takes `title=` for a kind whose title is one of its fields, such as a contact.
- Renaming a step in the editor also renames it in `attach`.
- What a call to a model cost is counted when the call fails, times out, is cancelled or dies with the host. Daily caps and budgets did not see it. Subagents are counted too.
- One slow first call no longer holds back every other agent under a daily cap.
- A key that a provider quotes in an error is masked before it reaches a run or a log.
- An opencode server left at work by a killed host is stopped at the next start or cancel.
- Web page: the editor of a kind of record takes a default amount with decimals, or below zero.
- opencode: a call that the provider refuses is written to the log with the time of the next try. Before, the step was silent for over a minute.
- opencode: what an agent said is logged before the tools it then called, not after them.

## 0.18.1 - 2026-12-26

### Added
- Web page: Settings, Calendar sets the working days, the hours and the holidays, and makes the addresses with which a calendar program on the same computer follows the dates of the domains.
- Web page: Settings, Connections shows the programs named to read and write documents.
- Web page: Forget cancels the runs that are not finished, names them first, and lists what may mention the person.

### Fixed
- The server passed on an answer without the time of the question it was read from, so an answer from the page to a question that had changed was taken. It is refused now, as `stale`.
- Forgetting with `cancel` was refused while a host was running.
- What is held about someone also lists the knowledge indexes and evaluations that hold the text.

## 0.18.0 - 2026-12-26

### Added
- Documents: `file` reads PDF, Word, OpenDocument, spreadsheet, mail and calendar files and writes PDF, Word, HTML and calendar files, through converters found on the machine or named in the config. With none, a file reads as empty and `scanned`, with the reason.
- `attach` gives pictures and files to an agent. `unsupported: skip` leaves out what the model can not take, and names it.
- `table` fields in questions, with typed columns, and `md_table()`.
- `poll` trigger: a flow starts for each new item of a service, such as a mail. `openflow poll` tries it. `docs/CONNECT.md` has recipes for mail and calendars.
- `one_at_a_time`, so that two runs for one customer wait for each other.
- Due dates in working days and hours, with holidays. An address per domain for calendar programs.
- Personal data: fields, titles and bodies marked `personal`, `keep_for` on a kind, and `openflow records due-to-delete`, `purge`, `about` and `forget`, which shows its plan first.
- Rules: `eval_add` turns a run into an evaluation case; `decide --all` answers what asks the same.
- `add` on a record changes a number in one step. `required: false` on `file`. Child runs read the files of the runs that called them.
- `run -i key=value`, `restore --force`, `day(date, language)`.
- Packs: health practice, public services, agriculture, logistics, translation, production, construction and insurance, 34 in all. Nine older packs use documents, mail and personal fields.
- Web page: kinds of records are made and changed under Records. Statuses and fields are put in order, renamed and removed, and before saving the page says what happens to the records there are.
- Gesture `kind`, and `GET`, `PUT` and `validate` on `/api/flow/kinds/:name`. A link field of a kind takes a `title`.
- Web page: Settings, You keeps who you are in the browser. Overview then starts with what is in your name, and requests and records have a Mine filter.
- Web page: browser notifications when something starts to wait for you, joined into one when there are several.
- Web page: documents, runs and figures print without the chrome. Any table can be copied for a spreadsheet or saved as CSV.
- Web page: a field of `type: table` in a question or a form is a table to correct, with cells pasted from a spreadsheet.
- Web page: a record says what is wrong with it.
- Web page: with rows ticked in a table of records, a flow is started for each of them. `GET /api/flow/kinds/:name/flows?ids=` says which flows take which records.
- Web page: rules are made and changed under Settings, from conditions picked in a form, and shown in words. A condition that the form can not hold is kept as text.
- Web page: when several requests ask the same, one answer can be given to all of them.
- Web page: a queued run names the run it waits for, and a service that a flow asks for new items and that keeps failing is shown on Overview.
- Editor: tables to correct and their columns, files given to an agent or a conversation, triggers that ask a service for new items, one run at a time, documents to read and write, and fields about a person.
- Kinds: how long a record is kept, and which fields are about a person.
- Web page: a calendar of records with `until` draws each record as a bar from its first day to its last, and the editor of a domain sets it.
- Web page: Settings, Personal data lists the records past the time they are kept and finds what is held about someone, to save or to forget. Forget, also on a record, first shows everything it takes, what it leaves and what is out of reach.

### Changed
- An answer from the page goes only to the question that was read. When the question changed meanwhile, the page says so and shows the new one.
- What waits is listed by what it asks, not by the name of its step.
- Problems of records are told once for all the records that share them, and only errors are red.

### Fixed
- Six defects found by a review of 0.17, in how agents use services, file paths and settings.
- A gesture sent twice by a lost connection is applied once.
- Menus are no longer cut off by the list they are in.
- A dialog closes when you go back in the browser.
- Green and amber words keep their contrast on a row under the pointer.
- The small drawing of a run with branches no longer covers the due date in the waiting list.

## 0.17.1 - 2026-12-24

### Added
- API for the page: `/api/flow/rules`, the plan of an evaluation, and the gestures `eval` and `eval_stop`, which start and stop one in the running host, with its progress in the stream.
- Web page: Settings has Knowledge (what agents can look things up in) and Notices (quiet hours and the daily digest).
- Web page: a result of an evaluation held against an earlier one, and the tools an agent's step used.
- Editor: `key` on a step that creates a record, and `when` for the items of a step.
- Web page: evaluations are run from Settings, with the cost shown first, a limit to agree to, progress and Stop. Rules has its own tab, with what they answered.

### Changed
- Only one evaluation runs at a time in a project.
- An input that picks a record offers what fits the other inputs, when its `when` reads them.

### Fixed
- Saving knowledge sources through `/api/flow/config` no longer copies the ones kept in `.flows/knowledge/` into `config.yaml`.

## 0.17.0 - 2026-12-24

### Added
- `chat` nodes: a person and an agent talk until the person ends it, then the agent writes the result to confirm. `openflow talk` and `say`.
- Roles in `.flows/roles/`: a model, skills and standing instructions shared by agents of several flows. `openflow roles`.
- `proposals` on an agent: several attempts or models, and a judge, a check or a person picks one.
- `connections` on an agent: it calls the tools it was granted through a gate that keeps the secrets, and a write is refused, asked for or allowed.
- `file` nodes read and write text, JSON, YAML, Markdown and CSV. `openflow records import` and `export`.
- Knowledge: files, records and past runs searched by words, for agents, in a `search` node and with `openflow search --in`.
- `openflow up` can run as a service, `.flows/rules.yaml` answers low-risk questions, a daily digest and quiet hours, `backup`, `restore` and `repair`.
- Packs: flow-maker, which writes, checks and tests a flow from a description, and marketing, ecommerce, procurement, journalism, laboratory, quality, hospitality, household, compliance, grants, property and community.
- `key` on a record's `create`, `when` in `for_each`, `add_months()`, `{a,b}` in globs, `--json` on every list, and the inputs of a flow in `openflow run <flow> --help`.
- `openflow eval`: cases for an agent node, compared by model and prompt, with the number of calls and an estimate shown first; `eval add` turns a real run into a case. The support pack has one.
- A `figures` screen: counts, sums and averages over records, by status, another field or month, with bars. The sales, events and operations packs have one.
- Notes and history of a record, kept in `<id>.log.jsonl` beside it: who changed what, `openflow record note` and `record log`, and a `note` action for the record node.
- `deadline: true` on a date field of a kind: an open record past it is shown as late.
- Web page: filters, column totals, a choice of columns and New on every list of records. A bar opens the records it stands for. Ticked rows change together, copy, or save as CSV.
- Web page: conversations with an agent, permission for a tool with exactly what it sends, and records from a CSV file or pasted cells, with a preview before anything is written.
- Web page: proposals side by side, picked without seeing the models; roles and evaluations in Settings; packs in groups by kind of work.
- Editor: conversations, files and knowledge searches as steps, and what an agent may look up and use. Agents take a role and can make several proposals.

### Changed
- Web page: a long strip of screens has a menu with all of them, and a table takes the height there is.

### Fixed
- `openflow eval` works on flows that list their nodes, and asks once a case where a node has `proposals`.

## 0.16.1 - 2026-12-24

### Fixed
- `openflow providers`, `models` and `init --models` wait until opencode has filled its catalog. They read it too early, so a provider with a key looked not signed in.
- `openflow providers` and `doctor` refuse opencode 1.x, which has another server API, and name the command that installs a working one.

## 0.16.0 - 2026-12-24

### Added
- Connections and secrets: `http` nodes and `tool` nodes (MCP servers, over stdio or HTTP) read and write outside services. Secret values are masked everywhere, a write is not sent again without asking, and `openflow connections` and `call` try them.
- Records: kinds in `.flows/kinds/`, one Markdown file per record, the `record` node, and `openflow records`, `record`, `kinds` and `search`.
- Functions on lists, text and dates in expressions; `state` and `for_each.once` between runs; `wait.until`; a person's step with `assignee`, `due`, `remind` and `on_due`; triggers on new files and webhooks.
- `retry` keeps the items that succeeded, `idle_timeout`, `artifacts` and `openflow files`, and a provider that keeps failing is set aside until it is lifted.
- `openflow providers` and `models`, `init --models`, daily spending caps (`openflow limits`) for everything, a provider, a domain or a flow.
- Packs: `openflow add`, `packs update` and `packs remove`, `init --pack`, and built-in packs for product, content, support, sales, finance, people, research, operations, data, legal, education, events and personal work, each opening on its dashboard. The web server can list them and add one.
- `openflow new --kind`, `expect.records` in test cases, and `mock: { items: 1 }` to fill the lists of a made-up reply.
- Web page: Settings with today's spending and daily caps, providers and their models, and connections that can be tested.
- Web page: Records as a board, table, calendar and tree, a page per record, and forms to create and edit them. Records also work as a screen of a domain, which the domain editor can set up.
- The flow editor has forms for the nine step types, for due dates and assignees of a person's step, and for file and webhook triggers.
- Web page: Packs, to look through ready-made flows, boards and records for a field of work and add them.
- Web page: an input that names a record is picked by its title, and the page of a record offers the flows that can start with it.
- Web page: files of a run with small pictures, retry of only the failed items, and a provider that stopped can be used again from Overview.

### Changed
- `openflow test` takes under a tenth of a second a case on a project with every pack, and no longer depends on the models the project names.
- `openflow --help` is grouped by what you want to do, and `openflow packs` says what each pack does.
- `decide <run> <choice>` answers the one question that waits, in a subflow too.
- `run`, `decide`, `resume` and `retry` no longer wait for a date more than 5 minutes away: they exit 3 and leave the run to `openflow up`.
- A run of a flow without `outputs:` prints what its end nodes made in short.
- `init` with `claude` writes model names that the `claude` command takes; with `codex` or `gemini` it leaves them to be filled in.
- Waiting requests are grouped by flow, and a question of a subflow can be answered from the run that started it.
- A retry that would send something outside again lists it and asks first. A choice that needs a field says which.
- Overview groups flows under their domains when there are many, and a waiting request is headed by its run.
- The page of a record puts its empty fields in one line. An empty calendar month links to the nearest one with records.
- Run inputs and outputs are drawn as values, with the raw JSON one click away. Choices such as `to_pay` read as words.
- An error under a field goes when the field is typed in, and numbers accept a decimal comma.

## 0.15.0 - 2026-12-24

### Added
- Domains: `.flows/domains/<name>.yaml` groups flows and declares screens (board, graph, connectors, timeline, table, needs, metrics), in the web page and with `openflow domains`, `domain` and `board`. A flow can declare screens too.
- `openflow test` runs the cases of `.flows/tests/` with no model and no change to the project. Ten templates come with tests.
- `models:` names models in the config. Budgets per run and per day pause a run. `for_each` takes `key`, `needs` and `on_error`. A loop can `renew` the loops inside it. `access: read` fails an agent that changes a file.
- Triggers when another flow ends or a branch moves, notifications by command or signed POST, and `openflow stats`.
- `openflow new`, `show --mermaid`, `log --prompt|--output|--visit`, run names by prefix or `last`, inputs as `name=value`, and problems with file, line and column.
- `.flows/flows/gate.yaml`: OpenFlow checks itself with `openflow run gate`.

### Changed
- `decide`, `resume` and `retry` carry the run on when no host is running. A gesture the run cannot take is refused at once.
- A run that waits for a person no longer holds one of the `max_runs` places.
- Costs shown for a run include its subflows, and elapsed time survives a retry.
- `build-task` asks for help when the builder changed nothing, instead of asking to merge.
- A run with no title takes the first line of its first required text input. A script that fails without writing to stderr shows the end of its output.

## 0.14.0 - 2026-12-24

### Added
- OpenFlow: the `openflow` command runs graphs of agents, scripts, people and other flows, saved under `.flows/`. It has its own web page (Overview, Runs, a live graph, a flow editor, replay of any run), an opencode plugin and 15 flow templates. See `docs/FLOWS.md` and `docs/PORTING.md`. The package is now named `openflow` and still installs `openboard`.

## 0.13.0 - 2026-12-23

### Added
- A new web app is served at `/`: Needs me, Board, Roadmap, card detail, Activity, Agents, Settings, Product, Context and Stats run in the Expo app, with shared UI primitives, theme tokens and a responsive shell. The previous web UI stays at `/legacy` for one release window.
- Remote access: `openboard pair` and `Settings > Devices` pair a phone or another computer with an 8-character code, an `openboard://pair` link and a QR code that shows the instance fingerprint. Paired devices use a `read` or `decide` token. `decide` can approve, reject and answer only, and over plain HTTP only when `remote.allow_http_decisions` is on. `remote.hosts` allows named hosts, CORS is limited to the origins of paired devices, and a revoked or unused-for-30-days token is refused. `GET /api/instance` returns the instance identity and fingerprint.
- Multi-instance app shell: an instance switcher, Add instance with pairing link or host plus code and fingerprint confirmation, a persistent Agents sidebar with deterministic SVG avatars (`avatar_seed` in `.board/config.yaml`) and a runner Pause and Resume, with Needs me and Board as the only main tabs.
- Merged Needs me across paired instances, with filter chips and a reason when an item can only be read from a remote instance.
- Planner-first question routing: agent questions go to the planner first, which can answer or escalate to you. Needs me shows the route (builder, planner, you), an inline Answer form and a Settled without you section with trust stats, Fine and Overrule (optionally sending the card back to Ready). `openboard answer <id> "<text>" [--question <ref>]` answers a question; `routing.questions` (`owner` or `planner_first`) and `routing.timeout_minutes` are in `.board/config.yaml` and Settings.
- Provider fallback: Switch model on the stall banner (until the reset time, or as the role's new default) and a Fallback models card in Settings.
- Claude-style agent session logs with secret redaction, and a lazily loaded log drawer.
- Archive, restore and permanently delete for cards, tasks, specs, epics, milestones and workspace files, with confirmation, reference cleanup and protected-file guards.
- Native app: pairing screen with QR scan, secure token storage, bottom sheets, safe areas, 44 px touch targets, haptics and notification polling tiers.
- `openboard up` reuses the same port and token for a repo across restarts; they are stored outside the repo.

### Changed
- `routing.questions` defaults to `planner_first`. Set it to `owner` in Settings or `.board/config.yaml` to keep every question on you.
- `/x/<route>` and `/next` redirect to `/<route>` and `/`.
- The Orchestrator drawer and sidebar are redesigned. A failed, unavailable or silent turn now settles with an error and Retry instead of staying on Writing a reply, Cancel stops a hung turn, and Activity names the refused-inbox reason.

### Fixed
- Linux sandboxed shells no longer fail with `spawn E2BIG` when many board state directories exist.
- The board no longer loses its cards on a transient fetch failure, and several Needs me and headless-Chrome browser tests no longer flake.
- The gate no longer hangs when the web server shuts down or Chrome's page target is not ready.

### Migration
- Question routing is planner-first by default. Set `routing.questions: owner` to keep the previous behaviour.
- Bookmarks to `/x/...` keep working through the redirect; the legacy UI is at `/legacy` and is planned to go after this release window.

### Known limitations
- Not verified on a real phone or with a screen reader; the web app was checked in headless Chrome.
- Not yet dogfooded end to end on a live board; fixes will follow in 0.13.x.

## 0.12.6 - 2026-12-18

### Added
- Web UI for agent-suggested rules and context updates: suggestion rows with word and line diffs, stale and sent-back flags, Why and evidence, a History disclosure, and an inline Suggest change / Suggest update form.
- Runner stall visibility: when Ready cards are blocked and nothing is running, a stall strip in the shell says why (suspended role, daily or usage limit, paused runner, loop-parked card) with a reset time in local time and a primary action (Resume, Raise limit, or Inspect the trigger card). The Board Ready column shows a Can't start pill that links to the strip.
- Needs me starts with a Stuck now section and filter, with the trigger card joined under its blocker. Rejected inbox files move to the end of Needs me.
- A card that fails the same way 3 times in a row is parked by the loop guard (Paused after 3 failures) instead of suspending the role. Its drawer shows the loop-parked callout with Copy error, the attempts, Re-queue and Archive.
- /api/board, /api/view/needs and /api/health expose stall, blockers and parked loop-guard metadata.
- Stall banner Switch model: Until the reset time is a temporary `runner_model_override`; Make default saves the role's model in `.opencode/agents/<role>.md` and seeds the previous model as the first fallback in `roles.<role>.providers`. Settings, Fallback models, edits the chains. `runner_resume` accepts an optional `model`. `GET /api/models` returns the catalog, families, pauses and live overrides.
- openboard status prints a Runner stalled block when Ready tasks are blocked with nothing running, with the trigger card, reset time and recovery command. openboard doctor warns about blocked Ready tasks and reports broken symlinks in the project.

### Changed
- The Agents pill shows runner health only (suspended roles, daily or usage limit, paused, running, failed, idle). Rejected inbox files no longer change the pill; they count in the Needs me badge and appear in the Agents popover footer with Show in Needs me.
- The Needs me link has the accessible name Needs me: N stuck now, N approvals, N rejected files.
- Only one shell strip shows at a time: Offline, then No board server, then stall, then Server restarted.
- Page budgets: the first script is 131,762 B, the stylesheet 74,528 B, and all scripts together 344,683 B.

### Fixed
- Broken or cyclic symlinks inside the project no longer stop the runner from starting Ready tasks. Symlinks that point outside the project are still refused. Recursive reads skip node_modules and .git unless they are targeted.
- openboard status and doctor find the stall state when the project is opened through a symlinked path.
- Suggestions layout: pending rule suggestions stack vertically, evidence links are separated, inline links in suggestion text are underlined, and the Needs me order is consistent.
- Singular copy: "1 Ready card is waiting." and "failed 1 time in a row".
- The loop-parked card drawer no longer repeats the generic red Blocked: repeated_failure callout under the loop-parked banner.
- openboard status and Needs you call a card parked by the loop guard "parked by the loop guard", not "parked by owner".

### Migration
- None.

## 0.12.5 - 2026-12-17

### Added
- Settings, Attachments: opt in with `attachments.commit` so attachment files are committed with the repo. The default still ignores `.board/attachments/`. Turning it on backs up `.gitignore`. `.board/cache/` stays ignored. The page shows how full the 1 GB store is, and how to use Git LFS.
- A HEIC photo can show a JPEG preview using the OS decoder (`sips` on macOS, `heif-convert` on Linux when installed). The file itself stays a binary blob. Previews live in `.board/cache/` and that folder is safe to delete.
- Unified agent suggestion backend for rules and context (`board_rule_suggest`, refusal memory, revision and scan workflows).

### Changed
- Page budgets: the first script is 113,272 B, the stylesheet 62,600 B, and all scripts together 296,311 B.

### Fixed
- The Rejected inbox files card in Needs me uses even vertical spacing between rows and controls.

### Migration
- None.

## 0.12.4 - 2026-12-17

### Changed
- The card drawer Linked section groups incoming and outgoing relations. Each card is listed once, open cards before done cards, with a live pill. A long group shows three rows and Show all.
- Approve and Reject stay visible after you click. The drawer says Approval sent, Approval saved when the board server is not running, or that the decision did not apply, with Retry. The board card says Approve, the same word as the drawer.
- The drawer is a dialog. The page behind it is inert, and the drawer heading and footer are not landmarks.
- Page budgets: the first script is 111,552 B, the stylesheet 61,386 B, and all scripts together 284,483 B.

### Fixed
- After a refused approval, Retry approval shows Approving… and then Approved with the new column. The old refusal no longer stays on screen once a newer decision is sent or applied, or once the card is no longer waiting for review.
- After an approval or rejection applies, focus moves to the card title when it was on a footer button that went away.

### Migration
- None.

## 0.12.3 - 2026-12-17

### Added
- Needs me: the Rejected inbox files card lists each rejected file with its action and card, the reason, the next step and the file path, then Retry, Open <card> and Dismiss buttons (32 px, 44 px on touch). Each file has a Details section with the proposal, the cards involved, the reason and its code, who proposed it, when it was rejected, and the path with Copy path.
- The header pill for rejected inbox files is a button ("N rejected inbox files, show in Needs me"). It opens Needs me, scrolls to the card, focuses its heading and highlights it for 2.4 s (4 s, without motion, when reduced motion is on). With one rejected file its Details opens.

### Changed
- `GET /api/inbox` refused items add `proposal` (the original args, cleaned, at most 4 KB; never for chat), `submitter`, `rejectedAt` and `ids`.
- The Rejected inbox files card and the other Needs me cards use one spacing scale (16 px card padding).
- Page budgets: the first script is 102,104 B, the stylesheet 59,668 B, and all scripts together 275,493 B.

### Fixed
- One rejected file reads "1 rejected inbox file", not "1 rejected inbox files".
- A file the owner submitted from the CLI or the web shows Proposed by as "you".

### Migration
- None. Older clients ignore the new inbox fields.

## 0.12.2 - 2026-12-17

### Added
- Attachments in the web UI: the composer Attach chip shows upload progress and `N/10` once eight files are on the card; the card drawer Attachments section is a grid with a lightbox and undo; a board card shows a paperclip and the file count.
- Agents can attach files with `board_attach` (`purpose` is `input`, `output` or `evidence`), and the journal stores the role, session and model. An agent can add at most 6 of the 10 files on a record. The tool refuses a record the agent does not hold and did not file (`not_yours`), a symlink (`symlink`), a path outside the session tree (`outside`), a protected directory (`protected_path`), a name that looks like a secret (`secret_name`), an empty file (`empty`) and a file over 10 MiB (`too_large`).
- The drawer groups those files into Inputs, Outputs and Evidence and names who added each one (you, or the agent role). The lightbox caption and the timeline rows use the same line.
- README: a hero GIF and light and dark screenshots of the drawer, Needs me, Activity and the CLI, plus `docs/img/social.png`. `node scripts/readme-shots/run.mjs` records them from a seeded board; `node scripts/readme-shots.mjs encode` writes the GIF from the frames.

### Changed
- Activity, Stats, Agents, Roadmap, Product, Context, Settings, search, the orchestrator drawer, the lightbox and the view management panels load from separate scripts. The first script is 100,348 B (it was 256,327 B), the stylesheet is 56,453 B and all scripts together are 271,392 B. The page budgets are set to those sizes (the script budget was 260,800 B).
- When the gate passes it prints how many tests ran (`N tests ran, floor 1000`, `MIN_TESTS` overrides the floor).

### Fixed
- The context browser test waits for the Saving state instead of reading the footer once.
- Attachments: a Done card no longer shows the remove button on its files, the lightbox note sits right under the image instead of far below a small one, and a timeline row expands on a script-triggered click as well as a user click.

### Migration
- None for journals and boards: they load unchanged. The attachment fields `purpose`, `role`, `session`, `model` and `note` are additive.

## 0.12.1 - 2026-12-17

### Added
- Task card: the title leads, with the type, id and repeat cadence on one quiet line; Needs you, Blocked and Failed show one tinted panel holding the reason (two lines) and its action; cost shows only when above zero.
- Board cards: six slots (header, title, context, progress, attention, footer), a compact density in the Display menu, keyboard moves (arrows, Enter, `1` takes the recommended option), one-tap answers with an undo, an Add spec button on cards with no spec, and the Needs you column first.
- New modal: one form per kind (spec, task, bug, decision, epic, idea) filed in a domain that accepts it; a task cites its spec so it can start; Bug is its own kind.
- Product context: an empty Context shows "Generate from the repo" and a filled one shows a quiet "Update from the repo" notice when work has moved (`stale` on `GET /api/context`, no model call). `openboard context generate [--update]` files a read-only `context-scan` task; the planner records a draft with `board_context_draft`, you review each field and `context_save` writes only the accepted ones (`context draft`, `context save`, `context discard`). Agents can also suggest a change with `board_context_suggest`; you approve or dismiss it (`context approve`, `context dismiss`). `.board/context.yaml` records version, saved_by and saved_at.
- Standing rules: a Rules section on Context (OB1–OB9 plus `.board/rules.yaml`), `GET /api/rules`, `rule_change`, and `board_verify` reject can cite a rule that is shown as Sent back.
- Card drawer: acceptance gates (`gate` test or review, `check`), Frozen at claim, the stage journey, time per stage, sent-back rules and the question thread; a claimed task can no longer rewrite its acceptance list (`acceptance_frozen`).
- Top bar: Search, New, an agents pill (running, idle, paused, usage limit, failed) with a session popover, All agents and Pause all, and Settings with theme and density (`openboard-density`).
- Settings API: `GET /api/settings`, `PUT /api/settings` and `POST /api/settings/pause` read and save allow-listed keys of `.board/config.yaml` and role models, keeping comments and order, with a version check.
- Views and Done: the View menu shows an edited banner with Update and Reset and row actions (rename, move, default, copy link, delete with undo); the Done column summarizes the period (24 hours, 7 days, 30 days, all time) (`done` on `GET /api/board`, `base` and `renameFrom` on `save_view`).
- Roadmap: a stage bar and "N to go" per release and milestone, a release picker and Show released.
- Activity: one summary card and session rows with an outcome pill, a reason and an hourly chart with stubs for empty hours.
- Needs me lists rejected inbox files with Retry and Dismiss (`POST /api/inbox/rejected/:id/retry`, `DELETE /api/inbox/rejected/:id`).
- `openboard doctor` and `openboard up` warn when a stored provider credential is rejected or cannot be checked.
- `POST /api/action` takes `clickId` (a repeat returns the first answer) and `baseVersion` (a stale card returns 409 `card_changed`); card payloads carry `version`.
- Action buttons: one pressed, pending and done sequence on approve, send back, answer, accept, save, retry and bulk approve, shown in the same frame as the click, with an undo for dismiss, snooze and tag.
- Attachments (backend): a record carries files of any type, stored once by content in `.board/attachments/<sha256>.<ext>` (ignored by git; `openboard doctor --fix` adds the line and removes unreferenced blobs after 24 hours). Limits: 10 MiB per file, 10 files and 25 MiB per record, 1 GiB per store. `openboard attach <id> <path>...`, `detach`, `file --attach`, `openboard show` lists them; `PUT /api/attachment` and `GET /api/attachment/<sha256>` (images inline, everything else downloads); inbox actions `attach` and `detach`; `board_claim` and `board_get` list each attachment with its absolute path, and builder, reviewer and planner sessions can read that folder. Journal events `attachment_added` and `attachment_removed` are additive. The web UI for attachments comes next.
- `npm run lint` runs `scripts/check-size.mjs` (15 files per folder, 400 lines per source file, 600 per test file) against a shrinking allow-list.

### Changed
- The Needs you column is first, and one-tap board actions post the action instead of opening the card.
- The runner, the store and the live card and agent reads are split into `src/runner/`, `src/store/` and `src/observe/` with unchanged imports; the new context code lives in `src/context/`. Test globs are `test/**/*.test.ts`.
- The page script budget is 244.0 kB and the stylesheet budget 54.7 kB, raised by hand for the card, forms, context and action feedback; the size refactor brings them back down.

### Fixed
- `openboard stop` checks the command line before the working directory, so it no longer hangs on macOS.
- A single active hour no longer draws as a lone tall bar on Activity; the Agents idle list passes the axe list rule; Product > Context spacing; saving a context draft from the web no longer returns 400.
- Approving a card linked both ways with `related_to` to an approved card no longer fails with `duplicate_link`: the redundant back-link is dropped, and a refused inbox item names its card in the `openboard up` log (`rejected K-3: duplicate_link`).
- The test glob in `package.json` and `scripts/gate.sh` is quoted, so the gate runs the whole suite again (it had run only the files in test subfolders since the context draft); the gate also fails when fewer than 1000 tests ran (`MIN_TESTS` overrides). The plan, build and verify skills are regenerated for attachments.
- Slow test machines: CLI inbox drains and browser checks wait for slow starts.

### Migration
- None for journals: old journals and `context.yaml` files load unchanged; the new events, fields and `stale` are additive; no new event types are required.
- To get `context-scan` on an existing board run `openboard domain install engineering --force`.
- Known: generating or saving a context with a real model, approving a context suggestion in the UI and the frozen-acceptance display were checked in tests and on a model-less dogboard, not in a live model run.

## 0.12.0 - 2026-12-16

### Added
- Two surfaces: Product (Signals, Decisions, Context) and Board (Board, Roadmap), with routes `#/product/signals`, `#/product/decisions`, `#/product/context`, `#/board`, `#/board/roadmap`, `#/needs`, `#/stats`, `#/activity` and `#/agents`, and keys `g h`, `g p`, `g b`, `g n`, `g s`, `g a`. Home's Today and Activity cards open Stats and Activity, which show "‹ Home".
- Board tab across every installed domain: `GET /api/board` returns derived stages (Draft, Ready, Running, Review, Needs you, Done for the last 7 days), off-screen failed and cancelled counts and scope counts. One row of 280 px columns that never wraps, 52 px empty columns, cards with a type icon, plain step names, one state, the reason (blocked, guard, lease expired) and time in stage; search and All, Features, Bugs, Ops are kept in the address.
- Board filters: Epic (with descendants, or "No epic"), Agent, Type and Blocked menus, removable chips with Clear all and "n of m cards", and a Filters sheet on phones; `GET /api/board` takes `epic`, `agent`, `type` and `blocked`.
- Saved views: a View menu on Board and Roadmap applies "All work" or a saved view, saves the current query for everyone on the board (`.board/views.yaml`, `save_view` and `delete_view`) or only this browser, and deletes views. `GET /api/views`. Read-only links can apply views but not save or delete them.
- Product Signals: ideas, feedback and risks with New, In progress, Shipped and Closed tabs (status follows the records that cite the signal), list and detail, J/K, Enter opens the drawer, C files a draft spec (or an epic) linked to the signal, D declines with a reason. Product Decisions with All, Needs you, Decided and Superseded filters. `GET /api/signals` and `GET /api/product/decisions`.
- Relations: any record can be linked to any other with typed relations (parent and child, blocks and blocked-by, relates, duplicates). `openboard link`, `unlink`, `tree`, `file --parent`, `list --parent` and `list --blocked`; `link` and `unlink` on the inbox and `POST /api/action`; `board_link` takes `relation` and `replace`. Records show parent, ancestors, children and a rolled-up progress and cost; cards show parent, child count and progress. A `part_of` cycle, a second parent and a `depends_on` along the hierarchy are refused, and `openboard doctor` warns on old journals that have them.
- Task types: engineering workflows `chore`, `bug-fix` and `spike` that need no approved spec, with `coding-task` labelled Feature. `openboard file --workflow`, optional workflow `label`, `summary` and `template`, and `workflow` on cards and in `POST /api/action`. Install them on an existing board with `openboard domain install engineering --force`.
- Repeat cards: an owner marks a record ongoing with `repeat` (`every`, `until`, `max_runs`, `run_workflow`, a period budget, pause). The sweep files one child task when it is due and none is open. `openboard repeat pause|resume|run|set` and `openboard file --every|--until|--max-runs|--budget|--run-workflow`. A series is never claimable and is left out of board columns.
- Board format guard: a `board_format` journal event newer than this OpenBoard makes every write refuse with `board_format_newer` (CLI, inbox, runner, tools and `POST /api/action`); reads keep working, `openboard doctor` and `openboard status` report it and `openboard up` does not start the runner.

### Changed
- The top bar is Home, Product, Board, Needs me, New, runner status, Agents, theme and search; the domain selector and the Activity and Stats buttons are gone. Below 480 px a bottom bar (Home, Product, Board, Needs me, More) replaces the links.
- The no-spec warning fires only when the pinned flow's first step needs approved spec rows.
- Filing a kind whose workflow is not installed names the domain to install (`openboard domain install <name>`).
- The page script budget is 186 kB and the stylesheet budget 44 kB, raised by hand for the new screens.

### Fixed
- `openboard <command> --help` and `-h` print that command's usage.
- The Home Today sessions value stays on one line.
- A deep link that names a path and then a token (`#/product/context&t=…`) opens that path.
- The context browser test waits for the loaded screen.

### Migration
- None for journals: old journals replay unchanged (records with several parents or a cycle are named by `openboard doctor`, and a record without `repeat` is unchanged); this release does not write `board_format`; stages are derived; the new GETs, actions and `.board/views.yaml` are additive. Old `#domain=…&dscreen=…` and `#screen=…` links open the matching surface; links to other domain screens open `#/board`.
- Known: a signal filed from the Product screen needs the Product or Projects domain installed for its kind; the phone Filters sheet has one Apply per section.

## 0.11.2 - 2026-12-16

### Changed
- Orchestrator drawer: the composer is one row (field, then Send) with a left-aligned hint, and proposal cards put the state and the target on the header with expiry, Reject and Confirm on one row. A proposal with no domain or kind shows `Board · <Action> <id>`, chat bubbles keep line breaks, and the conversation log is keyboard-focusable.
- A finished setup checklist keeps its "Set up this board" header, "5 of 5" and progress bar; Context labels, counters, callout and note rows match the design; search below 480 px is a full-screen sheet with a Search header and a Close button.
- Large counts (tokens, calls and similar) show at most 3 significant digits with a k, M, B or T suffix, with the exact value on hover in the web UI and in human-readable CLI output. `--json` and stored numbers are unchanged. The page script budget is 161 kB.
- The domain menu and the phone More menu no longer list the home domain, and a link that names a missing or invalid domain or screen opens the first real domain instead of Home. Home stays one click away on the logo.

### Fixed
- Stats shows a token and spend total as soon as one session reports usage (with a "partial" note), counts every kind of card that reaches done, and attributes per-card cost to the card a session advanced. The unused server-rendered stats page was removed.

### Migration
- None. Bookmarks that omitted a screen and expected General Home now open the first real domain.

## 0.11.1 - 2026-12-15

### Fixed
- The current screen no longer jumps to Home. A `#card=` or `#record=` link opens the drawer on the screen you are on, and a refresh, reconnect or restart keeps that screen. Open spec in the drawer no longer rewrites the page address, and the Board is no longer replaced by an empty card placeholder while a card is open.

### Migration
- None.

## 0.11.0 - 2026-12-15

### Added
- Context screen in the General domain: pitch, stage, current focus and agent guidance with character counters, agent notes with a delete confirmation, and empty, saving, over-limit, 5 of 5 notes and read-only states. Owner actions `context_save` and `note_delete` on `POST /api/action` (write mode only); agents still cannot edit context or delete notes. `GET /api/context` also returns `updatedAt`.
- Orchestrator drawer: "Ask the orchestrator… ⌘J" on Home, and ⌘J (Ctrl+J) from any screen opens a 480 px right drawer (full screen on phones) with suggestions before the first message, proposal cards that state each step and count down to expiry, Confirm and Reject, the six-proposal notice and an offline retry that keeps the typed text.
- `proposal_reject` on `POST /api/action` marks a pending proposal `Rejected` without writing the board.
- First-run checklist on Home: five self-detecting steps with copyable commands (`openboard domain install engineering`, `openboard up`) or links (Open Context, New spec), a progress bar, an "All set" callout and Dismiss.
- Keyboard shortcuts sheet on `?` (fine pointers only) and j/k focus with Enter and Esc on Board, Tasks, Specs, Reviews, Activity and Needs me, with a one-time hint.
- Search shows agent notes and handoffs ("Events and handoffs"), with group tabs, group headers and highlighted matches.

### Changed
- Search is a styled 600 px dialog (full screen below 480 px); Tab and Shift+Tab cycle the visible result groups; Esc clears the query, then closes.
- `GET /api/chat` can report `Rejected` and an `appliedId`; `GET /api/cards/:id/events` includes `outcome` on a runner stop.
- The page script budget is 160 kB (0.10.0: 140 kB) for the five new screens.

### Fixed
- A normal session stop no longer shows as "failed" in the card drawer timeline.
- The search results list has an accessible name (axe).

### Migration
- None. Existing `.board/context.yaml`, notes and chat history load unchanged. Confirm still uses `POST /api/action` with the proposal action, fields, `proposalId` and `via: "web"`.

### Known limitations
- The orchestrator has no Stop control (there is no stop API) and a direct request is not applied without a proposal.
- No Comment action.

## 0.10.0 - 2026-12-15

### Added
- `board_verify` takes optional `criteria` (`{id, state}` with `pass`, `fail` or `na`) and stores each state on the matching acceptance item, so a reviewed card shows "n of m met".
- Standing product context in `.board/context.yaml` (`pitch` ≤ 150, `stage` Idea | MVP | Live | Maintenance, `focus` ≤ 140, `guidance` ≤ 4000) and up to 5 agent notes in `.board/notes/<id>.md`, added with the `board_note` tool (agent roles only). The runner's first prompt and a new primary session include them as data. `GET /api/context` returns them, `openboard doctor` warns on an invalid file and `board_status` shows the stage and focus.
- First-run setup detection with five steps (domain, focus, opencode, spec, runner): `GET /api/setup`, the owner inbox action `setup_dismiss` (stored in `.board/state/setup.json`) and a `Setup: N of 5 done (next: …)` line in `openboard status` until done or dismissed.
- `GET /api/chat` includes up to three `suggestions` from board health and Next up while the conversation is empty.
- `POST /api/action` accepts `cancel` from the owner (note required, applied directly without a proposal), alongside approve, reject and requeue.
- Timeline child rows show a 14 px icon by kind and a time (`+0:41` from the group start, or the clock time). Long labels truncate on one line with the full text in the title.

### Changed
- An `accept` verdict with a `fail` criterion is refused; use `reject`.
- Confirming a proposal after its 24 h expiry returns `expired`, and the chat payload reports it as `expired`. The primary agent can store at most six proposals between owner messages; each proposal names one card.
- Offset times no longer pad the minutes (`+0:41`, not `+00:41`).

### Fixed
- `openboard status` lists a recent error only when it is newer than the board server start and that role's last successful session, so old quota errors no longer show after a restart.
- Copying a built `dist` tree ignores `.stage-*` directories, which removes a race in the install archive step.
- `scripts/release.sh` runs its smoke in its own temporary git project, so it passes from a linked worktree.

### Migration
- No journal or config migration. Boards without `.board/context.yaml` behave as before.
- Clients that matched an expired proposal as `Stale` or `stale_proposal` should use state `expired` and error `expired`.

### Known limitations
- No web UI yet for search, product context, keyboard shortcuts, the orchestrator chat or the setup checklist; the engine and APIs ship first.
- A direct owner request in chat is not applied automatically; the orchestrator still proposes every change.

## 0.9.3 - 2026-12-15

### Changed
- Card drawer, checked against the design on a live board: footer actions use short labels in one row (Approve, Reject, Send back) with a labeled Copy CLI; each state callout has a leading icon and a tinted border; the Blocked callout starts with a capital and its unblock action is a real button; the Done callout has a title ("Merged into <base>" or "Done").
- Acceptance shows "n of m met" on the section label, and only when at least one item was measured.
- Timeline: the filing line ("Filed by You (cli)") and guard groups come from the journal; commands without text read "Ran a command" and glob reads "Searched files".
- Usage files are a quiet disclosure instead of a grey button.

### Migration
- No journal or config migration.

### Known limitations
- Acceptance items are not marked met by the reviewer yet, so a Done card usually shows its criteria without a count.
- No Comment control in the drawer (OpenBoard has no comment action). Not verified on a real phone or with a screen reader.

## 0.9.2 - 2026-12-15

### Added
- A redesigned card drawer, the same from every screen (Board, Tasks, Specs, Reviews, Home, Needs me, Agents, Activity, search and `#card=ID`; `#record=` still works). It is a 480 px right drawer, or a full-screen sheet below 480 px, with a fixed header (ID, kind and domain, title, state badge with "Step n of 4", a five-label stepper, who holds the card and how long it has been in this state) and a fixed footer with the actions allowed for the state plus Copy CLI.
- A state callout comes first: Blocked with its reason in plain words and its next step, Running with the step and the lease time left, Needs review ("Your approval is needed" with the reviewer verdict and what Approve does), Done.
- Sections appear only when there is data: Summary, Acceptance (n of m met), Linked (relation, ID, title, state; never the card itself), Usage and a Timeline grouped per session or guard check, newest first, with one chevron per group, plain labels and "Show older" beyond 20 groups. Missing values are never printed ("n/a", "0 files").
- Loading, error (with Retry) and "no longer exists" states in the drawer.

### Changed
- A role paused on a provider quota is named in Board health ("Paused on quota: reviewer (openai).") and Today and Activity read "Reviewer paused: openai quota" with no raw provider text; the provider item in Needs me shows its guidance once.
- The numbered History list, the double caret and the stuck focus ring are gone; the old drawer markup is removed.

### Migration
- No journal or config migration.

### Known limitations
- The drawer has no Comment button: OpenBoard has no comment action yet. The unblock action in a Blocked callout is the plain next step; the server does not send a structured unblock action.
- Not verified on a real phone or with a screen reader; checked in headless Chrome at 1280 and 390 px, both themes, with axe.

## 0.9.1 - 2026-12-15

### Added
- `openboard doctor` warns under "node on PATH" when `env node --version` cannot run the `bin/openboard` shim, and when node comes from nvm, fnm, volta or asdf (programs started without your shell profile will not find it), with the fix. `install.sh` prints the same note after a successful install. The exit code is unchanged.
- Plain sentences for runner and board events on Agents (Runner events), Home (Today) and Activity, in place of `runner_tool`, `claim_none` and similar names. Identical consecutive rows fold into one with a count, and Today hides tool-call rows.

### Changed
- Opening a card from the Board, Tasks, Specs, Reviews, Home or Agents shows the same styled card drawer as Needs me and search (the unstyled stub drawer is gone); the Activity detail drawer shares its header and body. Close is an icon button, drawer durations read "13 h" instead of "811m 48s", meta that is missing is hidden, History keeps one caret and no stuck focus ring, and waiting reasons no longer show raw names such as `max_concurrent` on cards.
- A provider quota or rate-limit stop is a pause, not a failure. It no longer counts in Board health Failures, the Today strip or Agents "Failed today", and its provider text stays out of those tiles. A role paused on quota reads "Paused: <provider> quota reached. Wait until <time>, or switch the <role>'s model." on Agents and in `GET /api/agents` (reason `quota_paused`), warns on the Blocked check, and sets the status pill to "Paused · <provider> quota" when nothing runs.
- On the Board, a card blocked by a claim guard shows the Blocked pill and its reason, like Home and Needs me.
- With only `openboard web` running, the status pill says "No board server" and the banner explains that actions queue in `.board/inbox` and apply when you run `openboard up`, instead of "Journal stopped".

### Fixed
- Below 480 px the status pill keeps a short readable label next to its dot, at the same 40 px height as at wider widths.

### Migration
- No journal or config migration. Journal event names, `openboard tail` text and `openboard stats` failure kinds are unchanged.

### Known limitations
- Not verified on a real phone or with a screen reader; layouts were checked in headless Chrome at 1280, 820 and 390 px with axe.

## 0.9.0 - 2026-12-15

### Added
- A rebuilt web app at `/` (Preact, signals, Lucide icons and CSS custom properties): one top bar with no left rail, the right-hand icons New, status, Activity, Stats, Agents, theme and search, and a bottom bar only below 480 px. Screens: Home, Needs me, Board, Tasks, Specs, Reviews, Activity, Stats and Agents, plus card and decision drawers, the composer and grouped search, in light and dark at phone, tablet and desktop widths.
- Home: Today strip, Running now, Needs you, Next up in the runner's claim order, Board health, the latest handoff (marked New until opened, remembered per browser) and a short timeline.
- Agents: running, waiting, failed-today and runner counts; one card per active agent with model, provider, elapsed time, lease left, the engine's one-sentence why and the last 4 events; idle roles with their why; runner events. Updates arrive from the live stream without polling.
- States: empty, loading (after 300 ms), view error with Retry, offline, server restarted, expired link, usage stop with Resume, rejected, queued and stalled. Reduced motion turns transitions off.
- `GET /api/agents` rows include `why`, `recentEvents`, `stepLimit`, `lastToolAt` and `lastToolAgeSeconds`. Card events use `{seq, t, kind, verb}` with optional `target`, `durationMs`, `ok`, `reason`, `role` and `session`, and are pushed on `/api/stream` as `event`.
- Waiting reasons `merge_wait`, `step_limit`, `provider_failing` (with the provider status code) and `lease_expired`.
- Session handoff on `board_submit`, `board_hold` and session finish (at most 4,000 characters). The last three are kept per card and the next claim returns the latest with its date.
- Structured work log: `board_log_decision`, `board_block` and `board_unblock`; `board_submit` accepts `files_changed`. Open blocks appear in Needs me as Blocked and on the record.
- Board health (Blocked, Stalled, Failures, Release pace) with a worst-first tag, on `GET /api/health`, the home overview and the read-only tool `board_health`.
- Next up: up to 5 ready cards in the runner's real claim order, on `GET /api/next`, the home overview and the read-only tool `board_next`. The runner and next-up share one function, and reading next-up never writes the journal.
- Activity view page: `range` (24h, 7d, 30d), `filter` (all, you, agents, problems), `q` and `cursor`, with a summary, problems and folded rows.
- Web shots of every main screen at 1280, 820 and 390 in dark and light, and an axe-core run that fails on serious or critical violations.
- Filing a task with no cites warns at file time (CLI, web composer toast and tool) that the builder won't start it until it cites an approved spec or is filed as a spec.

### Changed
- `/next` redirects to `/` for one release. The previous web page and its renderer are removed.
- `GET /api/cards/:id/events` returns `next` when a forward page is cut short.
- `GET /api/activity` returns the activity page when `range`, `filter`, `q` or `cursor` is set; without them it returns `{lines, text}` as before.

### Fixed
- An isolated builder session is created in its worktree and can read, search, edit and run commands there; edits stay in the worktree.
- Usage warnings and `usage.stop` sum the known token counts and costs when some sessions report none, and status shows the total as partial. Before, the stop stayed silently off when the day total was n/a. A day with no known usage at all stays `n/a` and does not trip.
- Decision files render each acceptance item's state; after approval or done an item with no state is checked (`[x]`) instead of left open.
- `openboard file` and the tail keep the full card title instead of cutting it at 60 characters.
- The status pill keeps one height at every width.
- A queued card that a claim guard blocks is shown as can't-start work with its next step (for example "T-3 can't start: needs an approved spec (cite S-n, or file it as a spec)") in `openboard status`, `openboard show`, the views, `GET /api/agents` `why` (reason `guard_blocked`), Needs me, Home and Board health, instead of "no eligible records".

### Migration
- Open `/` with the same `#t=` link; bookmarks to `/next` still land on `/`.
- Clients that read `ts`, `action`, `tool` or `ms` on card events should read `t`, `verb` and `durationMs`.
- A board that stayed under `usage.stop` because one session lacked token counts can now stop on the known sum.
- Old journals and configs load unchanged. No new config key.

### Known limitations
- Not verified on a real phone or with a screen reader; layouts were checked in headless Chrome at 1280, 820 and 390 px with axe.

## 0.8.8 - 2026-12-15

### Added

- A filed decision gets a domain tag: the domain that defines the filing role, or the owner's `--domain` or screen domain when one is given. Decisions filed earlier stay untagged. `openboard list --tag <t>` filters on a tag. Decision views include `tags` and `domainTag`.
- An approved or done decision is written to `decisions/<ID>-<slug>.md`. The slug is taken from the title on the first write. `decisions.commit` defaults to true and commits only that file when the project is its own git work tree and no merge or rebase is in progress. `false` writes the file without committing. A failure is journaled as `decision_file_failed` and does not undo the approval.
- Optional `usage.stop` (`tokens`, `cost`) in `.board/config.yaml`, off by default. When today's captured usage reaches a threshold, the runner starts no new sessions and journals `runner_usage_stopped` once per crossing. Sessions already running finish. Unknown usage stays `n/a` and does not trip or clear the stop. `openboard runner resume usage` (and `board_runner_resume` with role `usage`) journals `runner_usage_resumed` and allows new sessions until the next crossing. Raising or removing the threshold clears the stop. `openboard status` and the needs view expose `{ stopped, key, limit, used, since }` plus `n/a` keys.
- `GET /api/agents` lists one row per configured role: `idle`, `running`, `stopped` or `disabled`, with the live card, session, lease, model and provider when those are known, and the reason when it is not running. `GET /api/cards/:id/events` pages that card's status changes, runner start and stop reasons, and tool calls (`?after`, `limit` default 100, max 500) and omits assistant and tool text. The record view includes the same events (last 100). Queued, held and needs-you cards include `waitingReason`. A failed session, rejection, requeue, check failure or `lease_expired` adds `failure` on the record and on list rows.
- The gate runs `scripts/prerelease-check.sh`. In a temporary copy it renames `## Unreleased` to the next patch heading dated today, bumps `package.json`, and runs the tests that read the changelog or the package version. A failure names those files. The check is skipped when there is no Unreleased section.

### Fixed

- Reloading the plugin in the same process stops that instance's runner sessions with `runner_stopped` reason `plugin_reloaded` (outcome neutral). A stop because another process took the journal stays `demoted`.
- `openboard doctor` and the `openboard up` start lines warn when `.opencode/plugins/board.ts` loads `src/plugin.ts` and an executor has no `isolation: worktree`: edits to `src/` reload the plugin and end the builder's session.
- `openboard doctor` and the config warnings name a role field set only in `.board/domains/<domain>.yaml` (for example `isolation`) that is ignored because `.board/config.yaml` defines the same role.
- `openboard list` and `openboard show` treat a lease whose `expiresAt` is at or before now as expired, including before the writer records it. The phase is `lease expired <time>` instead of a live lease.
- The activity stream test keeps reading the server-sent events until the `npm test` activity line arrives.

### Migration

- No journal migration. Older events and configs stay valid. Existing decisions stay valid without a domain tag. Add `decisions.commit: false` to keep writing decision files without a git commit. `usage.stop` is optional. `plugin_reloaded` is only written for new stops.

## 0.8.7 - 2026-12-14

### Fixed

- `openboard up` installs its SIGTERM and SIGINT handlers before it prints the web address, so a stop at that moment shuts down cleanly and exits 0.
- A runner session stops while it still holds a card's lease, when that lease runs out or the card is cancelled or requeued. The journal records `runner_stopped` with reason `lease_expired`, and the slot can be claimed again.
- The build and verify skills tell the agent to run every command in the foreground, never to start the check in the background, and to run the focused tests that cover the diff when the full check cannot finish inside the lease.
- The status slot is always one icon-sized pill, so Needs me stays put when inbox items are rejected or the plugin drifts. Its menu lists the connection, each rejected reason, and drift.
- The project name is hidden at 820 px and below. The full name stays on the element's title and aria-label.
- The rejected inbox notice keeps the Copy icon and its label on one row. The command text wraps.

### Migration

- No journal migration.

## 0.8.6 - 2026-12-14

### Added

- `openboard up` prints one line at start, and `openboard doctor` warns, when `.opencode/plugins/board.ts` re-exports this checkout's `src/plugin.ts` instead of the installed plugin.
- `npm run sync:skills` copies `templates/domains/engineering/skills` over `.opencode/skills`.

### Changed

- Home and board lists show compact record rows. Needs me cards have one Details disclosure and ask for a note when you choose Reject or Requeue. Record drawers show structured sections, evidence and collapsed History in one scroll.
- Record fields can include a goal, an acceptance list, scope and risks. Needs reasons can include typed blockers. Existing text bodies, string acceptance and string blockers still load. No journal migration is required.
- Needs me has a fixed top-bar button with a global count that excludes queued actions. The domain switcher shows its counts inside the menu.
- + New presets the composer from the open record, kind filter or domain manifest. The composer can file a child with a `part_of` link and remembers the last kind for global screens.
- Existing domain manifests work without the optional `new` and `default_new` fields. Run `openboard domain install <name> --force` to refresh an unmodified bundled manifest. Existing records require no migration.
- The top bar right-hand group starts with New, followed by Needs me, the status pill, and the Activity, Stats and Agents icons.

### Fixed
- Closing the plugin stops its runner and journals `runner_stopped`.
- A lock is not live when that pid is gone or belongs to a different process. A start time that is missing, unparseable, or not the same instant is a different process. `unknown` matches only `unknown`.
- Runner starts stay within `max_concurrent` and `max_per_role` when several wake-ups race and when the same process journals `server_started` again.
- A lease is released as `server_restart` only when that writer is dead or its start time belongs to a different process.
- A session that does not hold a lease cannot file children of that leased record.
- `openboard cancel` without `--note` prints an example command.
- A runner session claims only records whose kind matches `runner.triggers`.
- `openboard status` says a role is not triggered when no trigger matches its records, even if every session slot is full.
- Records can include a goal, an acceptance list, scope, risks and structured evidence. Verification records the verdict and optional minor count. Typed blockers carry the request time, and record views show attributed runner usage. Migration requires no journal changes. Existing records stay valid, and string acceptance and string blockers are still accepted.

### Migration

- No journal migration. Existing records stay valid, and string acceptance and string blockers are still accepted.
- Run openboard domain install <name> --force to pick up the new optional manifest fields in an unmodified bundled domain.
- Run npm run sync:skills in a checkout that edits the engineering skills.

## 0.8.5 - 2026-12-14

### Fixed

- An isolated builder can read, grep and glob inside its own card worktree. Other external directories stay denied.
- With the sandbox on, `read`, `grep` and `glob` may read a saved opencode shell output (`shell/<id>/*.out` under the data directory). `auth.json`, other paths in that directory, and a symlink that leaves `shell/` stay refused.
- Needs me free-text cards keep the lead, a disclosure only when it adds text, the note and the actions within the 12px spacing step. A closed Show more or Full summary is the meta line, not a 44px control.
- From 480 px up, Home and Needs me stay in the top bar. Only later domain tabs move into More, and More hides when it is empty.
- At 390 px and narrower, the project name keeps at least ten characters before the ellipsis, with the full name on the element. The domain label and gaps shrink first.
- Activity row summaries clamp to two lines instead of cutting a word. The full text stays in the row and in the opened steps.
- Activity day headings stay below the sticky header when the filter bar changes its height.
- Opening the legacy Agents URL shows the drawer over Home.

### Changed

- The local gate requires Chrome for browser tests unless `GATE_ALLOW_NO_CHROME=1` is set.
- Plan, build, verify and draft skills require structured needs when a record waits for the owner, with one complete call example. The tool schema says needs is required at an owner gate.
- The top bar New button is the first control in the right-hand group, before the status pill and the Activity, Stats and Agents icons.
- A card worktree symlinks a git-ignored, untracked project `node_modules`. An existing worktree `node_modules` path is left as it is.

## 0.8.4 - 2026-12-14

### Breaking

- The agent shell environment is now stripped to an allowlist by default (`sandbox.env_allow`). Variables such as tokens or API keys that builders relied on must be added to `sandbox.env_allow`.

### Added

- `sandbox.network` (`allow` or `deny`) and `sandbox.env_allow`. `deny` drops the network, including loopback. `openboard doctor` says `network denied` on the sandbox line when that holds, and that same line fails when the deny cannot be applied. `env_allow` is an ok `sandbox env allowlist` line, or a warning when the list contains `*`.
- `general` is always installed. `openboard init` installs it, `openboard domain list` shows it as `always`, `openboard domain remove general` is refused, `openboard doctor` reports it missing, and `openboard doctor --fix` or `openboard up` installs it when an existing board does not have it.

### Fixed

- Read confinement resolves a directory through symlinks before listing it, so a symlinked temp or project path is the same path as its real path.
- Test fixtures clean up fake opencode processes and HTTP sockets. SSE and config watcher tests wait for the expected updates.

### Changed

- Home leads with a Today strip of four cells (sessions with a full-width bar, done, failed, and spend as tokens and cost). The strip links to Stats. On a narrow screen it is two columns and sessions span both.
- Home Working now is one card: a running line with the record chip, roles blocked for the same reason on one row that opens Needs me, and idle roles behind one collapsed line. Per-role idle lines are gone.
- A Home Needs you row is the record chip, the title, the age, and a two-line summary. It has no buttons. Choosing the row opens the record.
- Approval requests and held cards can include a structured reason with blockers and recommended choices. Needs me groups cards with the same cause and confirms which cards the choice applies to. The CLI shows the reason and accepts `openboard choose`.
- The web top bar keeps the logo, domain switcher, domain tabs, Home and Needs me on the left. Activity, Stats and Agents are icon buttons on the right, beside New and the live status. Below 480 px those three icons move to a bottom bar. There is no left rail. Light and dark themes use the same type and spacing scales.
- The logo and an empty URL fragment open General Home when installed. Empty More menus are hidden and single overflow items appear directly.
- Status panels stay open during refreshes. The rejected list shows each ID and reason, with Requeue available for records on writable boards.
- Activity shows one row per card run: a status icon, the card, the title, the outcome and the time, with the summary on the next line. Open a row for the steps, with the clock time, role, model, tokens, duration and the local and UTC time. Runner events fold into one line. One field filters by a role, a card or problems.
- The Stats screen shows a 7 d or 30 d range, four headlines (cards done, median cycle, tokens, spend), throughput, where the time goes, usage by model, and an occupancy strip. With fewer than three finished cards it shows the headlines and `Not enough data for charts yet.` `openboard stats` text is unchanged. `--json` includes `chart`.
- Agent shells keep only an allowlist of environment variables. `OPENCODE` and `OPENCODE_*` are still removed, including when `sandbox.env_allow` is `*`.

## 0.8.3 - 2026-12-14

### Added

- `openboard cancel <id> --note "…"` cancels a record that is not done, including a held or leased one, and the runner will not claim it. A done record stays done.
- `board_claim` and `board_get` show `evidence_check`, the configured check and exit code 0 the leased step needs, when the step requires `tests_pass` and the role has a check. The plan and build skills tell the worker to quote it.
- Filing a task or spec row refuses an acceptance that names a different evidence check than the role's configured one (`check_mismatch`).
- `openboard doctor` lists a full domain that is available but not installed, and a domain installed on a running board is journaled: the "config reloaded" line names it and a `domains` line lists the installed ones, without a restart.
- Installing a domain reports a shared file that is identical as unchanged instead of a conflict. The README and `--help` explain domain installation and safe reruns.

### Fixed

- Approve and reject notes accept 2000 characters. A longer note is `too_large` and the message names that limit.
- `openboard status` and the up waiting line show a full session slot when a role's retry time has already passed, instead of the old failure.
- A session that ends at once with no steps and no claim names the card, the agent, the model, and the prompt error when opencode returned one.
- A card worktree copies `.opencode/agents/*.md` from the main checkout, so an uncommitted agent edit is what the session runs.
- Home Today does not count a model attempt that was followed by a successful fallback start. A fallback list that ends exhausted still counts as failed.
- `openboard status` prints `Recent errors (provider text is data):` only when a row follows. A failure recovered by the next model is left out.
- The Stats occupancy line says `1 session` for one session and `N sessions` otherwise, on the Stats screen and in `openboard stats`.
- The terminal tail orders a batch of events by time and prints one outcome per session.
- The web Stats role line ends with `failures none` when a role has no failures, like the CLI.
- With the sandbox on, `read`, `grep` and `glob` refuse a path outside the project, a symlink found while searching included. `openboard doctor` reports that scope.

## 0.8.2 - 2026-12-14

### Added

- The runner can try an ordered fallback list of models from other providers after provider failures. Roles can override the list, verification keeps its family independence, and switches appear in the terminal and Activity.
- `openboard doctor` prints one `guidance` line per provider a configured role uses: whether the credential is present, the last provider failure in the journal (kind, local time, roles), and one next step. The same line is the summary on Home and Needs you when that provider has paused a role. An auth failure says `run openboard login <provider>`. A rate limit or quota failure says `wait until <reset local time> or switch the role's model`, or `wait and retry` when the error has no reset time. A missing model says `pick a model opencode lists for <provider>`.

## 0.8.1 - 2026-12-14

### Added

- Optional `usage.warn` (`tokens`, `cost`) in `.board/config.yaml`, off by default: when today's usage crosses it, `openboard status`, Home's Needs you list and `openboard up` say so once. Work never stops.
- `openboard stats` totals token use and cost by role, model and provider. The Stats screen shows the same table. A session with no reported usage is `n/a (not reported)`, not zero. `runner_stopped` records the session model as `provider/model` when it is known.

### Fixed

- Each session records the model it ran on, also when opencode does not report one, so usage by model and by provider is filled in.
- `openboard stats` text and the Stats usage table print cost as dollars with two decimals (`$0.14`, or `<$0.01` when a non-zero cost is under one cent). `--json` keeps the raw number.
- A session line says `1 step` for one step and `N steps` otherwise, in the terminal, the Activity feed and the session drawer header.
- The Stats screen and `openboard stats` text show the window in local time with the zone (`since 2026-12-07 07:14 CET (06:14 UTC)`). `--json` keeps ISO timestamps.
- On macOS, `openboard status` shows the writer start in local time with the zone (`started 01:09 CET (00:09 UTC)`), read from `ps` in the machine zone.
- `openboard up` prints the same short local `HH:MM:SS` when stdout is not a terminal. `tail --json` and the observability NDJSON copy keep ISO timestamps.
- While nothing is running, `openboard up` prints a status line only when its text changes. A running line still prints each minute.
- Token totals use one form: `725`, `12.3k`, `725k`, `1.3M`, in the terminal, the activity feed, the session drawer and the Home Today strip.
- `openboard approve` prints the full summary, omits an empty evidence line, and without a terminal refuses before the card with `Run: openboard approve <id> --yes`.
- Activity labels submissions with their summaries and reserves “sent back” for rejections.
- Activity claim rows show the record and role once, alongside the claimed step.
- Session drawer tool times use the browser’s local timezone.
- Activity tool targets abbreviate 40-character Git object IDs to seven characters and continue to redact credentials.
- Open sessions are marked interrupted when `openboard up` stops its server or starts a replacement. Activity and Home Working now show the interruption.
- The web screenshot fixture installs the Projects domain so it can file a release.

## 0.8.0 - 2026-12-14

### Added

- Activity is one log: journal events and session lines share a clock, a role and a sentence. Finished and failed sessions are a single line that opens the session drawer. Problems includes failures, idle stops, step-limit stops and runner refusals, with the cause and the next command. The Failures screen is gone from the web navigation; `#screen=failures` and its key open Activity with Problems selected. The session drawer reuses the record drawer. When opencode is reachable, the read-only `session` RPC returns that session's tool parts (text parts only when `observability.show` contains `text`), at most 200 parts and 2 KB each. Otherwise the drawer reads the activity file and shows `opencode session export <id>`. Home Working now rows open the same drawer.
- The web Home page shows a Working now panel (one row per running session, or each role's waiting reason) and a Today strip (sessions, cards done, failures, tokens). The agents drawer lists running roles first, with that role's sessions today. `GET /api/activity` and an `activity` event on `/api/stream` follow `.board/state/activity/`. Assistant text is included only when `observability.show` contains `text`.
- `openboard up` and `openboard tail` share one live stream: session, tool, flow and status lines at `quiet`, `normal` or `verbose`. Optional `.board/config.yaml` `observability` sets the level, the groups (add `text` to record and show model text), activity retention and an NDJSON copy of the lines. `tail` adds `--role`, `--card`, `--session` and `--json`.

### Changed

- `npm run typecheck` checks the TypeScript in `src/`.
- Tool targets in the activity log are stored relative to the project or the card worktree. Paths outside stay absolute. A shell command keeps its text, with a leading project or worktree root shortened the same way, and the 80-character cut still applies after that.

### Fixed

- `openboard init` in a linked git worktree stops and writes nothing, in that worktree or in the main checkout. `domain install`, `remove` and `upgrade` do the same from a linked worktree. Run them in the main checkout or in a separate clone.
- `openboard domain install <name> --force` replaces a file that is already there but that OpenBoard did not install. Without `--force` that file stays, and the reason tells you to use `--force`.

## 0.7.4 - 2026-12-14

### Added

- Several roles paused for the same provider login are one line in status, tail, the web Needs you and activity views, and the session title. Each role line in status still names that role.
- A login done outside OpenBoard resumes those roles on the next sweep when the stored credentials change. `openboard up` and `openboard doctor` warn once when a configured provider has no stored credential.
- Runner sessions append a local activity log at `.board/state/activity/` (start, claim, tool, optional assistant text, and stop). The writer prunes day files older than 14 days. Stop lines and `runner_stopped` diagnostics include model, token counts and cost when the session info has them.



### Fixed

- `openboard status` shows when the writer started in local time with the zone, and UTC when that differs (`started 01:09 CET (00:09 UTC)`).
- One save of an agent file logs `agent files changed` once.
- When an agent `model:` line changes, `openboard up` runs `opencode reload` and logs `reloaded opencode: <role> model changed`. If reload fails, or opencode is not available, the log tells you to run `opencode reload` or restart `openboard up`.
- `openboard up` refuses to start when an opencode process it did not start holds the journal. The message names the pid and command. `openboard stop --force` stops it, or `opencode service stop` when that command is in `opencode --help`. `openboard doctor` names the same holder.
- `openboard status` no longer prints `claimMs` on a role line. The number stays on `board_status`, the agents view, and `runner_stopped`.
- The engineering planner files one spec for what was asked. Tests stay in that spec. A second spec, or a spec attached as a child, is refused. `planner.split_tasks` still files tasks.

## 0.7.3 - 2026-12-14

### Added

- `openboard doctor` audits git: it names a shared `.board` or `.opencode` path that a `.gitignore` rule hides and a local path that git tracks.
- `max_children` per role caps the linked records one call may create (strategist 0, others 10 by default), and the product domain has its own `draft` skill, so one brief gives one record.
- `openboard backup <dir>` copies the verified journal to a directory.
- `journal: { commit: true }` in `.board/config.yaml` opts in to committing the journal.
- `openboard login <provider>` runs `opencode auth login` and resumes the roles paused on that provider.
- `openboard stop [--force]` stops the running `openboard up` (including one started from a subdirectory or linked worktree of the board) or an opencode serve it left behind, and names any other holder. It still stops `up` when that holder is left alone. `--force` stops the holder as well, and only after the holder's start time matches at the moment of the signal. `doctor --fix` names the holder (pid, command, start) and points at it.

### Fixed

- Every runner hint and the running line is in English.
- `doctor --fix` drops every root `.gitignore` line that hides a shared path, including duplicates and overlapping patterns, and keeps local rules when `journal.commit` rewrites that file. `doctor` reports a local path still in the index after it is deleted, and it suggests `--fix` only for the root `.gitignore`.
- Correct opencode session export and model reload hints, report recovery after invalid config saves in the logs and the web activity feed, and clarify shell use in domain agent prompts.
- `openboard backup` writes the verified prefix (a torn last line is left out) and does not replace an earlier copy in the same directory.
- A role whose model opencode does not list is paused before a session starts, with a hint to set another model; `doctor` and `up` warn about it only while `runner.require_configured_model` is on. A `provider.no-route` error, including one while the prompt is sent, pauses only that role, keeps the daily session and the breaker clear, and other roles still start. Saving the corrected agent file resumes the role. A relative `OPENBOARD_OPENCODE_BIN` is the path you started from. A nested `provider` field does not skip the catalog check; a top-level key does, including one written with a JSON escape.
- Truncated text no longer ends in half of an emoji (a `�` in summaries, logs and status).
- `status` names a waiting record only on the roles that can write its kind, and no longer shows a session left open before a restart as running.
- `file` prints a sentence, and a record sent back by a verify reject prints the reason and the round.
- `init` and `doctor --fix` ignore `.board/log/` by default, plus staging directories and `.bak-*` backups. `doctor` warns when the journal is tracked and names `git rm --cached`; it never untracks it.
- A tool call clears `no claim yet` on the live `up` pulse.
- Times in `up`, `tail`, `status` and `doctor` use your local zone with its abbreviation, and UTC when the two differ (`retry at 21:01 CET (20:01 UTC)`).
- The startup banner no longer says a role is "waiting to start", the pulse says when a running session has not claimed a card yet, and the approval preview omits an empty evidence line.
- A provider login failure (opencode 2.5 failed idle with `provider.auth`, `invalid_grant`, expired token) ends the session at once with the provider named and pauses only the roles on that provider, with no retry or daily-session use, instead of a vague `no_progress` after 60 s.
- `openboard up` stops its opencode on SIGHUP, crashes, and startup errors after the serve is spawned. It records the serve in `.board/state/up-serve.json`, and the next `up` stops a serve left by a killed `up`, waiting until the process that still holds the journal has exited. A serve record another `up` writes during that wait is kept.
- `openboard approve`, `reject` and `requeue` print the new state, or say the item is still queued when the server has not applied it.
- `openboard show` prints verification evidence stored on the last verdict or the submission it judged.
- Doctor treats a gitignored journal as local. A journal that is neither tracked nor ignored still warns.
- Tail and `openboard up` include a held reason, and they print a provider status only when it is an HTTP error.
- The `openboard up` pulse names the retry time and the cause of the stop that set that backoff. A stop with no cause says `unknown`. A suspended role names its cause.

## 0.7.2 - 2026-12-13

### Added

- `openboard up` explains why queued work is idle in the startup banner and pulse.
- OpenBoard reloads board settings, workflows, and domains live and keeps the last good configuration after an invalid save.
- Runner stop diagnostics report claims, tool calls, elapsed time, and a sanitized assistant reply. `openboard up` shows runner claims and names running sessions in its pulse.

### Fixed

- Role prompts permit Git and test commands for verification within existing permissions. Doctor detects stored OpenCode provider credentials even when `auth.json` is missing.
- Runner failures recognize named opencode provider errors and explain where sessions stopped without progress.
- Ended runner sessions report failures as soon as opencode confirms completion. An inconclusive wait gets a short grace for streaming activity.
- New boards use class runner limits. `doctor --fix` backs up the config and removes legacy global overrides when class limits are present.
- Doctor reports stop files, suspended roles, ignored runner keys, and missing agent models. `doctor --fix` restores missing runtime directories and backs up `.gitignore` before appending missing runtime entries.
- Doctor warns when global runner step or idle limits override configured class limits and names the affected classes.

## 0.7.1 - 2026-12-13

### Changed

- The runner is enabled by default, including on boards without a `runner` config key.

### Fixed

- Doctor warns when runner triggers restrict automatic starts. `doctor --fix` backs up the config and removes the legacy trigger.

## 0.7.0 - 2026-12-13

### Added

- `openboard signal` queues local signals from configured sources and deduplicates ops incidents by source and signature while they are open.
- `openboard stats` reports owner filings and approvals by owner or policy, grouped by record kind.

## 0.6.1 - 2026-12-13

### Fixed

- Worktree builders claim their assigned cards and report progress to the principal runner.

### Verified

- Verified two overlapping builder sessions with separate worktrees, branches and leases on opencode 2.5.0 on Linux.
- Verified independent task completion, journals, and projections for two repositories served by one opencode 2.5.0 server on Linux.

## 0.6.0 - 2026-12-13

### Added

- `board_claim` and `board_get` return the last five validator rejections as `review_notes`, including loop exhaustion. The engineering build, plan, and verify skills read them alongside owner notes.
- Opt-in runner signals file an ops incident when failed runner stops for the same role and cause reach `runner.signals.incident_after` in a UTC day. Incidents deduplicate by signature while their workflow is open, and approval triggers the existing handoffs to engineering and product. Once an incident closes as approved, done, or failed, a later failure can file again if that UTC day's count meets the threshold. `openboard doctor` reports whether signals are enabled.
- `openboard stats` accepts an inclusive `--until <iso>` bound and reports per-role verifier rejections and median lease cycle time, including roles that verify outside runner sessions.
- Runner occupancy and parallelism include the portion of a session within the stats window even when its recorded stop comes after `--until`.
- Bundled assets: app.css 42 356 B (budget 44 000), app.js 127 070 B (budget 130 000).

## 0.5.0 - 2026-12-13

### Added

- `openboard --version`, `-v`, and `version` print `openboard <version>` and exit 0. No project is required. `openboard --help` lists them.
- `openboard worktree check <id>` exits 0 when the card branch changes nothing under `.board/` or `.opencode/`, and exits 1 naming those files otherwise. It also exits 1 when git cannot compute the diff. `openboard doctor` warns `self-hosting: runner from <path>` when the running CLI resolves inside the board checkout.
- Optional `approvals` in `.board/config.yaml`. A delegated kind closes its gate when a validator finished the step before it, no keep rule matches, and publication guards pass. The closing event is the same `advanced` transition as an owner approve, with `by: policy`. An absent policy leaves every gate with the owner. `openboard doctor` prints the policy or `approvals: every gate needs the owner`.
- Ops domain is full: kinds `deployment` (`Y-`), `incident` (`H-`), `audit` (`A-`) and `report` (`Q-`), with deployer, observer and auditor. An approved incident files one engineering spec row and, when product is installed, one product feedback, each with a ref to the incident. An auditor in the deployer's model family cannot accept that deployment.
- Bundled assets: app.css 42 356 B (budget 44 000), app.js 127 070 B (budget 130 000).
- Daily failure circuit breaker. `runner.breaker.max_failures_per_day` defaults to 10 (`0` turns it off). When that UTC day's failed starts and provider `resource_exhausted` causes reach the cap, the runner writes `.board/runner.stop`, journals `runner_breaker_tripped` with the count and cause, and a Needs me item says `openboard runner resume <role>`. An owner resume (`openboard runner resume` or the web action, `via` `cli` or `web`), `runner_breaker_reset`, or the next UTC day clears the count and a breaker stop file. A `runner_resumed` from backoff, a config change, or a model change keeps the day's tally. Needs me, `openboard list --needs-you` and `BOARD.md` follow that UTC day. The runner journals `runner_breaker_reset` when the day rolls over.

## 0.4.2 - 2026-12-13

### Added

- Canonical domain names `engineering`, `projects`, `product`, and `ops`. Legacy `code` and `pm` IDs still work. `openboard doctor --fix` migrates installed descriptors and keeps local edits.
- `openboard up` writes structured journal logs, with `--quiet` and `--verbose`.
- General domain with a read-only Primary orchestrator agent. It answers board questions and proposes actions for owner confirmation.
- Home screen with Pulse, chat, and proposals. Chat history is stored under `.board/chat/`.
- Agents drawer and New drawer. Safe `ui/` primitives for the Home screen and the Agents drawer.

### Changed

- Page, card, and inset surfaces use three elevation levels.
- The web file action accepts every board record kind, an optional domain, and up to eight record references.
- Bundled assets: app.css 42 356 B (budget 44 000), app.js 127 029 B (budget 130 000).

### Removed

- Compact toggle. The desktop right rail is gone; runner controls, writer status, and recent activity stay on Agents at every width.

## 0.4.1 - 2026-12-12

### Changed

- Shipped agents default to `openai/gpt-6.2-sol` for validators, `xai/grok-4.7` for the builder, and `xai/grok-4.5` for managers.
- Brief-to-epic and epic-to-spec-row handoffs carry source context, acceptance criteria, fields, and a source ref.

### Added

- `openboard file` accepts repeatable `--field` and `--ref` flags, and `board_file` accepts refs.

### Fixed

- `roadmap-planning` now runs with PM roles (roadmapper draft, challenger review, and owner approval). Roadmap review uses the roadmapper role, and release checks include epic tasks connected through spec rows.

## 0.4.0 - 2026-12-12

### Added

- Domains: `pm` and full `product` ship beside `code`. `domain.yaml` gains optional `owns`, `screens` (board / list / timeline) and `handoffs`. One writer per kind across installed domains; install and doctor refuse or report overlaps.
- Records: optional `refs: string[]` (validated ids) round-trip through files, journal and replay. Handoffs file the target kind with `refs: [sourceId]` when the source is approved or done; idempotent across restart and journal replay; skipped when the target domain is not installed. A pending handoff is derived (source approved/done, target domain installed, no downstream ref), shown by `doctor`, and retried on sweep/open without new event types.
- Views: additive `domains` and `records` (records rows carry additive `fields.date` / `fields.order` for timeline sort); additive `domain` on needs items and activity events. `NAME_LOCK` / `VIEWS_CONTRACT.md` updated.
- Web: with 2+ domains, a domain switcher after the brand (badge counts), domain chips on Needs me and Activity, and manifest screens via three generic layouts. With `pm` installed, Roadmap and Releases come from pm screens instead of More. Single-domain boards keep the v0.3.4 tabs and markup.
- Product domain ships `strategist` / `analyst` / `critic` agent templates; code gains `decision-record` so every owned kind has a default workflow.
- `openboard doctor --fix` migrates embedded v0.3.4 PM roles into the `pm` domain when they match the template; customised roles are reported, not overwritten.

### Changed

- Fresh `openboard init` still installs only `code`; PM roles leave `templates/board/config.yaml` (and their agent files leave the shared opencode agents folder) for the pm domain.
- Filing an owned kind without `--workflow` picks the owning domain’s first matching workflow (schedule / `file:` workflows stay opt-in by name).
- Web: spacing polish — shared `--gutter` for top/context/stage, status-pill and filter segment rhythm, list/timeline/Needs me/Activity alignment; domain label never truncates (project name yields first); mid-width nav keeps `--space-1` gap and `--space-2` padding on one row; detail drawer drops panel focus outline, keeps six tabs on one row at 480, Approve/Reject `--space-2`, drawer/composer padding `--space-5`/`--space-4`; `#project` divider uses equal `--space-2` sides (desktop) and equal `--space-1` sides at <=720px matching `.identity` gap; domain chip matches type pill height. CSS build whitespace-minified like JS. Bundled assets: app.css 39 292 (budget 45 056), app.js 118 499 (budget 125 KB).

## 0.3.4 - 2026-12-12

### Added

- Web: keyboard list cursor (j/k, Enter), approval shortcuts (a/r then Cmd/Ctrl+Enter), a full `?` shortcut sheet, and a client-side `/` quick-jump over loaded cards and Activity (`Searching N loaded items`).
- `openboard web --open` opens the printed fragment URL in the default browser after the server starts (injectable opener for tests; failure warns and keeps serving).

### Changed

- Web: sticky top bar puts nav tabs inline with brand and actions; screen filters sit in a thin context bar under the header; per-screen titles are visually hidden; Board opens on All when the default kind filter would be empty.

### Fixed

- Linux bubblewrap: `wrapShell` splits `OB_SB_ARGS` on newlines under dash/bash (command substitution no longer empties `IFS`), and `sandboxUsable` / `openboard doctor` probe the real wrapped invocation.
- Inbox and web file actions keep multi-line bodies (newlines and tabs); other C0/C1 controls stay rejected, and titles remain single-line.
- Activity actors use by/lease/last roles (`You` / `You (web)` / `You (cli)`, `Runner`, `System`) and optional event titles; claimed/advanced/held follow the active lease; filters are All / You / Agents / Problems with a Show system events toggle (off by default); `inbox_refused` and overlay rejections stay visible as Problems; the rail hides the same system rows; `countNewActivity` matches visible rows.
- Needs commands come from park helpers: gates keep approve/reject; held and blocked cards expose requeue only. Non-gate awaiting_approval park reason shows the question summary.
- Web: `countNewActivity` accumulates new row keys while scrolled away so the pill never drops when earlier events leave the activity window, drops keys that no longer match the filter or Show system toggle, and keys overlay `inbox_refused` rows by request id so refreshes do not inflate the pill; pasted URL token extraction; 401/403 kill auth instead of retrying; Offline/reconnecting wins over the rejected banner and flips within seconds on `navigator.onLine` / stream failure; empty Needs copy depends on runner state; `GET /favicon.ico` returns 204 without auth.
- `openboard status` keeps the journal runner while a server holds the lock, and mentions `OPENBOARD_RUNNER=1 is ignored` only when that env is set.
- `openboard up` SIGTERM stops the process group so a second up can take the lock cleanly.
- `scripts/release.sh` probes tar for `--no-xattrs` / `--no-mac-metadata` (macOS bsdtar) and expands the flag array safely under bash 3.2 `set -u`.

## 0.3.3 - 2026-12-12

### Added

- Web: `GET /api/inbox` returns writer liveness, optional plugin drift, and queued / refused / done / unreadable inbox items; `/api/stream` emits `event: inbox` when the inbox tree changes.
- Web: `DELETE /api/inbox/<requestId>` cancels a waiting web-deposited item (same Origin / Sec-Fetch-Site / token / rate checks as `POST /api/action`).
- Web: Needs me shows server-driven queued, stalled and refused states, cancels a queued web item, and keeps relative times live; Activity is newest-first with local day headings; Reject requires a note before it posts.
- `openboard up` and `openboard web` warn when `.board/install.json` drifts from the running CLI package; `openboard doctor` reports the drift with `openboard doctor --fix`.

### Changed

- `POST /api/action` dedupes approve / reject / requeue against waiting web items (200 `duplicate`, or 409 `already_queued` for a different action on the same target) and returns `requestId` on 202.
- Reject with an empty or whitespace-only note is 400 `note_required`.
- Web: token-based visual overhaul on `html[data-theme]` (graphite palette, soft mixes, type/spacing scales), SVG icon sprite, three-way system/light/dark theme, shell (56 px header with project name, status pill, collapsible runner rail, mobile bottom bar), Needs me / Board / Activity / Agents / Failures / Stats restyle, record drawer and composer as 480 px panels, keyboard polish (segmented Note action), activity filters and evidence tabs, Needs me expand toggle, type filters, sticky mobile actions, ui-spec conformance (Offline danger pill, active nav surface-2, Agents-only rail below 1100 px, independent Board column scroll, Runner controls only in rail), rail writer/recent-activity blocks, Activity `N new events` pill and Load older (200), Stats builder accent bars, rejected reasons in the status menu. Bundled `app.css` / `app.js`: app.css 24 142 (v0.3.2), 25 357 (post-#42), 38 134 (final); app.js 64 782, 83 356, 97 355.

## 0.3.2 - 2026-12-11

### Added

- `openboard up` starts `opencode serve` in the project and `openboard web` together, prints one status block, and stops both on Ctrl+C. It reuses an opencode that already holds the board and never signals a process it did not start.
- Web: a `+ New` button in the header (key `N`) opens a New record dialog with a Spec / Task switch, field counters, inline validation and a queued state.

### Changed

- New boards ship `runner.enabled: true`. Boards without a runner block stay off; `openboard doctor` warns and `doctor --fix` adds it. An explicit `enabled: false` is never changed.
- `openboard web` prints a short URL with one token (`#t=…`). In write mode that token also authorizes the inbox-only actions; `--read-only` still refuses writes. Existing `--token-file` files keep working.

### Fixed

- The opencode server takes the journal lock at startup even when the runner is off, so `openboard status` and `openboard web` no longer say no server is writing while opencode runs. `openboard status` names the writer, or says that no server holds the board.

## 0.3.1 - 2026-12-11

### Changed

- `openboard web` is now writable by default on loopback; `--read-only` opts out and is required on a non-loopback host; `--write` is a no-op alias; and in write mode the CLI commands of a Needs me card are folded under a "CLI commands" disclosure below the action buttons.

### Fixed

- Web: the stopped and missing-token banners keep their command and Copy button on the text line, use a small radius and no longer push the theme toggle onto its own row; the failures remedy keeps its command inline; Needs me evidence entries are spaced; Reject and Requeue show a border.
- `scripts/release.sh` sets `COPYFILE_DISABLE=1` so a macOS archive carries no `._*` entries.

## 0.3.0 - 2026-12-11

### Added

- Web: dark and light themes, a stats ledger, a runner rail, expandable Needs me cards, and persistent action toasts.
- Web: record text keeps its line breaks, and each approval command has its own Copy block.
- `openboard web --write` (loopback only) prints a separate write token. The page keeps it in `sessionStorage` for 30 minutes and can approve, reject or requeue a Needs me item, file a spec row or task, and start, stop or resume the runner. `POST /api/action` only queues a `.board/inbox/` item; the writing server applies it with `via: "web"`. A stale approval is refused.
- `openboard doctor --fix [--dry-run]` applies an `init --force` plan, keeps files you edited, and adds `task` to `roles.planner.writes` after writing `.board/config.yaml.bak-<version>`. `--dry-run` prints the plan and writes nothing. The TUI plugin, providers and tracked state files stay report-only.
- `npm run test:tear` runs `@anomaly/tear` model tests for the lease, the journal writer, runner limits, the inbox and the dependency gate.

### Fixed

- The planner files all the tasks of an approved spec, in as many `board_file` calls as it needs, and no longer asks for a split after approval.
- Forced runner starts are serialised, so overlapping ones cannot exceed the session cap, and a live session that stopped waiting gets its idle window before a `no_progress` stop.
- Overlapping inbox drains no longer apply the same item twice.
- A card that depends on a card whose worktree branch was deleted before merge keeps waiting until the commit that card submitted is in the base branch.
- A rebuild writes each output file in a staging directory inside `out` and renames it into place, so a concurrent build never exposes a half-written file.
- Lock advice for a live opencode holder says to check that pid, leave it running, and use `openboard file`, `approve`, `reject` or `requeue`. Any other holder is still "Stop that process, then start opencode again."
- An inbox request that no opencode server applies says why and how to apply it.
- `openboard init` in a git worktree prints that it installs into the main checkout.
- The config template says `isolation: worktree` is supported.

## 0.2.0 - 2026-12-11

### Added

- Web: all copy in English from one module; absolute times say UTC; the reply block explains that the page is read-only.
- Web: phone tab bar with Needs me, Board, Agents, Activity and a More sheet; no horizontal scrolling.
- Web: `debug=layout` accepts `scheme=light|dark`; `scripts/web-shots.mjs` takes 42 shots in both schemes.
- Web: spacing by tokens, content capped at 72rem, tabular figures; a token that arrives by `hashchange` leaves the address bar.
- `openboard file`, `approve`, `reject`, `requeue`, `start`, `runner stop` and `runner resume` write `.board/inbox/` and do not call a model. The writing server applies each item once (`via: "cli"`). With no server the CLI exits 2 and leaves the item queued.
- `openboard board` prints the shared read-only views. `views()` in `src/views.ts` is the only calculation. Names and bounds are in `docs/VIEWS_CONTRACT.md`.
- The TUI plugin shows those views from the read-only `view` and `status` RPC. `/board` opens the menu, Needs me first. Approve and Reject are a form reply when a form exists. Screen paint and keys are not verified (`docs/TUI_NOTES.md`).
- The desktop client registers a side panel of the same views, plus `/needs-you` and a title-bar count. `doctor` reports the bundle hash and does not say the app works (`docs/DESKTOP_NOTES.md`).
- `openboard web` serves a read-only page. It does not take the journal lock and it does not call the opencode server. A bearer token is printed once in the URL fragment.
- One `.board` in the main checkout. A card with `isolation: worktree` gets one worktree and one `board/<id>-<slug>` branch. The person merges. Snapshot format is 4 (a `worktrees` table). Format 3 still loads.
- A board card carries `work` from the journal only: branch, worktree path, and the submitted commit truncated to 7 characters.
- After `human.approve`, `spec-change` continues with `planner.split_tasks`. The spec stays `approved`. Submit is refused until a task cites it.
- The owner can send a parked record back with `board_requeue` and `/requeue`. The note is returned as `owner_notes` to every role that claims the record (see the `owner_notes` entry above).
- A writer that takes over releases `leased` records whose claim belongs to an earlier server (`lease_released`, `reason: "server_restart"`). The next claim gets `resumed_from`.
- opencode 2.5.1 is a verified version (`src/versions.ts`). `openboard doctor` prints `ok` for a verified version and a warning for any other. That line is never `FAIL`.
- The sandbox hides credential paths from agent shells. `sandbox.allow_read` puts one back and is logged on `server_started`.
- Seatbelt does not grant `/bin/ps`. When that call is denied the lock stores `start: "unknown"` and compares the pid only.
- `openboard stats [--json] [--since <iso>]` reads the journal without the lock: finished task timings, human wait kept apart from machine time, sessions per role, and real parallelism (`test/stats.test.ts`).
- A `parallel` profile is documented in `docs/OPERATING.md` (Parallel profile). It is off by default.
- `board_get` and `board_claim` return `owner_notes` (requeue, reject and approve notes) for every role. They are read from the journal, so snapshot format 4 does not change. `approve` keeps its note on the transition event (`test/owner-notes.test.ts`).

### Changed

- A card whose dependency's worktree branch is not merged into its base now waits (`waiting: merge <branch> into <base> first`) instead of starting on a base without that code. A squash or rebase merge keeps the card waiting until that branch is deleted.
- A free lock is taken even when the 2 second budget has elapsed (`test/lock.test.ts`).
- `openboard status` says to check the pid of a live opencode process, not to stop it (`test/status_advice.test.ts`).
- `openboard web` installs its shutdown handlers before it prints the URL.
- `scripts/web-shots.mjs` exits 1 when Chrome starts without a DevTools port or a page target (`test/web_shots.test.ts`).
- The torn-journal, phone-form and domain-install spikes wait until the server is the writer.
- A server without `runner.enabled` does not take the journal lock until the first write. A reader retries and becomes the writer after the holder exits, including after `SIGKILL`.
- The runner starts when `runner.enabled` is true. `OPENBOARD_RUNNER=1` is ignored. `OPENBOARD_RUNNER=0` stops it.
- An executor stays at one session unless `isolation: worktree` is set. `idle` and `limit` are not failures. Three without progress suspend the role. `runner.triggers` chooses which eligible steps start.
- A runner session stops with `model_mismatch` when the live model is not the configured one, unless `runner.require_configured_model` is false.
- Snapshot format is 4. Format 3 and format 2 snapshots still open. Format 2 rebuilds runner state from the journal. An unknown or newer format is ignored and the journal is replayed (`docs/DESIGN.md`, Snapshot format).
- `openboard status` names tasks waiting behind a parked record, and a reader shows `lease expired (not yet recorded)` without writing that event.
- A Needs you line in `BOARD.md` is at most 240 characters. `openboard show` keeps the full text.
- The installed builder refuses `opencode` in any shell command, including `opencode --version`.

### Security

- `/approve` through the owner agent is mediated by a model. The deterministic paths are the approval form and `openboard approve --yes` (`docs/THREAT_MODEL.md`).
- When the lock holder is a live opencode server, `openboard status` says what to check. It does not tell you to stop that process.
- Runner sessions answer shell themselves only when the sandbox is on. Three identical refusals stop the session as `permission_denied`.
- The permission `evaluate` hook cannot change `save` or replace `resources`. An interactive "always" reply can allow every shell. `doctor` warns.

### Known issues

- D26-OB19-4: the reviewer leaves temporary git worktrees. Remove them with git after review.
- D26-OB16-1: `/approve` by the owner agent is mediated by a model. Use the form or `openboard approve --yes` (`docs/THREAT_MODEL.md`).
- D26-OB19-3: two executor sessions on one tree were not reproduced. The OB19 journal shows `runner_stopped` for builder `ses_d9f6f86…` at 15:54:32.600Z and the next `runner_started` (`ses_d9f56295…`) at 15:54:33.042Z, with no event of the old session after the stop and no double lease. No guard was added; `test/runner.test.ts` keeps the one-session invariant.
- D26-OB19-5: fixed. A card is claimable only when every `depends_on` target is `approved` or `done`. Limits: the dependencies of a target are not followed, and the planner is not forced to declare `depends_on`.
- `model: "cli"` is a placeholder on a forced start. The lease and the views can show it instead of the agent's model.
- D26-OB22-1: fixed. `openboard init` inside a git worktree installs into the main checkout and prints that it does.
- While the runner is off, an approval form is not reissued after a server restart until that process is the writer (the first write). Workaround: any write, or `openboard runner resume`.
- TUI select `value` and `current` are not length-bounded and do not strip LF (`clients/tui/index.ts`). Titles and alerts are bounded.
- `formsFor` matches `Approve ${id}:` after `plain()` on the id, so a hostile id can miss the form and fall through to `/approve`.
- `openboard doctor` warns when a card worktree has a `.board/log` newer than the main journal; that branch has no dedicated test (`src/cli.ts`).
- `openboard verify` after two runner sessions in parallel on two worktrees has no dedicated test; the parallel runner path is covered without `verify` (`test/worktree.test.ts`) and two live sessions were not run (see Not verified).
- An empty column header is still the mark plus the label (`✓ Done · 0`). The compact `Done · 0` label was not applied. `src/web/` is out of this prep.
- Seatbelt cannot limit a card session's writes to `refs/heads/board/<id>*`: `refs/heads/board/*` and `objects/` are shared by all card sessions (`docs/THREAT_MODEL.md`).

### Not verified

- TUI paint and keys (`docs/TUI_NOTES.md`).
- The desktop panel in OpenCode Desktop (`docs/DESKTOP_NOTES.md`).
- A real phone and a tunnel.
- The bubblewrap profile on Linux.
- Two live opencode executor sessions in parallel on two worktrees.
- A real model end to end.
- A person's look at the web page, the TUI and the desktop panel: layout and taste were checked only through headless Chrome captures and tests.
- Unload of the project after 60 minutes of inactivity (not measured).
- The `refs/heads/board/<id>*` limit under Seatbelt.

## 0.1.0 - 2026-12-09

First published tree of OpenBoard: an HBoard-style board on opencode V2, with state in `.board/`.

- Engine, tools, guards and the opencode plugin, checked with Node and with a scripted model (`test/board.test.ts`, `spikes/REPORT.md`).
- Install, a bundled plugin, and the read-only CLI (`openboard init`, `doctor`, `list`, `show`, `verify`).
- Sandbox on the shell tool (bubblewrap or Seatbelt), one writer lock, and the evidence rule.
- Domains, links, tags, project-management kinds and guards.
- Readable projections and a format 2 snapshot.
- A runner that is off unless enabled, with cost limits.
- A TUI client and push for records that need a person. The desktop GUI is not verified.
- `install.sh` installs, updates and removes OpenBoard from a release archive.
- The owner agent can file any kind (`/file`). The record still starts at the workflow's first step (`test/board.test.ts`).
- `openboard init` creates a missing directory. `doctor` reports model families. `list` shows the current step. `show` shows the last verification and a short history.
- Wrapped shells unset `OPENCODE` and every `OPENCODE_*` variable (`test/sandbox.test.ts`).

### Known limitations

- A file shared by two domains is never updated once both are installed. Each manifest keeps the hash from its own install, so a later template does not replace that file (`docs/DESIGN.md`, Domains).
- A relative `XDG_*_HOME` is ignored by OpenBoard. It falls back to the default under `HOME`, as the XDG spec says (commit `e645f00`, `test/sandbox.test.ts`). opencode 2.5.0 and 2.4.6 both use a relative value as is, relative to the process working directory (checked on 2026-12-09 with `opencode debug paths` in a temp `HOME`: data dir `reldata/opencode`, database under the working directory). A relative `XDG_*` setting leaves opencode's own directories unprotected. Do not set them relative.
- Reads do not renew the lease. `board_get` and `board_list` do not call the in-memory renewal used by claim, submit, verify and request-approval (`src/store.ts`, `test/board.test.ts`).
- `spikes/run_all.sh` deletes `evidence/*.json` at the start. That glob includes `*.rows.json`. A Linux run replaces the evidence of `t12_seatbelt` with `SKIP` (`spikes/tests/t12_seatbelt.mjs` exits before the Mac rows file) and so deletes the Mac `*.rows.json`. Never commit the evidence of a Linux run as is. Redo `t12` on a Mac, then commit only the files you re-checked.
- Push: the notification is not cleared when the record is decided (`push.clear` is not called; `src/push.ts` only sends). The TUI has no rejection note (`docs/DESIGN.md`, Clients and push). Delivery to a real phone, the mobile form rendering, the TUI dialogs driven by a person, and the desktop GUI are not verified.
- Runner: `max_sessions_per_day` counts a UTC day (`src/runner.ts`, `docs/DESIGN.md`). `roadmap-planning` (a `file:` flow entry) is refused with `workflow_unsupported` (`test/projects.test.ts`). Lease renewals are not journaled, so the displayed expiry can be behind the in-memory one (`docs/DESIGN.md`). The runner refuses to run without an enforced sandbox, including when `OPENBOARD_UNSAFE_NO_SANDBOX` is set (`test/runner.test.ts`).
- `t7_second_machine` still loads the old spike view (`spikes/client-plugin/boardview`, `spikes/tests/t7_second_machine.mjs`). The supported view is verified by `t18_clients_push` (`spikes/tests/t18_clients_push.mjs`).
- No real model, real phone or second machine was used (`docs/DESIGN.md`, `spikes/REPORT.md`). Options C (several machines) and S1 (paid) are non-goals (`docs/DESIGN.md`, `spikes/PLAN.md`).
- The shell permission prompt shows the Seatbelt or bubblewrap profile. The command is at the end of that text. opencode does not give the plugin a separate display string (`README.md`, `docs/OPERATING.md`).
- A model that matches no `families:` pattern is `unknown:<provider>`. Two such models from the same provider are one family, so verification is refused (`src/config.ts`).
- A reviewer of the same family can claim. `same_family` is refused only at verify. The lease lasts `lease_minutes` until then. `openboard doctor` warns (`src/cli.ts`).
