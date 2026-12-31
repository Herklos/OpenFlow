# What comes next

The parts that are built next, in this order. `docs/ROADMAP.md` has the whole plan and why; this page has only what is about to start, and what it must hold to. When a part is built, its behaviour is described in the reference (`docs/FLOWS.md` and `docs/flows/`), its line goes from here, and the roadmap says in which version it came. The contracts of earlier versions are in the history of this file.

## What holds for every part

- A pack needs no script and no change to the engine, and its tests pass without a model (`docs/PACKS.md`). Whatever is missing for that is a part of its own.
- A new key is optional, a flow without it behaves as before, and a journal of an earlier version still loads. No key that no template or pack uses.
- No new dependency, and no outside service with a sign-in of its own.
- Whatever sends, pays or deletes asks a person first.

## In this order

| | Part | What it covers | Done when |
| --- | --- | --- | --- |
| 1 | Before the packs | The records for a project, a milestone and a task that packs share are built, and the `product` pack makes a milestone and tasks from a quarter's plan. Left: a second pack that uses them, which will be the project management pack (2). The three faults that chained flows met are fixed | Two packs use the shared records |
| 2 | Project management pack | Weekly status, actions with an owner, risks, timesheets, budget against actual | The weekly status is written from the records, and hours count against the budget of the project |
| 3 | Accounting pack | Expense claims, VAT, closing a month, a warning when a supplier's bank details change | A claim goes from receipt to approval by two people; a month closes only when its list is done; a changed account number stops a payment until a person has checked it |
| 4 | Operations and support | Built: an alert opens an incident, repeats go to the same one, resolved closes it (operations pack 1.3.0), and one approval answers the many tickets of one outage (support pack 1.9.0) | One answer releases the replies to all its tickets |
| 5 | Small gaps | Reply times in working hours, reading all the pages of a list, two alerts that say the same | A pack uses each of them |
| 6 | More fields | Energy producers, transport of people, sport, museums, religious and cultural places | One pack at a time, as in `docs/PACKS.md` |

Later, or waiting for something else: a flow drafted from a description in the page (W10 in `docs/WEB-NEXT.md`, needs a paid model), comments between people, and what makes 1.0.
