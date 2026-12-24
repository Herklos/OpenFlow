# Step 2 of the roadmap: any field (0.16)

The contract for the parts being built. `docs/FLOWS.md` is the reference; when a part is built its section goes there, and where the two differ, FLOWS.md wins. The first step's contract is in the history of this file (0.15.0). Shapes are in `src/flow/types.ts`.

Every key is optional and a flow without it behaves as before. A journal written by 0.15 must still fold. No new dependency. Everything is tested without a paid model and without the network (servers are started on loopback by the tests).

The aim: a flow for invoices, support, content, hiring or research needs no script for the common things: read or write an outside service, keep a list of things, know about dates, ask the right person in time.

## F. Connections, secrets, `http` and `tool` nodes

```yaml
# .flows/config.yaml
secrets:
  helpdesk: { env: HELPDESK_TOKEN }
connections:
  helpdesk: { type: http, base_url: "https://help.example.com/api", headers: { authorization: "Bearer ${{ secret.helpdesk }}" } }
  notes: { type: mcp, url: "https://notes.example.com/mcp", headers: { authorization: "Bearer ${{ secret.notes }}" } }
  files: { type: mcp, command: [npx, some-mcp-server], env: { TOKEN: "${{ secret.files }}" }, sandbox: true }
```

```yaml
- { id: tickets, type: http, connection: helpdesk, method: GET, url: /tickets, query: { status: open } }
- { id: reply, type: tool, connection: notes, tool: create_page, arguments: { title: "${{ nodes.draft.output.title }}" }, effect: write }
```

- **Secrets.** A value comes from the environment, else from `.flows/secrets.env` (`NAME=value` lines, mode 0600, in the `.gitignore` `init` writes). `secret.<name>` is readable only in `connections.*.headers`, `connections.*.env`, `http` headers and query. Anywhere else it is a validation error. The journal and the prompts never hold a value; a value that comes back in a log, an output or an error is replaced by `***` before it is written (also when it is JSON-escaped or base64-encoded). Values under 6 characters are refused, because masking them would damage normal text. `openflow connections` names what is missing and where to set it, and never prints a value.
- **`http`.** `url` is absolute, or a path under the connection's `base_url`; with a connection the final address must stay on that origin and headers never follow a redirect to another origin. JSON bodies are encoded; `output` is `{status, headers, body}`, `body` checked against `output` when given. `output_as: file` saves the body as an artifact. 2xx is a success unless `ok_status` says otherwise; 408, 425, 429 and 5xx are retryable and `retry-after` is honoured up to 5 minutes. A body over 5 MB fails with `too_large`. Proxies from the environment are respected as the rest of the code does.
- **`tool`.** Calls one tool of an MCP server. `arguments` keep their types. The output is `structuredContent` when there is one, else the parsed JSON of a single text item, else `{text}`; `isError` fails the node with `tool_failed`. `effect` defaults to what the server's `readOnlyHint` says when known, else `write`.
- **Writes are treated with care.** `POST`, `PUT`, `PATCH`, `DELETE` and tools with `effect: write` default to `on_interrupt: ask` and to no retry after the request was sent. `validate` warns when a write has no `human` node before it on some path.
- **MCP client**, by hand in `src/flow/connect/mcp/`: transports stdio (newline-delimited JSON) and streamable HTTP. It speaks revision `2026-07-28` first: no `initialize`; each request carries `_meta` with `io.modelcontextprotocol/protocolVersion`, `clientInfo`, `clientCapabilities`; HTTP sends `MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name`, and `Mcp-Param-*` for arguments marked `x-mcp-header` (a value that is not a plain header value is sent as `=?base64?...?=`), with `accept: application/json, text/event-stream`. A result with `resultType: input_required` fails with `input_required`, naming what was asked. It falls back to the `initialize` handshake of 2025-11-25 and earlier (with `Mcp-Session-Id`) when a stdio server does not answer `server/discover` or refuses it, or on HTTP 400/404/405 whose body is not a JSON-RPC error of the new revision (-32020, -32021, -32022). It never falls back on 401, 403 or 5xx.
- **Commands:** `openflow connections` lists each with its state; `connections test [name]` reaches it; `connections tools <name> [--json]` lists tools with their arguments; `call <connection> <tool> [name=value ...]` tries a read, and asks for `--write` when the tool may write. Agents can be given a connection: `connections: [notes]` is later work and is not in this step.

