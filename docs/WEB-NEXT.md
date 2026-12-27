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
| W13 | A case of an evaluation from a run | nothing | S |
| W10 | A flow drafted from a description | a model, a spending cap | L |

Done and described in the reference: figures over records (W1), notes and history (W2), totals, filters and late dates (W3), several records at once (W4), the packs page (W5), kinds of records made in the page (W6), what is in your name (W7), print and tables for a spreadsheet (W8), notifications (W9), a table corrected in a form (part D of 0.18), a flow started for each ticked record (W12), rules made in the page, one answer for requests that ask the same, stays on a calendar (W11), and personal data: what is past its time, what is held about someone, and forgetting.

## W13. A case from a run

From the step of a run, a button that keeps it as a case of an evaluation. The gesture `eval_add` is there. Before it is saved the page shows what the case would hold, with what was left out as personal, and lets the person leave out more.

## W10. A flow drafted from a description

A person says what should happen in their own words. An agent with the flow reference and the packs as examples writes a draft, `validate` and a mock run check it, and the editor opens on it with the steps explained. Nothing is saved until the person does. It costs money, so it needs a cap first.

## Fields tried so far

| Field | Pack | What the page still lacks for it |
| --- | --- | --- |
| Support | support | nothing found |
| Finance, legal, hiring, teaching, events | finance, legal, people, education, events | nothing found |
| Front desk | hospitality | nothing found |
| Property | property | nothing found |
| Laboratory | laboratory | nothing found; two of its screens have the same title |
| Grants | grants | nothing found |
| Household | household | nothing found |
| Anything else | none | a drafted flow (W10) |

## Waiting for the engine

- Files beside a question (part D) are drawn from the contract in `docs/NEXT.md` (`blocks/shown-files.tsx`) and wait for the route.
- `min` and `max` on a number (part G) and `repeat` on a kind of record (part H) can be set in the editor (`kind-edit/kind-forms.tsx`). Until the engine knows these keys it reports them as unknown, and the kind cannot be saved with them.
- Why a step waits to start: the cap, or the steps at work. The page can only say that it waits.
- The words of a model while it writes them. opencode sends them piece by piece; the log gets each part once it is whole.
