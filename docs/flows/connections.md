# Connections and secrets

`http` and `tool` nodes, secrets, and agents that use connections. Part of the [reference](../FLOWS.md).

## Connections, secrets, `http` and `tool` nodes

```yaml
# .flows/config.yaml
secrets:
  helpdesk: { env: HELPDESK_TOKEN }
connections:
  helpdesk: { type: http, base_url: "https://help.example.com/api", headers: { authorization: "Bearer ${{ secret.helpdesk }}" } }
  notes: { type: mcp, url: "https://notes.example.com/mcp" }
  files: { type: mcp, command: [npx, some-mcp-server], env: { TOKEN: "${{ secret.helpdesk }}" }, sandbox: true }
```

```yaml
- { id: tickets, type: http, connection: helpdesk, url: /tickets, query: { status: open } }
- { id: note, type: tool, connection: notes, tool: create_page, arguments: { title: "{{ nodes.tickets.output.body.title }}" }, effect: write }
```

A connection also takes `title` and `timeout`. A secret is written `${{ secret.name }}`; every other template is `{{ ... }}`, where a `$` before it is an ordinary character. `sandbox` (default false) runs a command in the sandbox of scripts.

**Secrets.** A value comes from the environment, else from `.flows/secrets.env` (`NAME=value` lines; keep it mode 0600; `init` git-ignores it). `secret.<name>` is readable only in `connections.*.headers` and `env` and in the `headers` and `query` of an `http` node, and in the `env` of a script, written on its own. Every value is replaced by `***` in journals, logs, outputs, errors, prompts and the web API, also JSON-escaped, percent- or base64-encoded or split over two chunks. A value under 6 characters is not used. Masking cannot see a value that something transformed in another way (reversed, hashed, spaced out).

A script gets only the secrets its `env` names: `env: { TOKEN: "${{ secret.deploy }}" }`. They cannot go in `run`, `args` or `stdin`, where other programs and logs would see them, and an agent cannot have one: give it a connection. Whatever the script starts can read them, so do not run the code of a branch you have not read with a secret. A dry run and `openflow test` hand out a made-up value.

Sandboxed scripts, MCP servers and command providers cannot read `.flows/secrets.env`, nor can the shell of an opencode agent that has the openflow plugin and a sandbox; an opencode session is also denied the file to its read tool. Not protected: the shell or search tools of an opencode agent without a sandbox, anything run with `sandbox: false`, and variables in the host's environment, which every unsandboxed process inherits.

