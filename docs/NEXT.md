# Seen while deciding, and numbers, people and dates that hold (0.19, built)

The contract that 0.19 was built from. The next one is described in `docs/ROADMAP.md` and replaces this file when work on it starts. `docs/FLOWS.md` is the reference: when a part is built its section goes there, and where the two differ, FLOWS.md wins. Runs with real models (part A of the roadmap) will be described in `docs/REAL-MODELS.md`.

Every key is optional, a flow without it behaves as before, and a journal of 0.18 still folds. No new dependency. Everything is tested without a paid model and without the network.

## D. Files beside a question

- `show: [path or template]` on a `human` node, at most 12 entries. An entry gives one file, or a list; an empty entry gives nothing. The files are those of the project, or artifacts of this run or of the runs that called it, resolved by the code that `attach` uses.
- When the question is asked, the event gets `shown: [{name, path, type, size, sha256}]`. A file that is missing gives `{name, path, missing: true}`, and the question is asked all the same.
- `openflow show <run> <node>` and the terminal prompt list them with path and size.
- `GET /api/flow/runs/:run/shown/:node/:n?index=` serves file `n` of the question that waits, or of the last one. By number only, never by a path from the request. Types served in the page: png, jpeg, gif, webp, pdf and plain text; the rest, SVG and HTML among them, as a download. `nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, no caching, 25 MB at most. When the bytes are no longer those of the hash, the answer has `X-Changed: 1` and the need's `shown[n].changed` is true.
- `personal` inputs in a path do not make the file public anywhere else: notifications carry the number of files only.
- The packs whose questions name a file show it.

## E. Scans

- `converters: { image: [tesseract, "{file}", "-"] }`, with `tesseract` found by itself when it is installed, and `ocr_pages: [pdftoppm, ...]` for a scanned PDF: at most 20 pages, turned into pictures in the run's folder and read one after the other. `lang:` of the node goes to the program.
- Reading gives `ocr: true` beside `text`, and `scanned: true` stays, so that a flow can still attach the original or ask a person to check. `ocr: off` on the node, or no program, behaves as in 0.18.
- `doctor` says whether scans can be read.

## G. Limits on numbers

- `min` and `max` on a number field of a kind and of a question. Checked where a record is written, under its lock: `create`, `update`, `add`, `set`, import, the page. `add` fails with `out_of_range`, names the record, the field, what it holds and what was asked, and changes nothing. The error goes to `on: failure`.
- The new value of `add` is in the output.
- A record that was already outside the limits stays readable; `records check` names it. A change to another field of it is allowed.

## J. One person across records

- The built-in kind file `contact` (template, not forced): name, organisation, email, phone, address, language, `keep_for`. `openflow init --pack` puts it once, when a pack names it under `needs_kinds: [contact]`. The property, support, sales, events and finance packs link to it with an optional field; nothing they had is removed.
- `openflow records merge <keep> <gone> [--yes]`: shows field by field what each holds and what stays (the kept one wins, an empty field is filled), which links are turned to the kept one, then does it and leaves a line so that the old id still leads to the new one. Gesture `merge` with the plan's hash, as for `forget`. Two kinds can not be merged.
- `records duplicates [kind]`: pairs with the same email, phone or normalized name.
- `forget` on a record that others link to lists them, and `--linked` takes them too, in the same plan.

## H. Things that repeat

- `repeat` on a kind, `repeat: { from: starts, every: every, until: ends }`, names the fields that hold the first date, the rhythm (`day`, `week`, `2 weeks`, `month`, `3 months`, `year`) and an optional last day. Dates are computed when read and never stored. A month without that day uses its last day, and the next month goes back to the day of the first date.
- `occurrences(record, from, to)` and `next_occurrence(record, after)` in expressions. The calendar route and the calendar address give each date in the range asked, at most 500, with `occurrence: "2026-03-01"`; the `.ics` has one event for each date over 400 days, with an id that holds.
- Trigger `{ type: occurrence, kind: rent, before: 3d, inputs: { id: "{{ record.id }}", on: "{{ occurrence }}" } }` starts one run per date, never twice, also after a restart; dates missed while nothing ran start once, no older than 7 days.

## I. Times and places

- `timezone: Europe/Paris` in the config and in a domain; the domain wins, then the config, then the machine. Used by `today()`, `now()` parts, `day()`, schedules, working hours, `due` and the midnight of daily caps (config only for the caps).
- A `datetime` without a zone is in the zone of its domain. The `.ics` writes the right moment. Clock changes: a schedule in the hour that does not exist runs at the next one that does, and in the hour that comes twice runs once.
- `at_zone(value, "Asia/Tokyo")` for a text with another zone. `GET /api/flow/config` and the domain payload give `timezone`.
- An unknown zone is a validation error that names the nearest.

## Who builds what

| Part | Branch | Own folders | Shared files touched |
| --- | --- | --- | --- |
| D, E | `next-show` | `src/flow/attach/`, `src/flow/files/convert/`, `src/flow/web/shown.ts` | `types/{nodes,runtime}.ts`, `run/exec/*`, `web/{server,contract}.ts`, packs that name a file |
| G, J | `next-people` | `src/flow/records/{merge,limits}/` | `records/*`, `privacy/forget.ts`, `web/{writes,contract}.ts`, five packs |
| H, I | `next-time` | `src/flow/calendar/`, `src/flow/time/` | `def/functions`, `def/auto`, `host/triggers`, `types/project.ts` |
| Web | `web-next` | `apps/openflow/` | |
