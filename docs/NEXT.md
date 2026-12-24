# Step 3 of the roadmap: teams, knowledge and quality (0.17)

The contract for the parts being built. `docs/FLOWS.md` is the reference: when a part is built its section goes there, and where the two differ, FLOWS.md wins. The contract of 0.16 (any field) is in the history of this file. The web part of the plan is in `docs/WEB-NEXT.md`.

Every key is optional, a flow without it behaves as before, and a journal of 0.16 still folds. No new dependency. Everything is tested without a paid model and without the network.

## What using 0.16 showed

| Seen | Consequence | Part |
| --- | --- | --- |
| A person can only answer a question once: choose, fill in fields, write a note | No interview, no "explain this", no working on a draft together. OpenBoard has it | K |
| The same writer, reviewer and tone are described again in each flow | 60 pack prompts repeat the same rules | K |
| One attempt per agent step | No way to compare three proposals or two models | K |
| Agents reach outside services only through steps written in advance | Research and support need the agent to look things up itself | L |
| A flow reads a file by asking an agent to read it | Slow, paid, and wrong on tables | M |
| Nothing brings an existing list in, or out | Invoices, contacts and contracts are typed one by one | M |
| An agent knows only its prompt | Past answers, decisions and documents are not used | N |
| A prompt is changed on a feeling | Nothing says whether a new prompt or a cheaper model is as good | O |
| It stops when the terminal closes | Schedules, reminders and due dates need it running | Q |
| `providers` said ok for opencode 1.x, which OpenFlow can not drive, and read the catalog before opencode had filled it, so every provider looked not signed in | Fixed in 0.16.1 | done |
| Every low-risk question waits for the person | Hundreds of small approvals | Q |
| Writing a flow needs the reference at hand | People outside software will not write YAML | R |

Tried with opencode 2.6.7 and a scripted model: sessions, usage, continued sessions, permissions, refused keys, interruption and the plugin all work.

## K. Talking with agents, roles, and several proposals

**`chat` node.** A person and an agent talk until the person ends it.

```yaml
- id: interview
  type: chat
  role: analyst
  prompt: "Find out what {{ inputs.name }} needs. Ask one question at a time."
  opens: agent            # who speaks first: agent (default) or person
  output: { type: object, required: [summary], properties: { summary: { type: string } } }
  options: [ { id: done, label: This is right }, { id: drop, label: Drop it } ]
  max_turns: 40
```

- The journal has `chat_message` events (`by: agent|person`, text, usage). The node waits for the person as a `human` node does (it is listed in needs, `assignee`, `due` and `remind` apply), so a run in conversation holds no place. Each reply of the agent is an attempt: caps, retries and suspension apply.
- Gesture `say {run, node, index?, text}`. Ending is `decide` with one of `options`; when `output` is declared, the agent then writes it from the conversation, the person sees it and confirms or goes on talking. Output: `{choice, turns, ...output}` and `messages` on demand (`nodes.x.messages`).
- The agent keeps its session. When it is lost, the conversation is replayed into a new one from the journal.
- Commands: `openflow talk <run> [node]` (a prompt line in the terminal, `/done`, `/drop`, `/quit`), and `say`. In flow tests: `{ says: ["..."], choice: done, output: {...} }`.

**Roles.** `.flows/roles/<name>.md`: front matter (`title`, `model`, `fallback_models`, `skills`, `access`, `connections`, `isolation`, `env`) and the standing instructions as the body. An agent or chat node says `role: editor`; what the node says itself wins; the body goes before its `system`. A role can `extends:` one other. The run pins what it resolved to. `openflow roles` lists them with the flows that use them; packs can bring roles.

**Proposals.** On an `agent` node:

```yaml
proposals: { count: 3, models: [writer, xai/grok-4.7], pick: judge, judge: { role: editor, prompt: "Which one is clearest?" } }
```

