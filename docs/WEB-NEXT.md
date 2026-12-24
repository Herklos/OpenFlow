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
| W1 | Figures over records | nothing | M |
| W2 | Notes and history of a record | nothing | M |
| W3 | Totals, columns, filters and late dates | nothing | M |
| W4 | Several records at once | W3 | M |
| W5 | Packs page and record inputs, connected | the engine's pack routes and `kind` | S |
| W6 | Kinds made in the page | nothing | L |
| W7 | A start page per person | W3 | M |
| W8 | Print and export | W1 | S |
| W9 | Notifications in the browser | nothing | S |
| W10 | A flow drafted from a description | a model, a spending cap | L |

W1, W2 and W3 touch different files and can run at the same time.

## W1. Figures over records

Every field asks how much and how many: the open amount per stage, incidents per month, the budget spent per event. Today a records table shows rows and never a sum.

```yaml
- id: value
  type: figures
  title: Open value
  kind: deal
  where: "record.status != 'lost'"
  figures:
    - { title: Open amount, of: amount }
    - { title: Largest, of: amount, as: max }
    - { title: Deals }
  by: status
  measure: { of: amount }
```

- `as` is `count`, `sum`, `average`, `min` or `max`. Without `of` it is `count`, with `of` it is `sum`. `of` must be a number field, or `min` and `max` a date field. At most 6 figures; each takes its own `where`. Without `figures`, one count.
- `by` is `status`, a field that is not long text, or `{ field: close_on, every: week | month | quarter | year }` for a date. Periods without records between the first and the last are there with zero, at most 60 of them. Other groups follow the kind's order, else the largest first; after 20 the rest is one group "Other".
- `measure` says what each group shows, by default the count.
- Payload: `{ type: "figures", kind: { name, title }, total, figures: [{ title, value, look }], by?: { title, every? }, measure?: { title, look }, groups?: [{ id, title, value, count, where? }] }`. An average over nothing is `null` and reads "None yet".
- Drawn as the four figures of Metrics, then bars: across for groups, with the name and value as text so that it is also a table, and upright for periods. One colour. The parts are `blocks/figures` and `blocks/bars`, and Metrics uses both.

Owns `src/flow/screens/figures.ts`, its parser in `src/flow/def/domain/`, `apps/openflow/src/views/figures-view.tsx`, `apps/openflow/src/blocks/{figures,bars}.tsx`, the form in `domain-edit`, `openflow board` in the terminal.

Done when the sales pack has "Open value" by stage and by month of the expected close, and the same screen works as a block of a dashboard.

## W2. Notes and history of a record

A ticket, a deal and a candidate live for weeks. People need to write "called, no answer" without opening the fields, and to see who moved what. Git has the history, and the page cannot show it.

- `.flows/records/<kind>/<id>.log.jsonl`, append only, in git. One line per entry: `{ at, by, type: "created" | "changed" | "note", changes?: { <field>: [before, after] }, text? }`. Values over 200 characters are cut, the body is only named. It is written after the record, so a crash loses an entry and never a change. A line that cannot be read is skipped with a warning. Deleting the record deletes its log.
- `record` gesture, `action: note` with `text` (at most 10,000 characters), without `base`: a note never conflicts. The same action on a `record` node (`{ type: record, action: note, record, text }`) and `openflow record note <id> "text"`, `openflow record log <id>`.
- `GET /records/:id` has `history`, the newest 100, and `history_total`.
- On the page of a record, under its text: a box "Add a note" and one list, newest first, of notes and changes. A change is a sentence: "Status from To decide to Interviewing". A run is named by its flow and links to it. Notes are Markdown.

Owns `src/flow/records/log.ts` and small calls in `write.ts`, `gesture.ts`, `node.ts`; `apps/openflow/src/records/record-history.tsx`.

Done when a status change from the board, one from a flow and a note appear in order, and two people adding notes at once lose nothing.

## W3. Totals, columns, filters and late dates

- **Totals.** A board column says the sum of the kind's money field beside its count, and a table has a foot with the sum of each money column. Units are never mixed: a column with two units has no sum.
- **Columns.** A table on the records page leaves out the columns that are empty for every record, and offers them behind "Columns". The choice stays in the address.
- **Filters.** On the records page and on a records screen: a control per field with choices, links, yes or no, and dates (late, this week, this month, none). They are `where` expressions in the address, so a link keeps them. The filters in use are shown in words and go one at a time.
- **Late.** A date field of a kind takes `deadline: true`. An open record past it says "3 days late" on cards, rows, the calendar and its page, and the filter "Late" finds it.
- **New.** A records screen of a domain has New, with the values its filter and group ask for.
- A table is as tall as the space it has.

Owns `apps/openflow/src/records/` except `record-history.tsx`, `data/table`, `deadline` in `src/flow/records/kinds.ts`.

## W4. Several records at once

Rows and cards can be ticked. With one or more: set the status or a field, start a flow for each, or copy as a table. Each change is its own gesture with its own `base`: the answer says how many were saved and lists the refused ones with why, and those stay ticked. Starting a flow for each asks for the shared inputs once and shows how many runs will start before it does.

## W5. Packs page and record inputs, connected

The page exists. Take the engine's types, run it against real routes, add the packs page and a record input to the browser test, and drop the local types.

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
| Sales | sales | sums (W1, W3), notes after a call (W2), late next steps (W3) |
| Support | support | notes on a ticket (W2), many tickets at once (W4) |
| Finance | finance | totals (W1, W3), export (W8) |
| IT operations | operations | the log of an incident (W2), incidents per month (W1) |
| Legal | legal | late obligations (W3), print (W8) |
| Hiring | people | who moved a candidate and why (W2), mine (W7) |
| Teaching, events | education, events | print (W8), budget against spent (W1) |
| Anything else | none | kinds in the page (W6), a drafted flow (W10) |