## G. Records

Things that outlive a run: a ticket, an invoice, a candidate, an article, a decision.

```yaml
# .flows/kinds/invoice.yaml
version: 1
title: Invoices
prefix: INV
statuses: [ { id: received }, { id: approved }, { id: paid, done: true }, { id: refused, done: true } ]
fields:
  supplier: { type: string, required: true }
  amount: { type: number }
  due: { type: string }
  order: { type: link, kind: order }
```

```yaml
- { id: save, type: record, action: create, kind: invoice, fields: { title: "${{ item.supplier }}", amount: "${{ item.amount }}" } }
- { id: late, type: record, action: find, kind: invoice, where: "record.status == 'approved' && record.due < today()", sort: due, limit: 50 }
```

- A record is `.flows/records/<kind>/<id>.md`: front matter with `title`, `status`, `created_at`, `updated_at`, `updated_by` and `fields`, then the body in Markdown. It is in git. Ids are `INV-1`, `INV-2`: the next free number, taken under the host lock. Written to a temporary file and renamed.
- Only the host writes: through the node, or through the gesture `record` from a command or the web page. `base` is the hash the person saw; a different one on disk is refused with `conflict` and nothing is written. An agent that edits a record file by hand is caught by the next read when the file no longer fits its kind: it is listed as a problem, never repaired in silence.
- `create` is idempotent for one attempt (run, node, index and visit are kept in the file's `source`), so a node that runs again after a crash returns the same record. `update` merges `fields`; `status` and `title` are keys of `fields` too. `get` and `delete` need `id`; `get` on a missing record gives `null`. `find` gives an array, at most `limit` (default 100).
- `where` sees `record.{id,title,status,body,created_at,updated_at}` and its fields. Links are checked: the target must exist. `openflow records check` reports broken links.
- Commands: `records [kind]` (`--where`, `--sort`, `--json`), `record <id>`, `record new <kind> name=value`, `record set <id> name=value [--status s]`, `record delete <id>`, `kinds`. `search <words>` looks through records and run titles.
- Web: `GET /api/flow/kinds`, `GET /api/flow/records?kind=&where=&q=`, `GET /api/flow/records/:id` (with what links to it and the runs that wrote it), and the gesture. The screen `records` resolves to rows plus the kind, for the views board, table, calendar and tree. Moving a card is the `record` gesture with a new `status`.
- Triggers on a record change are later work; until then a schedule with `find` and `for_each.once` does it.

## H. Time, expressions, waiting and new triggers

- **Functions** in expressions: `sum min max avg round abs`, `pluck(list, key)`, `where(list, key, value)`, `unique`, `sort_by(list, key)`, `group_by(list, key)`, `range(n)`, `concat`, `merge`, `keys`, `values`, `slice`, `split`, `replace`, `trim`, `slug`, `number`, `today() now() date(x) add_days(d, n) days_between(a, b) format_date(d, pattern)`. All are total or fail with a message naming the function; none loops without a bound (lists over 10,000 items are refused). `now()` and `today()` are read once per node start, kept in the journal event, so a replay gives the same value. Dates are local to the host.
- **`state`**: `save: [last_seen]` on a `set` node keeps those keys for later runs of the flow in `.flows/state/flows/<flow>.json`, read as `state.last_seen` (null when unset). It is written when the node succeeds and read when a run starts, then pinned in the run.
- **`for_each.once`**: an expression over `item`. An item whose value this flow already finished in an earlier run is left out, so a schedule that polls a list handles each entry one time. Kept in the same state file, up to 5,000 values, oldest dropped. Only items that succeeded count.
- **`wait.until`**: a template giving a date or a datetime. A past time goes on at once.
- **`human`**: `assignee` (a template, shown and sent in notifications), `due` and `remind` (a duration such as `2d`, or a template giving a date), `on_due: <option>` taken by itself when `due` passes. Without `on_due` the request stays open and is shown as late. A reminder is one more `needs` notification with `reminder: true`. An option whose edge leads to a write or a merge can not be `on_due`: validation refuses it.
- **`files` trigger**: `{ type: files, paths: [inbox/**], on: added }`, one run per new (or changed) file once its size is stable for 2 seconds; `inputs` see `file.{path,name}`. The first sight only records what is there.
- **`webhook` trigger**: `POST /hook/<flow>` on the loopback server. The caller sends `x-openflow-signature: sha256=<hmac of the body>` with the named secret, or the same secret as `authorization: Bearer`. Compared in constant time; 1 MB at most; JSON only. A repeated `x-openflow-delivery` id does not start a second run. `inputs` see `request.{body,query}`. Reaching it from outside needs a tunnel, which stays step 4.

## I. Resilience and artifacts

- `retry` of a node with `for_each` keeps the items that succeeded and runs the rest: from the command, the web page, and `retry:` on the node. `retry --all` runs everything again. The journal says which outputs were kept.
- A `for_each` node can go on past failed items: `on_error: continue` with `allow_failed: true` succeeds with `null` in their places and `nodes.x.failed` listing `{index, error}`.
- `idle_timeout: 10m` on `agent` and `script`: no output for this long ends the attempt with `idle`, retryable.
- `artifacts: ["out/*.pdf"]`: files copied into `runs/<id>/files/<node>/`, at most 20 MB each and 100 MB per run, links not followed. `nodes.x.artifacts` lists them. `GET /api/flow/runs/:id/files/...` serves them with `content-disposition: attachment` unless the type is an image, plain text or PDF; HTML and SVG are never shown inline. `openflow files <run> [--copy dir]`.
- A provider that needs a sign-in, or fails three times in a row with an account or quota error, is suspended: runs that need it pause with one shared question instead of failing one by one, and fallback models of other providers are used first. `openflow providers` shows it and `providers resume <id>` lifts it; it is also lifted when a check passes.
- `status`, `log` and `needs` point to the failed item (`log <run> <node> --index 3`).

## P. Providers and spending caps

**Providers.** OpenFlow runs opencode, so every provider opencode supports works with `provider/model`. Reuse OpenBoard's code (`src/models.ts`, `src/auth-check.ts`, `src/login.ts`, `src/fallback/providers.ts`, `familyOf`): do not copy it.

- `openflow providers` lists what this machine's opencode offers: each provider, signed in or not, its models, whether prices are known, and the exact next step when a sign-in is missing (`opencode auth login`, or the environment variable). It never reads a key out loud. `openflow providers check [id]` asks the provider whether the key works, with a request that costs nothing.
- `openflow models [provider] [--json]` lists models with price and context size. An unknown model in a flow is a validation warning with the nearest name, only when a catalog could be read.
- `init --models claude|xai|openai|mistral|mixed` writes `models:` for `builder`, `reviewer` and `writer` from what the catalog offers. `mixed` puts the builder and the reviewer in different families. With nothing signed in, it writes the block commented out.
- Families (who may review whom) cover the makers opencode offers; a gateway such as OpenRouter or Bedrock takes the family of the model behind it.

**Spending caps.** A daily cap is a setting at every level, and the lowest that is reached wins.

| Level | Where | Counts |
| --- | --- | --- |
| Everything | `limits.day_cost_usd` in `.flows/config.yaml` | every run |
| A provider | `limits.day_cost_by_provider.<id>` | attempts on that provider |
| A domain | `budget.day_cost_usd` in the domain's file | runs of its flows, and what they call |
| A flow | `budget.day_cost_usd` in the flow's file | runs of the flow, and what it calls |

- A flow in two domains counts in both. A subflow counts in its own flow, its caller and their domains, once at each level. The day starts at local midnight.
- The value on disk now is used, not the one a run started with, so a change applies at once to runs under way.
- Checked before each agent attempt, together with the number of attempts already running: with a known average cost for that node, an attempt that would go over waits for the running ones. Over the cap, the run pauses with reason `budget` and says which cap. At midnight, runs paused by a daily cap go on by themselves; resuming by hand grants the same amount once more, for that run's level only.
- An attempt whose model has no known price counts as unknown, and is said so wherever a total is shown. `limits.unpriced: ask|allow` (default `ask`): under a cap, a model with no price asks a person before its first attempt of the day.
- `openflow limits` shows every level with what was spent today and what is left. `openflow limits set 5 [--domain d | --flow f | --provider p]` and `limits off ...` edit the file and keep its comments. `doctor` and `up` warn when no cap covers a paid provider.
- Web: `GET /api/flow/limits` gives the same table; `PUT /api/flow/limits` takes `{level, name, day_cost_usd|null, base}`.

## J. Packs for many fields (second wave)

A pack is a folder: `pack.yaml` (name, version, title, needs), and any of `flows/ domains/ kinds/ prompts/ skills/ scripts/ tests/`. `openflow add <folder|git address|built-in name>` shows what it will write and which connections, secrets, scripts and models it needs, then copies; `.flows/packs.lock` keeps the hash of each file, so `packs update` replaces what you did not change and shows a conflict for what you did. `packs remove` leaves changed files. Nothing in a pack runs at install.

Built-in packs, each with its domain, records, flows and tests that pass without a model:

| Pack | Records | Flows |
| --- | --- | --- |
| software (today's templates) | task, bug, release | build, fix, review, release, incident |
| product | idea, brief, feedback | triage feedback, write a brief, plan a quarter |
| content | article, asset | idea to published article, translate, refresh old pages, newsletter |
| support | ticket, answer | triage, draft a reply, escalate, turn answers into help pages |
| sales | lead, deal | qualify a lead, prepare a call, follow up, write a proposal |
| finance | invoice, supplier | check and approve invoices, chase late payers, monthly summary |
| people | candidate, role | screen applications, plan interviews, onboard, collect feedback |
| research | question, source | literature review with checked sources, compare options, watch a subject |
| operations | asset, change, incident | change approval, on-call report, access review, vendor review |
| data | dataset, check | clean a file, check quality, weekly report, answer a question from a table |
| legal | contract, obligation | review a contract against a list, track dates, policy update |
| education | course, lesson | plan a course, write exercises, mark with a rubric |
| events | event, task | plan, invite and follow up, debrief |
| personal | goal, note | weekly review, plan a trip, sort notes, compare purchases |

Fields where a mistake hurts people (hiring, law, money, health) keep a person on each decision, and their flows say so in the description.

## Who builds what

| Part | Branch | Own folders | Shared files touched |
| --- | --- | --- | --- |
| F | `next-connect` | `src/flow/connect/`, `run/exec/{http,tool}.ts`, `cli/connect/` | `def/config.ts`, `def/nodes.ts`, `run/launch.ts` |
| G | `next-records` | `src/flow/records/`, `run/exec/record.ts`, `cli/records/`, `screens/records.ts` | `def/load.ts`, `def/nodes.ts`, `run/gestures.ts`, `host/inbox.ts` |
| H | `next-time` | `def/functions/`, `host/triggers/`, `run/state/` | `def/expr-eval.ts`, `def/nodes.ts`, `run/exec/{wait,human}` |
| I | `next-resilience` | `run/items/`, `run/artifacts/`, `run/suspend/` | `run/launch.ts`, `run/scheduler.ts`, `cli/runs.ts` |
| P | `next-providers` | `src/flow/catalog/`, `src/flow/limits/`, `cli/providers/` | `run/budget.ts`, `def/config.ts`, `cli/init.ts` |
| Web | `web-next` | `apps/openflow/`, `src/flow/screens/`, domain editing, input `title` and `format` | `types.ts`, `web/contract.ts` |

`format` on inputs, person fields, record fields and outputs (`multiline`, `markdown`, `date`, `datetime`, `email`, `url`, `money`, `percent`, `list`, `image`, `file`) is built on `web-next`: it decides how a value is entered and shown, and is checked when a run starts.