`pick: judge` asks an agent that sees them unnamed and in a shuffled order (the shuffle is journaled); `pick: person` opens a question with one option per proposal; `pick: first_valid` takes the first that passes `check`, an expression over `output`. With `isolation: worktree` each has its own, and only the picked branch goes on. The node's output is the picked one; `nodes.x.proposals` lists `{model, output, picked, why}`. A proposal that fails is left out while one is left. All count in caps.

## L. Agents that use connections

- `connections: [notes, { name: helpdesk, tools: [search, get_*], write: ask }]` on an agent, a chat or a role. Read tools are allowed; a tool that writes is `write: refuse` (default), `ask` (the attempt waits while the person is asked in the usual way, with the exact arguments; answered `allow` or `refuse`), or `allow`.
- The host opens a gateway on loopback for the time of the attempt: one MCP server (streamable HTTP, and `openflow mcp` over stdio for clients that need a command) that lists only the granted tools, named `<connection>_<tool>`. A one-time token per attempt; secrets stay in the host. `http` connections with `tools:` declared in the config (name, method, path, arguments) are offered the same way.
- opencode sessions get them through the OpenFlow plugin, `claude` through `--mcp-config`; other command providers through a template variable `{mcp_config}`. A provider that can not take them fails validation, not the run.
- Every call is a line in the node's log and an event `tool_called` (connection, tool, arguments hash, ok). Results are cut at 100 KB, masked, and marked as text from outside. A limit on calls per attempt (default 100).

## M. Files, tables, import and export

- **`file` node**: `action: read|write|append|list|move`, `path` or `glob`, `format: text|json|yaml|csv|markdown` (guessed from the name). `read` of CSV gives a list of maps, with `columns` for names and types; Markdown gives `{front, body}`. `write` takes `content` (a template or a value), creates folders, never leaves the project or touches `.git` and `.flows/{runs,state,inbox}`, and is atomic. `move` is what an inbox needs. CSV reads quotes, `;` and tabs, and a byte order mark; `write` protects cells that begin with `=`, `+`, `-` or `@`.
- **Records in and out**: `openflow records import <file.csv|json> --kind invoice [--map "Supplier name=supplier"] [--key number] [--dry-run]` shows what would be created, changed or refused, row by row, then writes; `--key` makes it repeatable. `openflow records export [kind] [--where] [--format csv|json]`. The same over `/api/flow/records/import` in two steps, for the page.
- **`foreach` over a file**: `items: nodes.rows.output` already works with it.

## N. Knowledge

- **Sources** in the config: `knowledge: { handbook: { paths: ["docs/**/*.md"] }, answers: { kind: ticket, where: "record.status == 'solved'" }, decisions: { runs: decision-record } }`.
- **Index**: words with weights (BM25), no model and no service: text cut in passages by heading, kept in `.flows/state/knowledge/`, updated by file time and hash. Accents and case are folded; simple endings for English, French, Spanish and German. It finds words, not meanings, and says so.
- **Use**: `knowledge: [handbook, { source: answers, query: "{{ inputs.message }}", limit: 5 }]` on an agent puts the best passages in the prompt, each with its address (`docs/x.md#heading`, `TCK-12`), inside a budget of characters. A node `type: search` gives them as data. Agents that go through the gateway (L) also get a `knowledge_search` tool. `openflow search --in handbook <words>` tries it.
- Answers can be checked: the function `cited(text, passages)` lists the addresses named in a text that were not given.

## O. Evaluation

`.flows/evals/<name>.yaml`:

```yaml
version: 1
flow: ticket-triage
node: sort                 # one agent node; without it, the whole flow
models: [writer, anthropic/..., mistral/...]
prompts: [support-triage.md, support-triage-short.md]
cases:
  - inputs: { message: "I was charged twice" }
    nodes: {}              # stubs for earlier nodes, as in flow tests
    checks:
      - "output.category == 'billing'"
      - { judge: reviewer, ask: "Is the summary true to the message?" }
repeat: 2
```