**`http`** keys: `connection`, `method` (default GET), `url`, `query`, `headers`, `body`, `files`, `body_file`, `output_as: json|text|file`, `output`, `ok_status`. `url` is absolute, or with a connection a path under its `base_url`; the final address stays on that origin. A value put into a `url` after some text is percent-encoded; `.` and `..` segments, backslashes and spaces are refused. A redirect is followed for GET and HEAD only, never to another origin with a connection, and without any header otherwise. A map or list `body` is sent as JSON (as a form with that content type). The output is `{status, body, headers}`; `output` checks `body`. Text is read in the character set the answer names. A whole number over 2^53 in JSON stays as it was written, as a text, because rounding would make another number of it; answers of tools, `poll`, webhooks and scripts are read the same way. An answer that is no text (a PDF, a picture) is kept as a file, as with `output_as: file`; `output_as: file` saves it under the run's `files/`, lists it among the node's artifacts (see [Artifacts](running.md#artifacts)) and gives `{name, path, size, type}`. 2xx succeeds unless `ok_status` says otherwise; 408, 425, 429 and 5xx are retried when the node has `retry`, waiting at least `retry-after` (5 minutes at most). A body over 5 MB fails with `too_large`; with `output_as: file` it may have 50 MB. Default `timeout`: 1 minute.

**Lists in pages.** `pages:` on an `http` node with `GET` and `output_as: json` reads every page of a list and joins them.

```yaml
- { id: tickets, type: http, connection: helpdesk, url: /tickets, query: { status: open }, pages: { items: body.tickets, next: body.next } }
- { id: issues, type: http, url: "{{ inputs.url }}", pages: { items: body, next: link } }
- { id: rows, type: http, url: "{{ inputs.url }}", query: { page: 1 }, pages: { items: body.rows, query: { page: "len(items) == 0 ? null : page + 1" }, max: 50 } }
```

- `items` (required) is an expression over `status`, `headers`, `body`, `page` (the number of the page just read, from 1) and the names of the flow. It gives the list of that page; anything else, `null` too, fails the node, so a wrong path never reads as an empty list.
- Exactly one of `next` and `query` says what comes after. Both also see `items`. `next` gives the address of the next page, absolute or relative to the one just read; `null` or `''` ends. In it `link` is the `rel="next"` of the `Link` header, so `next: link` follows that, and `or(body.next, link)` takes either. `query` is a map of expressions that replace those values in the query of the first request; one that gives `null` or `''` ends.
- `max` is 100 unless set, at most 1000. More pages fail with `too_many_pages`, an address read twice with `same_page`, more than 10,000 items or 50 MB of answers with `too_large`.
- Every page is on the origin of the first address. With a connection its headers go along; without one too, another origin is refused, so the node's headers never go elsewhere. A redirect may still take one answer to another origin, as for any GET without a connection, but a next page there is refused.
- The output is `{status, headers, body, pages}`: the joined list, the status and headers of the last page, and how many were read. `output` checks the joined list. `ok_status` and the limit on one answer hold for each page, and `timeout` is that of each request. A page that fails fails the attempt, and `retry` starts again at page 1. The log has the lines of each request.

**Sending files.** `files` sends a form (`multipart/form-data`): each name is a field, each value a file or a list of them, and the entries of `body` are the other fields. `body_file` sends one file as the whole body, with the type its name says unless a header sets one. Both name files as `attach` does: a path in the project, or a file the run keeps. At most 10 files a field and 50 MB together; `.flows/secrets.env`, `.git` and what belongs to the engine are refused. The log names each file and its size. A path that comes from a mail or from an agent can name any other file of the project, so ask a person before such a request leaves.

```yaml
- { id: send, type: http, connection: archive, method: POST, url: /documents, body: { title: "{{ inputs.title }}" }, files: { file: "{{ nodes.letter.artifacts }}" } }
- { id: put, type: http, connection: archive, method: PUT, url: "/files/{{ run.id }}.pdf", body_file: out/letter.pdf }
```

**`tool`** keys: `connection`, `tool`, `arguments` (types are kept), `effect: read|write`, `output`. The output is `structuredContent`, else the JSON of a single text item, else `{text}`. Pictures, sounds and files in the answer are kept with the run as artifacts, and named in `files: [{name, path, size, type}]`; `links: [{name, uri}]` has what the server only points to. With `structuredContent` the output is that alone, and the files are the artifacts of the node. An agent, a `poll` and `openflow call` get the text and, in `left_out`, the kinds of what was not passed on. `isError` fails with `tool_failed`. Without `effect`, the server's `readOnlyHint` decides, else it is a write. Each attempt starts its own server or session. Default `timeout`: 5 minutes. Other codes: `mcp_spawn`, `mcp_closed`, `mcp_protocol` (also for a server that logs to stdout), `mcp_error`, `auth`, `input_required`, `unknown_tool`.

**Writes.** A method other than GET and HEAD, and a tool not known to only read, is a write. It defaults to `on_interrupt: ask`. Once it has left (`write_sent` in the journal) it is never sent again by itself: no retry, not after a timeout, and after a restart a person is asked even with `on_interrupt: rerun`. `retry` by a person sends it again. `validate` warns when a run can reach a write without passing a `human` node, or when the edge from one is taken whatever the answer. A tool without `effect` counts as a write for both: say `effect: read` for one that reads.

**MCP** servers are spoken to over stdio or streamable HTTP, revision `2026-07-28` first, with the `initialize` handshake (2025-11-25) for a stdio server that does not answer or refuses `server/discover`, or an HTTP server that answers it with 400, 404, 405 or an error of the old kind.

**Commands.** `openflow connections` lists each connection and the secrets still missing. `connections test [name]` reaches it, `connections tools <name> [--json]` lists its tools and their arguments, and `call <connection> <tool> [name=value ...]` tries one (`--write` for one that may write). `doctor` warns about missing secrets. In `openflow test`, `http` and `tool` nodes send nothing: a step gives `{output}` (for `http`, the parts of `{status, body, headers}` that matter) or `{fail, code}`. `GET /api/flow/connections` gives `{connections: [{name, type, title, target, state, missing, note?, tools?}]}`.

## Agents that use connections

```yaml
# on an agent node
connections: [notes, { name: helpdesk, tools: [search, "get_*"], write: ask }]
max_tool_calls: 100
```

```yaml
# .flows/config.yaml: an http connection says which requests an agent may make
helpdesk:
  type: http
  base_url: "https://help.example.com/api"
  headers: { authorization: "Bearer ${{ secret.helpdesk }}" }
  tools:
    - { name: get_ticket, path: "/tickets/{id}", arguments: { id: { required: true } } }
    - { name: reply, method: POST, path: "/tickets/{id}/reply", arguments: { id: { required: true }, text: { type: string } } }
```

The agent gets the granted tools, named `<connection>_<tool>`; `tools` takes names with `*`, and left out means all. A tool of an `http` connection has `name`, `method` (GET), `path` (under `base_url`; `{x}` takes the argument `x`), `description`, `arguments` (`type`, `description`, `required`) and `effect`. The other arguments go into the query of a GET, HEAD or DELETE, else into a JSON body. What writes is decided as for `tool` nodes.

**Writes.** `write: refuse` (default) leaves writing tools out of the list and refuses a call of one. `allow` makes the call, and `validate` warns about it. `ask` holds the call and puts a request of kind `tool` in `openflow needs`, with the connection, the tool, its description, `writes: true` and the exact arguments; answer `openflow decide <run> <node> allow|refuse`. The wait counts neither against `timeout` nor `idle_timeout`. An answer sent to the host before the question was asked (a second click, a command that waited in the inbox) is refused as stale. After a restart the question is gone with its attempt, the call is not made, and `on_interrupt` applies. A write is journaled (`write_sent`) before it leaves; an attempt that has written is not retried or given to a fallback model, and after a restart a person is asked.

Each call is a line in the node's log and an event `tool_called`. A result is masked, cut at 100 KB and labelled as text from outside. One attempt makes at most `max_tool_calls` (100).

**How the agent gets them.** For each attempt the host opens an MCP server on 127.0.0.1 with a token of its own, which stops working when the attempt ends. Secrets stay in the host. An opencode session carries the address in its metadata, and the OpenFlow plugin (also handed to the server OpenFlow starts, for worktrees; an attached server needs `openflow init` and a restart) offers that session its own tools and no other. A command provider needs `{mcp_config}` in its command (claude: `--mcp-config, "{mcp_config}", --allowedTools, mcp__openflow`), a JSON file of the form `claude` reads; a CLI that only starts commands runs `openflow mcp`, which takes `OPENFLOW_MCP_URL` and `OPENFLOW_MCP_TOKEN` from its environment. A command provider without `{mcp_config}` fails `validate`.

The token is kept from the journal and logs, but opencode stores it with the session and the config file of a command provider can be read by its user while the attempt runs. An agent with an unsandboxed shell could find the token of another attempt running at the same time.
