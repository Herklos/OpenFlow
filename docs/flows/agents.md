# Agents and models

Roles, conversations and proposals, what an agent may see and do, who may review whom, providers and models. Part of the [reference](../FLOWS.md).

## Roles

A role says once who an agent is, for every step that needs one: `.flows/roles/<name>.md`, settings between two `---` lines, then the standing instructions.

```markdown
---
title: Editor
extends: writer            # one other role; this one wins, and its text comes first
model: writer
skills: [draft]
access: read
---
Cut what is not needed. Keep the author's words.
```

```yaml
- { id: edit, type: agent, role: editor, prompt: "Edit {{ nodes.draft.output.text }}" }
```

The keys are `title`, `extends`, `model`, `fallback_models`, `skills`, `access`, `connections`, `isolation` and `env`. An agent or chat node names a role with `role:` (also under `defaults`). What the node says wins over the role, and the role over `defaults`; `env` is joined name by name, and a node with a `model` of its own does not take the role's `fallback_models`. A chat takes no `isolation`, and neither does a node with `worktree_of`. The body goes before the node's `system`, as written: it is not a template. A run pins what the role said with its definition, so editing a role changes no run in progress.

`validate` reports an unknown role (with the nearest name), roles that extend each other in a circle, and a skill or connection a role names that is not there; a model name that is not one is a warning. `openflow roles` lists the roles and the steps that use them, `openflow roles <name>` shows one. `GET /api/flow/roles` gives `{roles: [{name, title, model?, skills, connections, used_by: [{flow, node}], problems}]}`. A pack can bring roles; before it is added it says which connections they hand out.

## Conversations: the `chat` node

A person and an agent talk until the person ends it.

```yaml
- id: interview
  type: chat
  prompt: "Find out what {{ inputs.name }} needs. Ask one question at a time."
  opens: agent            # who speaks first: agent (default) or person
  output: { type: object, required: [summary], properties: { summary: { type: string } } }
  options: [ { id: done, label: This is right }, { id: drop, label: Drop it } ]   # default: done
  max_turns: 40
```

`prompt` is the instructions of the agent, not a message to the person. The node also takes what an agent node does to choose and run a model (`provider`, `model`, `fallback_models`, `agent`, `system`, `skills`, `env`, `access`, `worktree_of`, `retry`, `timeout` and `idle_timeout` per reply, `for_each`), and `assignee`, `due` and `remind` of a human node, counted from the first question. It has no `on_due`, `independent_of` or `isolation`, and its options take no `when`, `requires` or `approvals`.

- While it is the person's turn the node waits like a `human` node: it is listed in `needs`, its question is the agent's last reply, and the run holds no place. A notification goes out for the first turn, for a failed turn, for a result to confirm and for the reminder, not for every reply.
- The person answers with `say`, or ends with one of `options` (`decide`). What is said while the agent replies is kept and answered in the next turn, all of it at once. An option can not be chosen while the agent is at work.
- With `output`, the agent writes it from the conversation after the choice. The person sees it and confirms with a choice, or says what to change and the talk goes on.
- The node's output is `{choice, turns, ...output}`; `turns` counts the agent's replies. `nodes.<id>.messages` is the conversation as `{by, text, at}` (one list per item under `for_each`). A loop that starts the node again starts a new conversation.
- Each reply is an attempt: caps, budgets, suspended providers, retries and interruption apply as for an agent node. A turn that still fails after its retries does not fail the run: the error is shown, and `say` or `retry <run>` tries again.
- After `max_turns` replies nothing more can be said and the person chooses. A result can still be put right: what is said about it has it written again, for the same choice.
- `openflow talk <run> [node]` on a conversation that has ended prints what both sides said.
- The provider's session is continued and told the new messages only. When it can not be continued (lost, or a command without `{session}`), the whole conversation is replayed into a new one from the journal. What a person writes is never read as a template.
- A chat in a subflow is answered from the parent run, as its questions are; an item of a fan-out is named by `--index`.
- A chat takes `connections`, `max_tool_calls` and `knowledge` as an agent node does. A write that is asked for in the middle of a reply is its own question; what is said meanwhile waits for the next turn.
- `GET /api/flow/runs/:run/nodes/:node/messages?index=` gives `{messages: [{n, by, who?, at, text}], turn: agent|person, turns, max_turns, draft?}`.

## Proposals

Several attempts at one `agent` step, of which one goes on.

