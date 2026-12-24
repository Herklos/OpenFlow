# OpenFlow: what's next

## Where it stands

OpenFlow 0.15 is usable from the command line, groups flows in domains with screens, and tests flows without a model. It has never run with a real model or on a Mac. It is also still shaped by software work: used for invoices and customer support, it lacks dates, sums, outside services and a place to keep things between runs.

The work goes in six steps.

1. **Usable and flexible core (0.15, built).**
2. **Any field (0.16, being built):** connections to outside services, records, dates and calculations, better retries, every opencode provider, daily spending caps at each level. The contract is in `docs/NEXT.md`.
3. **Packs (0.17):** ready-made flows for 14 fields, installed with one command.
4. **Proven on real work (0.18):** real models, macOS, and OpenFlow building its own features through its own flows. It can start as soon as a spending cap is set, beside the other steps.
5. **Away from the desk (0.19):** phone, pairing, push, a safe entry from outside.
6. **Stable (1.0):** migration from `.board`, backup and repair, a fixed format.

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

Then it was used outside software, for invoices and for customer support.

| Problem | Effect | Fix (part of `docs/NEXT.md`) |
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

Fourteen fields are planned as packs: software, product, content, support, sales, finance, people, research, operations, data, legal, education, events and personal. Each pack is records, flows, screens and tests that pass without a model. The list of flows is in part J of `docs/NEXT.md`. A field is covered when its pack needs no script and no change to the engine; whatever is missing goes back into this plan.

## When each step is done

| Step | Done when |
| --- | --- |
| 1. Core | Done: the first table's step 1 problems are gone and each template with a loop or a decision has a flow test |
| 2. Any field | The invoice and support projects run with no script; a cap set on a domain stops its runs and no other; the four first providers show their models and what sign-in is missing |
| 3. Packs | Each of the 14 packs installs in an empty project with one command and its tests pass |
| 4. Real work | One OpenFlow feature is specified, built, reviewed and merged by its own flows with two model families, on Linux and on a Mac |
| 5. Reach | A question is answered from a phone, and a security review finds no way in without pairing |
| 6. Stable | A project moves from `.board` to `.flows` with no lost history |

## Risks

- **Real models behave unlike the scripted one.** They miss the output format, wander or edit too much. Real work can start beside the other steps, as soon as there is a cap.
- **Two products in one repository.** Every OpenBoard change must be carried or dropped. The decision waits for step 6, so each step costs a little more until then.
- **Growing format.** Each key must be learned. New keys are optional, and a key no template uses is not added.
- **Automatic starts can loop or spend.** Chains stop after eight steps, and a daily cost cap pauses runs.

- **More doors to the outside.** Connections and webhooks bring other people's text into prompts and let flows write elsewhere. Writes ask a person after an interruption, secrets never reach a prompt, and validation points out a write that no person approves.

## Open decisions

1. The first daily cap for real runs. It is a setting now; the amount is still open, and nothing paid runs before it.
