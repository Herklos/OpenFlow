# What comes next

The parts that are built next, in this order. `docs/ROADMAP.md` has the whole plan and why; this page has only what is about to start, and what it must hold to. When a part is built, its behaviour is described in the reference (`docs/FLOWS.md` and `docs/flows/`), its line goes from here, and the roadmap says in which version it came. The contracts of earlier versions are in the history of this file.

## What holds for every part

- A pack needs no script and no change to the engine, and its tests pass without a model (`docs/PACKS.md`). Whatever is missing for that is a part of its own.
- A new key is optional, a flow without it behaves as before, and a journal of an earlier version still loads. No key that no template or pack uses.
- No new dependency, and no outside service with a sign-in of its own.
- Whatever sends, pays or deletes asks a person first.

## In this order

Every part of the last list is built: the fields left were energy producers, sport, museums, and places of worship and culture. What comes next is chosen from the open points of `docs/ROADMAP.md`.

Later, or waiting for something else: a flow drafted from a description in the page (W10 in `docs/WEB-NEXT.md`, needs a paid model), comments between people, and what makes 1.0.