```yaml
- id: title
  type: agent
  prompt: "Propose a title for {{ inputs.text }}"
  proposals:
    count: 3                       # 2 to 8; left out, one per model
    models: [writer, xai/grok-4.7] # taken in turn; left out, the node's model
    pick: judge                    # judge, person or first_valid
    judge: { role: editor, prompt: "Which one is clearest?" }
```

- `judge`: an agent sees the proposals as `Proposal A`, `B`, ..., in an order drawn for the run and with no model named, and answers which and why. `judge` takes `role`, `model`, `fallback_models`, `system`, `prompt` and `skills`.
- `person`: a question with one option per proposal (`decide <run> <node> B`, the note is the reason).
- `first_valid`: the first, by letter, that passes `check`, an expression over `output`. The node fails when none does.
- The node's output is the picked one. `nodes.<id>.proposals` lists `{id, model, output, picked, why}`. `status` shows them, and `log <run> <node> --index <n>` what one of them did.
- When all that are left give the same output, the first is taken without asking anyone, and `why` says so (not with `isolation: worktree`, where what was changed can differ).
- In the question a person reads each proposal under its own heading, a line per field.
- A proposal that fails after its `retry` is left out; with one left nothing is asked, with none the node fails.
- Each proposal and the judge is an attempt of its own: they count against `concurrency`, caps and budgets, and after a restart only those not done are made again.
- With `isolation: worktree` each works in its own, the judge or person also sees what each changed, and the worktrees and branches of those not picked are deleted. When a loop sends the node round again, the new proposals start from the picked branch as committed.
- Without `isolation: worktree` they share one folder: use it for proposals that answer, not for ones that change files.
- Not with `for_each`, `session: continue` or a connection with `write: allow`.
- `GET /api/flow/runs/:run/nodes/:node/proposals` gives `{proposals: [{id, output?, model?, picked?, why?, error?}]}`; `model` is left out until one is picked.

## Providers and models

OpenFlow runs opencode, so every provider opencode supports works as `provider/model`. What this machine offers is asked from `opencode serve` (no model is called) and kept, without any key, in `.flows/state/catalog.json`; prices and context sizes come from it.