- `openflow eval <name> [--models ..] [--max-cost 2]` shows the number of calls and an estimate from catalog prices, and asks before it starts. Spending caps apply. The result is a table by model and prompt: checks passed, cost, time, and the cases that differ. Results are kept in `.flows/evals/results/` as JSON, so two dates can be compared, and `openflow eval compare`.
- `openflow eval add <run> <node>` turns a real run into a case: its input and what a person corrected.
- `GET /api/flow/evals`, `/api/flow/evals/:name`.

## Q. Running unattended

- `openflow service install|status|remove`: a systemd user unit on Linux, a LaunchAgent on macOS, written after showing the file. Logs to `.flows/state/service.log`, rotated.
- **Digest**: `notify: [{ on: [digest], at: "08:00", command|url }]`: what waits, what is late, what failed, what was spent since the last one. Nothing is sent when there is nothing to say. `quiet: "22:00-07:00"` holds the rest until morning.
- **Rules that answer**: `.flows/rules.yaml`: `- { flow: invoice-intake, node: approve, when: "nodes.read.output.amount < 50 && inputs.known", choose: approve, max_per_day: 20 }`. Every such answer is journaled `by: rule`, listed in the digest and by `openflow rules log`, and can be undone where a flow allows. A rule can not answer a question that leads to a merge, a payment-like write or a message outside unless it says `allow_writes: true`; `validate` names these.
- `openflow backup [file]` and `restore`: `.flows/` without caches and secrets, checked by the journal hashes. `openflow repair <run>` cuts a damaged journal at the last good event, keeping the rest beside it.
- `openflow domain <name>` also finds a domain by its title or its pack. `openflow add` without a terminal says first that nothing is written.

## R. Flows that write flows, and more fields (second wave)

- Pack `flow-maker`: describe the work in your own words; an agent asks what is missing (`chat`), proposes the steps in plain words, writes the flow, its kinds and tests, then loops on `validate` and `test` until they pass; a person sees the graph and accepts. Writes go to a worktree. A skill `openflow-authoring` is the reference cut to what a model needs, kept true by a test.
- Twelve more packs: marketing, e-commerce, procurement, security and compliance, grants and nonprofit, property, journalism, laboratory, community, manufacturing quality, hospitality and travel, household. The rules are those of `docs/PACKS.md`.
- The packs of 0.16 use roles, `file`, `knowledge` and `chat` where they remove a workaround.

## Who builds what

| Part | Branch | Own folders | Shared files touched |
| --- | --- | --- | --- |
| K | `next-talk` | `src/flow/talk/`, `src/flow/roles/`, `run/proposals/` | `types/{nodes,runtime}.ts`, `def/nodes.ts`, `run/*`, `testing/*` |
| L | `next-gateway` | `src/flow/gateway/`, `cli/mcp/` | `types/nodes.ts`, `run/exec/agent.ts`, `providers/*`, `plugin.ts` |
| M, N | `next-data` | `src/flow/files/`, `src/flow/knowledge/`, `records/transfer/` | `types/{nodes,project}.ts`, `def/nodes.ts`, `run/launch.ts` |
| O | `next-eval` | `src/flow/evals/`, `cli/evals/` | `testing/run.ts` |
| Q | `next-ops` | `src/flow/ops/`, `src/flow/rules/`, `cli/ops/` | `host/*`, `catalog/*`, `cli/doctor.ts` |
| R | `next-packs` | `templates/packs/` | none |
| Web | `web-next` | `apps/openflow/`, `src/flow/screens/`, record history and figures | `types/project.ts`, `web/contract.ts` |

K and L share `run/exec/agent.ts`: K takes the prompt and the choice of what runs, L what the provider is given. M, N and K add node types: each adds its own line in `def/nodes.ts` and `run/launch.ts`.
