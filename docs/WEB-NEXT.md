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
| W11 | A stay on a calendar, from one date to another | an `until` field in the engine | S |
| W12 | A flow started for each ticked record | nothing | M |
| W10 | A flow drafted from a description | a model, a spending cap | L |

Done and described in the reference: figures over records (W1), notes and history (W2), totals, filters and late dates (W3), several records at once (W4), the packs page (W5), kinds of records made in the page (W6), what is in your name (W7), print and tables for a spreadsheet (W8), notifications (W9), a table corrected in a form (part D of 0.18).

## W11. A stay on a calendar

A booking, a lease, a leave or a festival lasts from one date to another, and a calendar of records shows its first day only. `until` beside `date_field` names the second date. In `blocks/month` an entry with two dates is a bar across its days, cut at the end of a week and carried on in the next; on a phone the agenda says "until 5 January". Two stays that overlap lie under each other in the same order in every week.

## W12. A flow started for each ticked record

`Change` in the bar of ticked records gets a neighbour, `Start a flow`, with the flows that take a record of the kind. The dialog says how many runs start, asks the other inputs once, and says how many can start at a time. A record for which the flow's `when` is false is named and left out.

## W10. A flow drafted from a description

A person says what should happen in their own words. An agent with the flow reference and the packs as examples writes a draft, `validate` and a mock run check it, and the editor opens on it with the steps explained. Nothing is saved until the person does. It costs money, so it needs a cap first.

## Fields tried so far

| Field | Pack | What the page still lacks for it |
| --- | --- | --- |
| Support | support | a flow for each ticked ticket (W12) |
| Finance, legal, hiring, teaching, events | finance, legal, people, education, events | a stay on a calendar for events and leave (W11) |
| Front desk | hospitality | a booking from arrival to departure (W11) |
| Property | property | a lease on a calendar (W11) |
| Laboratory | laboratory | nothing found; two of its screens have the same title |
| Grants | grants | nothing found |
| Household | household | nothing found |
| Anything else | none | a drafted flow (W10) |

## Waiting for the engine

- Changing rules from the page: they are written in `.flows/rules.yaml`. It would need a save with a `base`, as `/api/flow/config` has.
- Turning a run into a case (`openflow eval add`) from the step of a run: it needs a gesture, and a look at what personal data the case would hold.