- `openflow providers` lists the providers in `config.yaml` with their problems, then what opencode offers: signed in or not, how many models, whether prices are known, and the next step (`opencode auth login <id>`, or the environment variable). `--all` shows every provider.
- `openflow providers check [id]` asks the provider whether the key works, by listing its models, which costs nothing. A sign-in that opencode holds without a readable key (OAuth) is reported as not checked.
- `openflow models [provider] [--json]`: each model with its price per million tokens and context size.
- A model in a flow that opencode does not offer is a validation warning with the nearest name. Only providers whose models the catalog lists are judged, and nothing is said without a catalog.
- `openflow init --models claude|xai|openai|mistral|mixed` writes `models:` for `builder`, `reviewer` and `writer` from the newest priced, tool-capable models offered; `mixed` gives builder and reviewer different families. With one maker signed in (or asked for), they are its two best models, `independence: model` is set, and it says what that means and how to go back; with one model only it says what is missing. The free models opencode offers with no sign-in do not count as a second maker. When nothing can be chosen, a new config gets the block commented out. `--provider claude` writes `sonnet` and `opus` with `independence: model`.
- `openflow models pick [claude|xai|openai|mistral|mixed]` (default `mixed`) does the same choosing in a project that exists, and changes only the three names and, with one maker, `independence`.
- Families (who may review whom, `independent_of`; see [Who may review whom](#who-may-review-whom)) are those of `families:` in the config, then the known makers; a gateway such as OpenRouter or Bedrock takes the family of the model behind it.

### Suspended providers

A sign-in error, or three account or quota errors in a row (across runs), suspends the model's provider; the state is kept in `.flows/state/suspended.json`. Its models are passed over for the `fallback_models` of other providers. A node left with none does not fail: the run pauses with reason `provider` and the attempt does not count. All runs waiting for a provider share one question: one `needs` notification, and one entry in `openflow needs`. `openflow providers` shows the suspension; `openflow providers resume <id>` lifts it, as does a `providers check` that finds the key valid, and every run that waited goes on (with no host, at the next one). A run you paused stays paused.

### Attached files

`attach: ["{{ inputs.photo }}", "{{ nodes.scan.artifacts }}"]` on an agent, a `chat` node and a proposals `judge` sends files with the prompt. An entry is a path in the project (or the node's worktree), under the rules of `file` nodes, a file the run or a run that called it keeps (an artifact or a saved mail attachment, as the value or its `path`), or a list of them; an empty one is skipped. At most 10 files and 20 MB. The prompt names them and says that what they hold is data. A continued session is not sent them again.

- opencode takes pictures, PDFs and text files, sent as `data:` addresses (an attached server may be on another machine or in a sandbox that cannot read the project). It would drop any other file without a word, so that fails with `invalid_attachment`. A model that opencode lists without picture or PDF input is skipped for a fallback, else the node fails with `no_image_input` or `no_pdf_input`, before any call.
- `attach: { files: [...], unsupported: skip }` leaves out, instead of failing, what the provider or the model can not take (pictures, PDFs, other kinds, or everything for a command without `{files}`); the prompt and the node's log name what was left out. A docx or odt goes in as its text when a converter reads it. A missing file and the limits still fail.
- A command provider needs `{files}` in its command: one argument per file, with the flag before it repeated (`--image, "{files}"`). Without it `validate` fails. The `claude` command has no option for a local file (checked with 2.1: `--file` takes ids of files uploaded before), so the provider `init` writes has no `{files}`, and `validate` says so.
- A flow test does not need the files.

### Thinking effort

`effort: low` on an agent node says how long its model may think. The levels are the ones opencode lists for the model (for Grok 4.7 `low`, `medium`, `high`, `xhigh`); a level that the model does not have fails the node before any call. Without it the provider decides, and for some models that is `high`: one call of a document draft was seen to think for five minutes. Fallback models get the same level, so name one that all of them have. Command providers ignore it.

## Agents without tools

`access: none` is for an agent whose prompt holds all it needs: a mail to sort, an invoice read by a `file` node, a reply to draft. opencode is told to refuse every action, so the model is sent no tools at all, and the prompt says so. Without it an agent may look around the project first, which costs several calls (with a real model, twelve times as much for one support reply) and can show it the records and runs of other people. It cannot be combined with `connections`, a worktree or `worktree_of`. For a document, a `file` node reads it first and the prompt holds its text, with `attach` for a scan or a PDF without text (the finance pack's `invoice-intake`). Attached files are sent as usual. A command provider keeps its own tools, with the working directory mounted read-only.

## Agents that read named files

```yaml
access: { files: ["data/**", "rates/*.csv", "{{ inputs.path }}"] }
```

The agent gets opencode's read tool for these files of the project (or of the node's worktree) and nothing else: no shell, no edits, no search, no plugin or MCP tool, and never `.flows/secrets.env`. opencode judges a search by the pattern searched for, not by the files it looks in, so `grep` and `glob` are denied and the prompt names what can be read.

- An entry is a path, a glob, or a folder ending in `/**`, relative to the project; it is a template. A placeholder that stands alone may give a path, a list of them or a kept file; inside a glob a value matches only itself. A placeholder that is empty leaves the whole entry out. A path that leaves the project (`..`, an absolute one elsewhere) fails the node.
- The list is worked out when an attempt starts. A file or glob that names nothing is left out, and so is anything reached through a link, also a link inside a listed folder; the node's log says so (`not readable`). With nothing left the agent has no tools, as with `access: none`. A link made while the agent works is not seen.
- A glob does not look into `.flows` or `.git`. A file with `*` or `?` in its name can be read only as part of a folder. More than 500 single files are refused: name their folder, which the agent can read to see the names.
- A command provider cannot be held to a list, and `validate` refuses it. It cannot be combined with `connections` or `isolation: worktree`; `worktree_of` is allowed.

## Read-only agents

With `access: read`, the engine looks at the checkout the node runs in before and after the attempt: the current branch and `HEAD`, and `git status --porcelain=v1 -uall` with a content hash of each file it lists. A difference fails the attempt with `wrote_files`, which is not retried, and names the files. Changes that were already there do not count. Nothing is ever reverted. Outside a git repository the node is refused with `not_read_only`. Files git ignores, the engine's own files under `.flows/`, the log of OpenBoard under `.board/log/`, and anything written elsewhere on the machine are not looked at. The answer of an attempt that failed this way is kept: when you have looked at the change and it does not matter, `openflow retry <run> --accept` takes the answer and goes on, and no model is asked again (not for a `for_each`, proposals or a step with `artifacts`). It works from the parent when the step is in a called flow. As a second line, a sandboxed command provider gets the working directory mounted read-only, and an opencode session is created with edits denied (its shell follows its own permissions).

The check cannot tell who wrote. In a checkout that is not the node's own worktree, a person editing files, another node or another run's merge or saved document during the attempt also fails it; the message says so. A node with its own or a borrowed worktree (`worktree_of`) avoids this.

A gesture waits as a file in `.flows/inbox/`, and its name is its id. What it does is marked with that id (in the events it journals, in the history of the records it writes, beside the evaluation case it adds), so a host that dies before writing the result reads the file again and does nothing twice.

After a crash the host replays the journals. A node that was running is `interrupted`: `on_interrupt: rerun` (default for agent, set, wait, flow) starts a new attempt that does not count as a retry (see [After a stop](#after-a-stop)); `ask` (default for script, which may have had side effects) waits for a person with the choices `rerun`, `skip` (counts as success with null output) and `fail`; `fail` fails the node. A human node keeps waiting and a wait node keeps its original deadline. After a crash each item of a fan-out asks by itself: `openflow decide <run> <node> rerun --all` (the gesture `decide` with `all: true`) gives one answer to every item of the node whose question is of the same kind with the same choices. Writes an agent asks for are allowed one by one. A `decide` gesture may carry `since`, the time of the question that was read: it is refused when the node asks something else by now.

### After a stop

- An agent goes on in the session it had, where the provider keeps one and it was known when the host stopped, and is told that it was cut off and what it was doing. An opencode agent has one from its start. A `command` provider names its session at the end, so an attempt of it that is cut starts again: it gets its whole task, and is told that an earlier attempt was cut off and to look at what is there before it repeats anything.
- When a step was at work each of the last 3 times the host stopped, it is not started a fourth time: a person is asked `rerun`, `skip` or `fail`, whatever `on_interrupt` says short of `fail`. The step may be what takes the computer down. `rerun`, or an attempt that ended, counts from zero.
- Before anything starts again, the host stops the scripts and agent commands that a killed host left at work, known by process number and start time, so that no step runs beside its own second copy. In the run's own worktree it also takes away the `index.lock` and `HEAD.lock` of a git that was cut. It never does that in your checkout.
- A run with a damaged journal is not carried on. `needs`, `status`, the page and a notification (`needs` with reason `damaged`) name it, with `openflow repair <run>`.

Agent output: with `output`, the engine appends the contract to the prompt, takes the last JSON value in the reply (fenced or bare), validates it, and on a mismatch makes one repair turn in the same session before failing with `invalid_output`. Without `output` the node output is `{text}`.

`finish_after: 15m`, with a longer `timeout`, stops the agent when that much of its time is gone and asks the same session for its answer, so that a long step hands in what it has instead of failing with nothing: see [Time nearly up](running.md#time-nearly-up).

## Who may review whom

`independent_of: build` (or a list) keeps a step from reviewing its own kind. What it asks for is set by `independence:` in `config.yaml`, and a flow says otherwise with `independent_of: { nodes: build, at_least: model }` (`nodes` one or a list, `at_least` `maker` or `model`). A provider failure moves to the next `fallback_models` entry.

- `maker`, the default: a model of another family (`families` in the config, then the known makers). The same family, or a model that is not known, refuses the node with `same_family`. `at_least: maker` holds whatever the config says.
- `model`, for one provider: another model of the same maker is enough. The same model is refused with `same_model`: through another gateway (`openrouter/x-ai/grok-4.7` and `xai/grok-4.7`), with another `effort`, as a dated or `-latest` name, or as a short name such as `sonnet` against a `claude-sonnet-...`. Where it cannot be told (no model named, or a `-latest` name that may stand for the other) it is refused too. `gpt-6` and `gpt-6-mini` are two models. Models of unknown makers pass when their names differ. The reviewer is held against every model that wrote part of the work (all items and attempts, or the picked proposals), and a refused model is passed over for the next of its `fallback_models`.

A command provider whose `command` has no `{model}` runs the same program whatever `model:` says, so there the name is no evidence. When author and reviewer both run on it, the review is refused at either level (`same_family` at `maker`, `same_model` at `model`), and `validate` warns of it: put `{model}` in the command, or use another provider for one of them. Work written before `{model}` was put there has to be written again: `retry <run> <author>`, with `--all` for a `for_each`, which otherwise may keep items the bare command wrote. `retry <run>` alone starts at the review and is refused again. Against another provider, also another command without `{model}`, the names in the config are judged as above: name what the program really runs. Such an attempt has `model_unused: true` beside the `model` that was named; `status` says `model not known (its command has no {model})`, and the page `model not known`. Runs from before this keep the name.

A review accepted only because of `model` carries `independence: "model"` on the node's state and in `attempt_finished`, `(another model of the same maker)` in `status`, and a `note:` in `validate` and before `openflow run`. When the models named can only be refused, both say so as a warning before anything is spent. At the level `maker` the reviewer is held against the last model the author ran on, and for a `for_each` against the last model of each item.
