# OpenFlow: what's next

## Where it stands

OpenFlow 0.24 covers work in any field, agents that work as a team, runs that wait for the world outside, and several people who each answer their own questions. It has run with real models: Grok 4.7 and 4.3 of xAI read invoices and scans, answered support mail, wrote a specification, and built, reviewed and merged a small change, at the cost xAI reports (docs/REAL-MODELS.md). New in 0.22: a project with one model maker can have its work reviewed, a flow says what it usually costs and a day what it will have cost by midnight, agents of the packs see only what they need, and places are never given twice. There are 51 packs. Claude, OpenAI and Mistral have not been tried. The tests of 0.23.0 ran on a Mac: 821 passed, and the one that failed was a fault of the test, fixed since. No real work was done there yet.

The work goes in seven steps.

1. **Usable and flexible core (0.15, built).**
2. **Any field (0.16, built).**
3. **Teams, knowledge and quality (0.17, built).**
4. **Proven on real work (0.18 to 0.22):** documents, messages, personal data, limits, contacts, repeats and caps that stop in time are built, and one provider has run for real. Other providers, macOS, and OpenFlow building its own features through its own flows are left (A, B and C below).
5. **Away from the desk:** phone, pairing, push, a safe entry from outside.
6. **More than one person:** sign-in, who may answer what and approvals by two are built. Comments, and a phone paired with a person, are left.
7. **Stable (1.0):** migration from `.board`, a fixed format, a public list of packs.

## In this order

Forty tasks of accounting, support, development, operations, product and project work were tried as flows after 0.22.1. 13 worked, 18 needed a detour and 9 could not be done. What was wrong was fixed at once; what was missing is built in this order, a part at a time.

| | Part | What you get | State |
| --- | --- | --- | --- |
| 1 | Waiting for something outside | A run waits for a reply, a payment, a finished build or a resolved alert, with a time limit. A flow starts when a record changes, such as a card moved to Approved | built in 0.23 |
| 2 | Work on a chosen branch or another repository | A worktree from any branch or repository, and a named secret for a script | built in 0.24 |
| 3 | Sending files | An upload in a web request, an attachment to a mail draft, copying a file | built in 0.24 |
| 4 | More than one person | Each answers their own questions, and some approvals need two | built in 0.24 |

Left out for now, since the work stays free of outside services: sign-ins that renew themselves (OAuth) with ready-made connections for mail, calendar and code hosts; webhooks in the form each service sends them; and office files as people have them (writing Excel, filling in a Word or Excel template, XML as data, encodings and date formats).

