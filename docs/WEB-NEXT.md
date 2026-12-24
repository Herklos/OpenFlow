# What comes next in the web page

The web part of the [roadmap](ROADMAP.md). Each package below is one piece of work for one agent: what it is for, the shape, the files it owns, and how to know it is done. `docs/UI.md` is the direction for how it looks; when a package is built its description moves there and to `docs/FLOWS.md`, and it leaves this file.

Found by running the sales, operations, legal, people, events and education packs side by side in one project.

## Rules for every package

- A new subject is made of the parts under "Reusable parts" in `docs/UI.md`. A part that two screens need goes in `blocks/`, `data/` or `forms/`, never in one screen's folder.
- Logic without React goes in a `model` file with a test in `test/flow/app/`. A route or a file format has a test in `test/flow/`.
- Every screen is checked at 390 px and 1280 px, in light and dark, by keyboard, empty, with one entry, with 500, and with a request that fails.
- Colour is for the state of a run. A late date is said in words and weight.
- `npm run lint`, `npm run typecheck` and the flow tests pass. `src/web/generated.ts` is restored before a commit.

## Order

| | Package | Needs | Size |
| --- | --- | --- | --- |
| W7 | A start page per person | W8 | Print and export | W9 | Notifications in the browser | nothing | S |
| W10 | A flow drafted from a description | a model, a spending cap | L |

Done and described in the reference: figures over records (W1), notes and history (W2), totals, filters and late dates (W3), several records at once (W4, without starting a flow for each), the packs page (W5).

## W6. Kinds made in the page

Creating a kind of record is a YAML file today. An editor like the domain's: title, prefix, statuses that are dragged into order, and fields with type, format, choices and links. It writes the same file and keeps comments. Renaming a status or a field that records use shows how many, and offers to change them; removing one asks. Without this, a person who starts from no pack cannot get a board of their own.

## W7. A start page per person

Requests have an assignee, and records often have an owner. "I am" in Settings, kept in the browser, puts what is for that person first in Overview, and adds "Mine" to the filters. It hides nothing, and is not a sign-in: the page is for one machine.

## W8. Print and export

Documents, a run and figures get a print style, without the chrome and with links written out. Tables copy as text that a spreadsheet takes, and save as CSV; a cell that starts with `=`, `+`, `-` or `@` is written as text.

## W9. Notifications in the browser

Asked for once, from Settings. One notification when something starts to wait for a person and the page is not in front, with several in a row joined into one. A press opens the request.

## W10. A flow drafted from a description

A person says what should happen in their own words. An agent with the flow reference and the packs as examples writes a draft, `validate` and a mock run check it, and the editor opens on it with the steps explained. Nothing is saved until the person does. It costs money, so it needs a cap first.

## Fields tried so far

| Field | Pack | What the page still lacks for it |
| --- | --- | --- |
| Support | support | a flow for each ticked ticket |
| Finance | finance | export (W8) |
| Legal | legal | print (W8) |
| Hiring | people | mine (W7) |
| Teaching, events | education, events | print (W8) |
| Anything else | none | kinds in the page (W6), a drafted flow (W10) |

## Laid out, waiting for the engine

These are drawn and tested without data. Each takes plain props, so connecting one is a route and a mapping.

| Screen | Parts | What connects it |
| --- | --- | --- |
| Conversation with an agent | `blocks/conversation` | the messages of a `chat` node, the `say` gesture, its options and written result under the box; in the step panel and in Needs |
| Compare proposals | `blocks/compare` | the proposals of an agent node; the model's name stays out of the payload until one is picked |
| An agent asks to use a tool | `blocks/tool-call` above the options of the decide form | a request of kind `tool` |
| Import records | `records/import` | `POST /api/flow/records/import`, a page `/import?kind=` and a button beside New |

Not drawn yet: roles and knowledge, evaluations (the cases that differ use `blocks/compare`), rules that answered, and tool calls in a step's timeline.
