# OpenFlow: what's next

## Where it stands

OpenFlow 0.18 covers work in any field, and agents that work as a team. New in 0.18: it reads and writes documents, gives pictures and scans to agents, starts work when mail arrives, puts dates in a calendar, and keeps, finds and forgets personal data. There are 34 packs. It works with opencode 2.6.7 and a scripted model. It has still never run with a real model, nor on macOS: that is the first thing to do once a daily cap is set and a provider is signed in.

The work goes in seven steps.

1. **Usable and flexible core (0.15, built).**
2. **Any field (0.16, built).**
3. **Teams, knowledge and quality (0.17, built).**
4. **Proven on real work (0.18):** documents, messages and personal data are built. Real models, macOS, and OpenFlow building its own features through its own flows wait for a cap and sign-ins (A, B and C below).
5. **Away from the desk (0.19):** phone, pairing, push, a safe entry from outside.
6. **More than one person (0.20):** sign-in, who may answer what, comments.
7. **Stable (1.0):** migration from `.board`, a fixed format, a public list of packs.

## The next step in detail

Each part is one brief for one agent, in its own worktree, with the files it may change. The contract is written in `docs/NEXT.md` before any of them starts.

| Part | What | How | Needs |
| --- | --- | --- | --- |
| A. Real models | The built-in evaluations and one run of each main flow, with Claude, xAI, OpenAI and Mistral | `openflow eval` with `--max-cost`, a small evaluation for the first agent step of each pack, prompts corrected from the results | a daily cap and sign-ins |
| B. OpenFlow builds OpenFlow | One feature from idea to merge by its own flows, author and reviewer of two families | the software templates, `independent_of`, `proposals` for the design step | A |
| C. macOS | Sandbox, service, file watching, opencode sessions, converters | the flow tests on a Mac, a LaunchAgent that is really loaded, `pdftotext` and `pandoc` found where Homebrew puts them | a Mac session |
| D. See what is decided | A question that names a photo, a scan or a letter shows it beside the answer | `show: [path]` on a `human` node; the page serves only files that the run read or made, by run and index, never by path; pictures and PDF in the page, others as a download | |
| E. Scans | A scan is read without a model that sees pictures | a converter for pictures (`converters: { image: [tesseract, "{file}", "-"] }`), and scanned PDF pages turned into pictures first; what was read this way is marked, so that a flow can ask a person to check | |
| F. Files to Claude directly | A PDF or a picture reaches the Claude provider that does not go through opencode | its input as a stream of messages instead of text; until then `attach` works through opencode, and `unsupported: skip` names what was left out | A to check it |
| G. Limits on numbers | Stock that goes below zero, a budget that is passed | `min` and `max` on a number field, checked by `add`, `set` and import; a refused change names the record and goes to `on: failure` | |
| H. Things that repeat | Rent, visits, spraying, maintenance and classes are entered once | `repeat: monthly` with an end on a kind, computed when read and never stored; the calendar page and the calendar address show each date; a schedule can start a run per date | |
| I. Times and places | Shifts, viewings and deliveries go wrong across time zones | `timezone` per domain, times shown with their zone when it is not the reader's, opening hours used by `due` | |
| J. A person across records | One customer is typed again in a ticket, a lease and an invoice | a `contact` kind shared by packs, link fields to it, `records merge <id> <id>` for doubles with the plan shown first, forget by contact | |
| K. Phone | A question is answered from a phone (0.19) | pairing with a code shown on the desk, one key per device that can be taken back, push without content, reachable only through a tunnel that the user chooses; a safety review before it is on by default | the threat model |
| L. Fields | Restaurants, clubs and associations, schools' administration, energy and buildings, vehicles and garages, libraries and archives, veterinary practices, religious and cultural places | packs as before, each with records, flows, screens and tests | |

Order: A first as soon as it can, because it decides which prompts and packs need work. D, E, G, H, I and J do not depend on each other: three agents take D with E, G with J, and H with I. L comes after them, so that new packs use what they add. K is a step of its own.

### How D, G and J would be built

- **D.** The engine resolves `show` when the question is asked and writes the list in the event with the hash of each file, so the page can say that a file changed since. Route `GET /api/flow/runs/:id/shown/:node/:n`, with a fixed type list, `nosniff` and no script. Test: a path outside the project, a link that leaves it, a file replaced after the question.
- **G.** The check is where the record is written, under its lock, so that two runs at once can not both pass. `add` gives the new number as output. Test: two runs that each take 3 from 5.
- **J.** Fields copied from a contact stay in old records as they were: an invoice keeps the address it was sent to. `forget` on a contact follows the links and lists what it takes, with the plan that 0.18 already shows.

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

A third time in 0.18, with real files: an invoice as PDF in a mail, a repair with a photo, a customer who asks to be forgotten. Fixed in 0.18, except the last.

| Problem | Effect | Fix |
| --- | --- | --- |
| A machine with no converter fails on the first PDF | The flow needs a second path around each document | An empty text marked as scanned, with the reason |
| A file the model can not take fails the whole run | One Word file in a mail stops an intake | `unsupported: skip` names it and goes on |
| A record whose title is a common word matches everything | Forgetting one person would empty unrelated runs | Weak matches are only listed |
| Forget refuses while runs are unfinished | The runs are looked up and cancelled by hand | `--cancel`, with the runs named first |
| A question names a photo and does not show it | The person looks for the file | Part D above |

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
| Tests on macOS and Linux on every change | 4 |
| Phone pairing and push, reusing OpenBoard's | 5 |
| Desktop app | 5 |
| Flow packs: install, update and remove a domain with its flows, skills and tests | 3 |
| `openflow import-board`: records and history from `.board` | 6 |
| Backup, restore and journal repair | 6 |
| Decision on keeping or removing the `openboard` command | 6 |

## Fields to cover

Built: software (the templates), product, content, support, sales, finance, people, research, operations, data, legal, education, events and personal. Next: marketing, e-commerce, procurement, security and compliance, grants and nonprofit, property, journalism, laboratory, community, manufacturing quality, hospitality and travel, household. Each pack is records, flows, screens and tests that pass without a model. A field is covered when its pack needs no script and no change to the engine; whatever is missing goes back into this plan.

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

1. The first daily cap for real runs. It is a setting now; the amount is still open, and nothing paid runs before it.
