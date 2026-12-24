# OpenFlow: what's next

## Where it stands

OpenFlow 0.17 covers work in any field, and agents that work as a team: conversations, roles, several proposals with a judge or a person choosing, agents that use outside services behind a gate, files and tables, knowledge, evaluation of prompts and models, rules and digests to run unattended, a flow that writes flows, and 26 packs. It works with opencode 2.6.7 and a scripted model. It has still never run with a real paid model or on a Mac.

The work goes in seven steps.

1. **Usable and flexible core (0.15, built).**
2. **Any field (0.16, built).**
3. **Teams, knowledge and quality (0.17, built):** talking with agents, roles, several proposals, agents that use outside services, files and tables, import and export, knowledge, evaluation, running unattended, and flows that write flows. The contract is in `docs/NEXT.md`, the web part in `docs/WEB-NEXT.md`.
4. **Proven on real work (0.18):** real models, macOS, and OpenFlow building its own features through its own flows. It can start as soon as a spending cap is set, beside the other steps.
5. **Away from the desk (0.19):** phone, pairing, push, a safe entry from outside.
6. **More than one person (0.20):** sign-in, who may answer what, comments.
7. **Stable (1.0):** migration from `.board`, a fixed format, a public list of packs.

## The next step in detail (0.18, proven on real work)

What building and using 0.17 left open, and how each would be built.

| Part | What | How | Needs |
| --- | --- | --- | --- |
| A. Real models | The built-in evaluations and one run of each main flow, with Claude, xAI, OpenAI and Mistral | `openflow eval` with `--max-cost`, a small evaluation for the first agent step of each pack, prompts corrected from the results | a daily cap and sign-ins |
| B. OpenFlow builds OpenFlow | One feature from idea to merge by its own flows, author and reviewer of two families | the software templates, `independent_of`, `proposals` for the design step | A |
| C. macOS | Sandbox, service, file watching, opencode sessions | the flow tests on a Mac, a LaunchAgent that is really loaded | a Mac session |
| D. Documents | PDF, Word and spreadsheet files as input; a document as output | the `file` node calls a converter named in the config (`converters: { pdf: [pdftotext, "{file}", "-"] }`), so no dependency is added; print styles are in `docs/WEB-NEXT.md` | |
| E. Mail and calendar | A message that arrives starts a flow; a draft is put in the mailbox; dates go in a calendar | recipes over MCP connections, a `poll` trigger (a read tool, a schedule and a key already seen, kept in `state`), an `.ics` address per domain | |
| F. Personal data | Records with names and addresses are kept as long as needed and no longer | `personal: true` on fields, left out of knowledge and exports unless named; `keep_for` per kind with a list to confirm before anything is deleted; `openflow records forget <id>` cleans the record, its history and the runs that hold it, and says what stays in git | |
| G. Speed | A project with every pack stays quick | flows parsed once and kept by file hash, runs older than the kept ones summed in one file | |
| H. Page | Rules and what they answered, tool calls in a step, starting an evaluation with its price, two results against each other, the settings of `GET/POST /api/flow/config` | a gesture `eval` that carries the limit the person agreed to; the rest has its routes | |
| I. Isolation | An agent with an unsandboxed shell can read `.flows/secrets.env`, and the token of another attempt running at the same time | the shell of an opencode session wrapped as scripts are, on by default when a flow has connections | |
| J. Engine | Subflows that run again make a second record; a person's data for one run is typed again in the next | an idempotency key passed to child runs; `for_each` over a table edited in the page | |
| K. Fields | Health practice administration, public services, agriculture, logistics, translation, game and film production, architecture, insurance claims | packs as before, each tried by a person of the trade before it is called ready | |

D, E, F, G, I and J do not depend on each other and can be built by separate agents, each in its own folder (`src/flow/files/convert/`, `src/flow/host/poll.ts`, `src/flow/records/privacy/`, `src/flow/def/cache.ts`, `src/flow/providers/shell.ts`, `src/flow/run/child.ts`). H belongs to the web part. A comes first as soon as a cap is set, because it decides which prompts and packs need work.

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
