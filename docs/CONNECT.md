# Connecting mail and calendars

OpenFlow has no mail or calendar client of its own. It talks to an MCP server or an HTTP API through a connection ([flows/connections.md](flows/connections.md)), and starts flows from what is there with a `poll` trigger.

What was tried: everything below runs in the tests against a stand-in mail server, `test/flow/mail/fake-mail.ts`, which holds its mailbox in a JSON file. No real mail or calendar service was tried. A real server has its own tool names, arguments and answers, so check the list under "Before a real server" first.

## A worked example: reply drafts for new mail

```yaml
# .flows/config.yaml
connections:
  mail: { type: mcp, command: [node, /path/to/openflow/test/flow/mail/fake-mail.ts, mailbox.json] }
```

```json
[ { "id": "m1", "from": "ann@example.test", "subject": "Opening hours", "text": "When are you open?" } ]
```

```yaml
# .flows/flows/answer-mail.yaml
version: 1
one_at_a_time: "{{ inputs.from }}"            # two mails of one sender are not answered at once
inputs:
  id: { type: string, required: true }
  from: { type: string, required: true }
triggers:
  - type: poll
    every: 5m
    connection: mail
    tool: search                              # a tool that only reads
    arguments: { folder: inbox }
    items: result.messages
    key: item.id
    when: "!starts_with(item.subject, 'Re:')"
    inputs: { id: "{{ item.id }}", from: "{{ item.from }}" }
nodes:
  message: { type: tool, connection: mail, tool: read, arguments: { id: "{{ inputs.id }}" }, effect: read }
  check:
    type: human
    prompt: "{{ nodes.message.output.from }}: {{ nodes.message.output.subject }}\n\n{{ nodes.message.output.text }}"
    due: 2wd
    fields: { answer: { type: string, format: multiline } }
    options: [ { id: send, requires: [answer] }, { id: drop } ]
  send:
    type: tool
    connection: mail
    tool: send
    arguments: { to: "{{ inputs.from }}", subject: "Re: {{ nodes.message.output.subject }}", text: "{{ nodes.check.output.fields.answer }}" }
    effect: write
edges:
  - { from: message, to: check }
  - { from: check, to: send, when: "output.choice == 'send'" }
```

Try it, in this order:

```sh
openflow connections test mail          # does the server answer?
openflow connections tools mail         # its tools, their arguments, and which only read
openflow call mail search folder=inbox  # the shape `items` and `key` must match
openflow validate answer-mail
openflow up                             # the first poll only notes what is there
```

Then add a message to `mailbox.json`: the next poll starts a run for it. With `backlog: true` the first poll starts runs for what is already there, `max` at a time.

What can write here: `send`. It runs only after a person chose `send`. What the poll and the `message` node do only reads.

To draft the answer with a model, put an `agent` node between `message` and `check` and give the field its text as `default`. What a mail holds is written by a stranger: give that agent no connection that writes, and keep the person before `send`.

## Files instead of a server

A program that saves mails as `.eml` files into a folder needs no connection: a `files` trigger starts a flow for each, and a `file` node reads it, with its attachments. A `file` node with `format: eml` writes a draft, and `format: ics` writes events; nothing is sent by writing a file.

## Calendars

- **Out:** `openflow calendar key` prints an address per domain that a calendar program on this machine can subscribe to (record dates, titles only).
- **In:** poll an HTTP API or an MCP server that lists events, keyed by the event's id. A plain `.ics` address answers with a calendar, not JSON, and a poll does not read that; fetch it with an `http` node (`output_as: file`) on a schedule, or save it into the project and read it with a `file` node.

## Before a real server

Look these up in its documentation, then try each with `openflow call`:

1. How it is started or reached, and how it signs in. Put tokens under `secrets:` and pass them in the connection's `env` or `headers`, never in a flow.
2. The tool that lists messages or events. Does it say it only reads (`readOnlyHint`; `connections tools` shows it)? If it says nothing, and its documentation says it changes nothing, add `effect: read` to the trigger. A tool that says it writes is refused.
3. Does listing or reading mark a message as read, or move it? Then other people and programs see a difference.
4. The shape of the answer: the path for `items`, and an id that stays the same when a message is moved or changed. An id that changes starts a second run.
5. How many it gives at once, newest or oldest first, and how to ask for less (a date argument may use `{{ add_days(today(), -2) }}`). Items that fall out of the answer before a poll are never seen: the host must be running, and `every` short enough.
6. Which tools write (send, reply, label, delete, accept), and which of those the flow needs. Name only those, each behind a `human` node.
7. Rate limits, and what a sent message looks like in the next listing, so that `when` leaves out your own.