Beside them, packs that need no outside service: accounting (expense claims, VAT, closing a month, a warning when a supplier's bank details change; built, accounting pack 1.0.0 and finance pack 1.4.0), project management (weekly status, actions with owners, risks, timesheets, budget against actual; built, project pack 1.0.0, with the records for a project, a milestone and a task that packs share), operations (an alert opens an incident, repeats are grouped, resolved closes it; built, operations pack 1.3.0) and support (one approval for the many tickets of one outage; built, support pack 1.9.0). Small things on the way, built: reply times in working hours (support), reading all the pages of a list (data), two alerts that say the same (operations).

The phone (K below) is built and goes into a release once it was tried on a real one. Releases before that leave it out.

## The next step in detail

Each part is one brief for one agent, in its own worktree, with the files it may change. What comes first, and what it must hold to, is in `docs/NEXT.md`.

| Part | What | How | Needs |
| --- | --- | --- | --- |
| A. Other real models | The built-in evaluations and one run of each main flow with Claude, OpenAI and Mistral, as done with xAI | `openflow eval --max-cost`, a small evaluation for the first agent step of each pack, the table of docs/REAL-MODELS.md continued | sign-ins, a daily cap |
| B. OpenFlow builds OpenFlow | One feature from idea to merge by its own flows, author and reviewer of two makers | the software templates, `independent_of`, `proposals` for the design step | A, for a second maker |
| C. macOS | Sandbox, service, file watching, opencode sessions, converters | the flow tests on a Mac, a LaunchAgent that is really loaded, `pdftotext` and `pandoc` where Homebrew puts them | a Mac session |
| F. Files to Claude directly | A PDF or a picture reaches the Claude provider that does not go through opencode | its input as a stream of messages; until then `attach` works through opencode, and `unsupported: skip` names what was left out | A to check it |
| D. Libraries that build the page | Nothing left in `npm audit` | `css-select`, `css-what` and `domutils` come with react-native-svg, `minimatch` with Expo; both ask for versions that have no fix, so it waits for them. None is in the built page | a new version of each |
| K. Phone (built, not released) | A question is answered from a phone | pairing with a code shown on the desk, one key per device that can be taken back, push without content, a tunnel that the user chooses; a safety review before it is on by default | the threat model |

The order above comes first. A, B and C start as soon as a second maker is signed in or a Mac session is open. K is a step of its own.

Built in 0.19: files beside a question, scans, limits, repeats, time zones and contacts. Built in 0.20: M (a cap that stops in time), N (why a step waits), O (repeats in the packs), P (joining people), Q (what was read with doubt), part of A (xAI), and six fields. Built in 0.22: R (agents that see less), S (one maker only), T (gaps of the format), V (costs known before) and W (a closer estimate). Built in 0.23: U (a dry run), X (loose ends of 0.22), the first part of the order above, and the fixes of what the forty tasks and the first feature OpenFlow built for itself showed. Built in 0.24: the other three parts of the order above. Built after 0.24: the `development` pack, which takes `task` records through `build-task` to merged work, and the last of L (more fields): energy producers, sport, museums, and places of worship and culture.

## What using it showed

OpenFlow was installed in a fresh project and used from the command line only, on Linux, with the built-in mock model. All 15 templates validate, and `build-task` reaches the merge question. These are the problems met on the way. The step 1 fixes are in, and most of the session was repeated to check them; the sandbox hint is covered by a test only.

| Problem | Effect | Fix | Step |
| --- | --- | --- | --- |
| `decide` and `retry` only queue when no server runs | You answer a question and nothing happens | They carry the run on themselves | 1 |
| `retry` on a run still waiting is queued, not refused | A command that can never work looks accepted | Check first, then queue | 1 |
| `hello` fails on a machine with no sandbox tool | A new user's first run fails with no hint | Say what to install, warn at `init` | 1 |
| Errors carry no line number | You search the YAML by hand | Print file, line and column | 1 |
| Run ids are 22 characters, typed in full | Every command is a copy and paste | Accept prefixes and `last` | 1 |
| `run hello name=the owner` and `run helo` give no help | Trial and error | Accept the short form, suggest the nearest name | 1 |
| An output field that does not exist gives empty text | A wrong prompt goes to the model silently | Warn at validation when a schema exists | 1 |
| The only way to start a flow is to copy one | Slow first flow | `openflow new` | 1 |
| Branches cannot be checked without a model | Loops and rejections stay untested | `openflow test` | 1 |
| Model names are written in every flow | Changing provider means editing many files | Named models in the config | 1 |
| `status` shows no time, model or cost | You cannot tell what a run spends | Show them per node | 1 |
| The mock builder changes nothing, yet you are asked to merge | An empty change reaches a person | Stop when the builder changed nothing | 1 |
| Four runs waiting for a person block every new run, in silence | OpenFlow looks frozen | Waiting runs hold no place | 1 |
| A flow that calls others shows no cost | Spending is hidden | Count the subflows | 1 |
| Retrying a fan-out repeats the items that passed | One failed test folder of 12 means running all 12 again | Retry the failed items only | 2 |
| The log hint for a fan-out opens all items | You search for the one that failed | Point to the failed item | 2 |

Then it was used outside software, for invoices and for customer support. These are fixed in 0.16.

| Problem | Effect | Fix |
| --- | --- | --- |
| No way to call an outside service | Every flow needs a script, and the key ends up in it | `http` and `tool` nodes, connections, secrets (F) |
| Nothing outlives a run except its log | No list of invoices or tickets, no status to follow | Records (G) |
| No date type, no "today", no sum | "Overdue" and "total" need a script | Functions and formats (H, web) |
| A polling flow sees the same entries again each time | Duplicate work | `for_each.once` and `state` (H) |
| A question has no person, no due date, no reminder | It waits in silence | `assignee`, `due`, `remind`, `on_due` (H) |
| A file dropped in a folder starts nothing | A person has to start each run | `files` trigger (H) |
| One unreadable invoice fails the whole batch | The good ones are lost to the next step | `allow_failed`, retry of failed items (I) |
| Files a flow makes are left in the folder | Nobody knows which run made what | `artifacts` (I) |
| Money can only be capped for the whole instance | One field can spend what another needs | Caps per domain, flow and provider (P) |

A third time in 0.18, with real files: an invoice as PDF in a mail, a repair with a photo, a customer who asks to be forgotten. Fixed in 0.18, the last in 0.19.

| Problem | Effect | Fix |
| --- | --- | --- |
| A machine with no converter fails on the first PDF | The flow needs a second path around each document | An empty text marked as scanned, with the reason |
| A file the model can not take fails the whole run | One Word file in a mail stops an intake | `unsupported: skip` names it and goes on |
| A record whose title is a common word matches everything | Forgetting one person would empty unrelated runs | Weak matches are only listed |
| Forget refuses while runs are unfinished | The runs are looked up and cancelled by hand | `--cancel`, with the runs named first |
| A question names a photo and does not show it | The person looks for the file | `show:` |

A fourth time in 0.20, with a real model and with six new trades. Fixed in 0.20.

| Problem | Effect | Fix |
| --- | --- | --- |
| An agent that had all it needed searched the project first | A reply cost 14 cents instead of 1, and could bring in another customer's data | `access: none` on 112 steps |
| A cap was looked at between steps only | $0.043 spent under a cap of $0.02 | The call is stopped, and goes on when resumed |
| A call stopped midway reported no cost | A cap took it for free | It counts at an estimate, named as such |
| A question about two contacts was answered after one was joined with a third | Two people were joined that nobody had compared | The pair is left, and asked again |
| A record made late, with a run due weeks before its date | Nothing started for it | It starts as long as the date is ahead |

A fifth time after 0.22: OpenFlow began to build one of its own features with its own flows, with Grok, for 5 dollars. The flow caught each fault of the builder by itself; after the fixes below it finished the feature for $2.05, accepted at the first review (docs/REAL-MODELS.md). Fixed since.

| Problem | Effect | Fix |
| --- | --- | --- |
| A step cancelled from elsewhere, or a dry run that was stopped, lost its cost | A daily cap of $4.80 let $4.94 through and showed $2.19 | Counted also when the program that ran it ends |
| OpenBoard's plugin, in the same project, started agents of its own | Paid work nobody asked for, and its log failed read-only steps | Its runner stays off, its log is no change, and a refused answer can be accepted |
| A sandbox inside the sandbox hung | A check stood still for 7 minutes | A `/proc` of its own; root also no longer sees the keys of other programs |
| Two called flows had a step of the same name | A dry run could not be told which one was answered | The path of the step |
| A builder that said "this cannot be done" was tested and reviewed | Two paid reviews of nothing | `BLOCKED:` goes to a person |
| A called flow that failed at its last step was paid for twice by `retry` | $2 lost for a detail at the end | It goes on at the step that failed |
| The task splitter read the project though the specification was in its prompt | $0.58 for one answer | `access: none` |

A sixth time after 0.22.1, with the forty tasks named above:

| Problem | Effect | Fix |
| --- | --- | --- |
| Totals added euros and dollars | A payment list and a monthly summary with a wrong sum | `unit_from`, one total for each currency |
| An answer to a mail opened a new ticket | One customer, three tickets, three replies | Found by the mails it answers |
| The sheets of a workbook came in another order | The flow read the wrong sheet | Their own order and names |
| A bank file with a bare `&` was written | The bank refuses the whole file | Checked before it is written |
| A run could wait for a date or a person only | "Did they pay?" was a loop that ran out, or a schedule beside the run | `wait` with `for` |

While 0.24.0 was prepared, OpenFlow checked itself with `openflow run gate`, and its new parts were reviewed:

| Problem | Effect | Fix |
| --- | --- | --- |
| `gate` named its test folders one by one | It left out 27 of 39, the newest among them, and still said that all was well | It finds the folders when it runs |
| A misspelled folder in `parts` ran no test | The run succeeded | Refused, with the folders there are |
| A misspelled `assignee` opened a question to everybody, and one person asked and kept out by `except` closed it to all | An approval by the wrong person, or a run that could only be cancelled | Those who manage answer |
| Typing in "Files it is given" broke the `{ files, unsupported }` form, and a comma at the end was lost | A flow saved with files that do not exist | The field edits `files` and keeps the rest |
| Two runs of one second could draw the same id | One journal for both, and a host that stops | A taken id is drawn again |

After 0.24.0 the whole program was used again, on Linux with the mock provider: all packs in one project, 4,000 invoices, lists of 1,000 called flows, each screen of the page. Fixed after 0.24.0:

| Problem | Effect | Fix |
| --- | --- | --- |
| `sum([0.1, 0.2])` gave 0.30000000000000004 | "The lines add up to the total" could fail on a correct invoice | Decimals are added as they are written |
| Past 1,000 records the page showed the oldest and called them the newest | A board column with a wrong count and a wrong total, a calendar with days missing | The newest, true counts, and every record of the weeks shown |
| The kept prompt had no role and no `system` text | `log --prompt` did not show what the model was asked | Both come first |
| Every open run was counted again at each step | 1,000 called runs took 35 seconds | Counted when a place is asked for: 7 seconds |
| `Go to` did not know records | "Invoice 39" was found on the command line only | It searches them |
| A long flow opened with steps out of sight | Three of eight steps missed | The number of steps is said, one press shows them |
| `status` without a run was an error, a list of 1,000 runs was one line, a misspelled input had no hint | Trial and error | The state of the project, three names and a count, the name that is close |
| No test ran by itself | A test that failed on a Mac was seen after the release | Every push, on both systems |
| The threat model was OpenBoard's | Nobody could look up what protects a webhook, a pack or a secret | A part for OpenFlow |
| `status` of an ended run printed all that its steps printed | The 40 test folders of `gate` gave 287 KB on the screen | A few lines of each, all of it with `log` and `--json` |
| A step over a list says nothing while it runs in `openflow run` | Six minutes of silence, though `status` knows that 30 of 40 are done | `run` says it at most ten times a list, and each failed item at once with its name and why |
| The lines of a list of scripts are shown as `{"stdout":"TAP version 13…` | Nobody can read which folder passed | The name of each item and the last line of its script: a few that passed and a count, and those that failed with the command for the log |
| `gate` checks OpenFlow only | A size limit of OpenBoard's page and a script of the release broke, and only the whole suite saw it | Open: an input that runs the whole suite in parts |

Then two releases of seven tasks each were run as a chain of flows, with a stand-in for the model. The faults it showed were built with `build-task`, from a project beside this one, with an agent at the desk in place of the two models. Fixed since:

| Problem | Effect | Fix |
| --- | --- | --- |
| Eight `record` triggers in a chain were the end, whatever the work was | The fifth of seven tasks never started | Eight for the same record; work that moves on goes on |
| A refused start was only in the log of the host | Work stood still and `needs`, `status` and `doctor` said that all was well | Listed there and on the page, with the way to start it |
| A changed record counted as an uncommitted change | A finished and approved task could not be merged, and no release checked | Records are left out, as OpenBoard's log is |
| `openflow run` in a worktree ran the main checkout | A check that said nothing of the worktree it was started in | `run`, `up` and `web` say so |
| The map of a domain left out `record` triggers | Flows that make up one line were drawn apart | A line for each kind that is handed on |
| A test of the scripts took a setting from the run it was tested by | It failed only inside `build-task` | It has its own |
| The check ran on the files of the worktree, the merge takes the commit | A file changed after the commit step was tested and was not in what was merged | The check of `build-task` fails and names the files; those the check writes itself do not count |
| `independent_of` believes the model named in the config | A `command` provider with one program behind both names passes as two families, and `status` names models that did not answer | Refused when both ran on that provider, and `validate` says it first; `status` and the page say that the model is not known |
| The commit message was the first 72 characters of the task | A longer first line was cut in the middle of a word | Cut at a word, with the whole line in the body |

Then OpenFlow was killed at work, on Linux, again and again:

| Problem | Effect | Fix |
| --- | --- | --- |
| A step that was cut started again without limit | A step that takes the computer down does so for ever, and is paid each time | A person is asked after three |
| A script outside the sandbox outlived the host | Two copies at work on the same files | Stopped before the second starts |
| An empty state file was read as a first start | Scheduled starts and changes missed in silence | Written to the disk first, and named when it cannot be read |
| A damaged journal hid its run everywhere but in `doctor` | Work that stood still and nobody knew | In `needs`, `status`, on the page and in a notification |
| A cut agent began its task again | Its work so far was paid twice | It goes on in its session |

Found by the two releases above and still open:

| Gap | What it costs |
| --- | --- |
| A step cannot be handed to a person or an agent that is already at work: it took a command provider that waits for a file | A script for each project |
| Two tasks built side by side add a line to the same place of the changelog or a list | The second goes back to the builder, and is reviewed and approved again. No longer lost, but it costs a round |
| Every task merges with a merge commit, and each round is a commit | A history in one line is made by hand |
| In a flow test that follows a record, a `wait` with `for: record` does not see what the followed runs write, and schedules do not act | Such a step is given its answer, or tried with a host |
| On a narrow screen the page of a run shows the cost of what it set off, but not the list of those runs | The list is read on a wide screen or with `openflow status` |
| `build-task` gives the same outputs for work that was rejected and work that got stuck, and a called flow that fails gives only its error | The `development` pack says "rejected, or stuck" on the task, and works out the branch from the id of the run |
| A pack can not say that it needs a flow | `development` needs `build-task`, and says so in its description and in an error of `validate` |
| A flow test gives every item of a `for_each` step the same answer | A step whose items must differ is tried with an engine in a test of the project |
| An evaluation of `build-task` has the packages as a link that names the project's folder | An agent that wants to can find the answer there |
| The finish line before a time limit does nothing for a command provider that begins a new session | Its agent is stopped at the limit, as before |
| A flow test can not change a record between a question and its answer | What happens to an answer that comes too late is tried with a host |

### Lessons from another software factory

Uber's account of how it builds with agents (eng.uber.com, "Software factory") was held against the development flows. A fault came to light at once: two tasks that each passed the check broke the base branch together, both runs succeeded, and nothing waited for a person.

| Lesson | Here |
| --- | --- |
| Check the merged result, not the branch | `build-task` takes in what was merged meanwhile and checks again before the base branch moves |
| Cheap checks first, facts from scripts | `quick`, and counted facts beside the question about the merge |
| A repair proves itself | `bug-fix` shows that its test fails without the fix |
| Findings and friction are data | `finding` and `papercut` records, grouped each week |
| Rules are learned, attacked and tried on old cases | `development-rule`; a person accepts each |
| A gain counts only with its guard | Figures in pairs against the period before |
| Watch the factory | `development-health` each morning |
| Low risk may go by itself one day | A rule on trial that merges nothing |
| Models are chosen on own work | `openflow eval from-commit` |
| An agent is told to finish before it is cut off | `finish_after` |

None of this ran with a real model yet. The agents in the tests are scripts.

## The plan by area

### Engine and flow format

| Item | What you get | Step |
| --- | --- | --- |
| Named models | `model: reviewer` in a flow, one line in the config to change it, with fallbacks | 1 |
| Budgets | A run over its cost or token limit pauses and asks, instead of failing; a daily cap covers all runs | 1 |
| Ordered fan-out | Tasks run in dependency order, in parallel where they can; a failed task stops what depends on it | 1 |
| Renewed loops | Sending work back gives the review rounds back | 1 |
| Read-only agents | A reviewer that changes a file fails, and the files are named | 1 |
| Empty-change stop | A builder that changed nothing goes to a person, not to review | 1 |
| Model price known | A cap asks before using a model whose price nobody knows | 2 |
| Retry failed items | A retried fan-out keeps the results it already has | 2 |
| Idle limit | An agent with no output for a set time is stopped and retried | 2 |
| Provider suspension | A provider that keeps failing, or needs a sign-in, pauses with one question instead of failing every run | 2 |
| Compare and pick | Several agents try the same task and a judge or a person picks one | 4 |
| Run edited flow | Move a waiting run to the new version of its flow, when the graph allows it | 6 |

### Domains and screens

A domain is one file that lists flows and declares screens. A flow can belong to several domains and can declare screens of its own.

| Screen | Shows |
| --- | --- |
| Graph | The nodes of a flow, or the flows of a domain and how they call or start each other |
| Board | One card per run, in columns you define by status, active step or a condition |
| Connectors | What each flow depends on: providers, models, skills, scripts, triggers, other flows, and whether each is in working order |
| Timeline | Runs over time |
| Table | Columns you define |
| Needs me | What waits for a person |
| Metrics | Cost, duration and success rate |

All seven screens are in the web page and the board is also in the terminal. "Connectors" is read here as the systems and parts a flow is connected to. Step 2 adds records (board, table, calendar and tree, with cards moved by hand), a start form, documents, a calendar, a dashboard of several screens, and settings for providers and caps. Saved views come later.

### Starting and following work

| Item | What you get | Step |
| --- | --- | --- |
| Flow to flow | An accepted incident starts a specification, a finished brief starts a roadmap | 1 |
| Git trigger | A flow starts when a branch moves, limited to chosen paths | 1 |
| Notifications | A command or a signed web call when a run needs you, fails, pauses or ends | 1 |
| Statistics | Success rate, durations, waiting time, cost, first-pass review rate | 1 |
| Webhook trigger | An outside service starts a flow, with a signed request, on this machine | 2 |
| Files trigger | A file dropped in a folder starts a flow | 2 |
| GitHub nodes | Open a pull request, wait for checks, read reviews. Each push asks a person first | 4 |

### Records

OpenBoard keeps cards with ids, states and links; OpenFlow only keeps runs and Markdown files. Step 2 adds typed records under `.flows/records/`, one file per record. A flow creates and updates them through a node, never by an agent writing the file. Records give search, tags, links such as "ships in", a tree, and boards of work that outlive a run. The release check "planned work is finished" depends on this.

### Safety

| Item | Step |
| --- | --- |
| Clean checkout for reviewers, separate from the builder's | 4 |
| Allowed paths and commands per agent | 4 |
| Secrets named in the config and masked in logs | 2 |
| Delegated approvals: a rule you write can answer low-risk questions, and every such answer is listed | 6 |
| Review of the threat model before any access from another machine | 5 |

### Reach, packaging and migration

| Item | Step |
| --- | --- |
| Tests on macOS and Linux on every change (built: `.github/workflows/tests.yml`) | 4 |
| Phone pairing and push, reusing OpenBoard's | 5 |
| Desktop app | 5 |
| Flow packs: install, update and remove a domain with its flows, skills and tests | 3 |
| `openflow import-board`: records and history from `.board` | 6 |
| Backup, restore and journal repair | 6 |
| Decision on keeping or removing the `openboard` command | 6 |

## Fields to cover

Built: software (the templates), product, content, support, sales, finance, accounting, people, research, operations, data, legal, education, events and personal. Also marketing, e-commerce, procurement, compliance, grants, property, buildings, construction, garages, agriculture, production, logistics, insurance, journalism, translation, laboratory, library, health, veterinary, public offices, community, associations, quality, hospitality, restaurants, contacts, household, sport, museums, energy producers, and places of worship and culture. Each pack is records, flows, screens and tests that pass without a model. A field is covered when its pack needs no script and no change to the engine; whatever is missing goes back into this plan.

## When each step is done

| Step | Done when |
| --- | --- |
| 1. Core | Done: the first table's step 1 problems are gone and each template with a loop or a decision has a flow test |
| 2. Any field | Done: invoices and support run with no script; a cap on a domain stops its runs and no other; 13 packs install with one command and pass their tests |
| 3. Teams and quality | A person describes a new kind of work and gets a tested flow without writing YAML; an agent looks something up in an outside service without ever seeing a secret; two models are compared on the same cases; the program runs for a week with no terminal open |
| 4. Real work | One OpenFlow feature is specified, built, reviewed and merged by its own flows with two model families, on Linux and on a Mac |
| 5. Reach | A question is answered from a phone, and a security review finds no way in without pairing |
| 6. Several people | Two people answer different questions of one run, and each answer names who gave it |
| 7. Stable | A project moves from `.board` to `.flows` with no lost history |

## Risks

- **Real models behave unlike the scripted one.** They miss the output format, wander or edit too much. Real work can start beside the other steps, as soon as there is a cap.
- **Two products in one repository.** Every OpenBoard change must be carried or dropped. The decision waits for step 6, so each step costs a little more until then.
- **Growing format.** Each key must be learned. New keys are optional, and a key no template uses is not added.
- **Automatic starts can loop or spend.** Chains stop after eight steps, and a daily cost cap pauses runs.

- **More doors to the outside.** Connections and webhooks bring other people's text into prompts and let flows write elsewhere. Writes ask a person after an interruption, secrets never reach a prompt, and validation points out a write that no person approves.

## Open decisions

1. The daily cap for real runs. It is a setting; the first ones ran under 5 dollars a day.
