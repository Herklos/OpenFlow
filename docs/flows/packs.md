# Packs

Installing, updating and removing a field of work. How to write one is in [PACKS.md](../PACKS.md). Part of the [reference](../FLOWS.md).

A pack is a folder with `pack.yaml` (`name`, `version`, `title`, `description`, `field`, `needs: {connections, secrets, scripts, models}`) and any of `flows/ domains/ kinds/ prompts/ skills/ roles/ scripts/ tests/ knowledge/`, which go to the same paths under `.flows/`. `needs_packs: [finance]` (optional) names built-in packs it builds on. Writing one: docs/PACKS.md.

| Command | Does |
| --- | --- |
| `openflow packs` | the built-in packs, each with what it does, and the installed ones |
| `openflow add <name\|folder\|git address>` | installs one. `--yes`, `--dry-run`, `--replace <path>`; without a terminal and `--yes` it says first that nothing is written, then what it would install. What changed between the listing and the yes is not overwritten: run it again |
| `openflow packs update [name]` | the newer files from where the pack came. `--diff` shows the lines that change, `--to <tag\|branch\|commit>` takes a pack from git from there from now on. `--yes`, `--dry-run` |
| `openflow packs remove <name>` | deletes the files the lock names that you did not change. `--dry-run` |
| `openflow init --pack <name>` | config and one built-in pack, without the software templates |

A git address can end in a tag, a branch or a whole commit: `openflow add https://example.com/pack.git#v1.2`. A tag or commit stays where it is until `--to` names another; a branch, or an address without one, gives what is there when you update. `.flows/packs.lock` keeps the commit the files came from, and `openflow packs` shows it.

Built in: `finance` (check and approve invoices from `inbox/invoices/`, chase late payers, monthly summary, and checking a changed bank account) and `support` (triage, draft and approve a reply, escalate, help pages from solved tickets; a reply is promised in working hours, set in `ticket-due`, and escalation speaks up only inside them). A person decides on each invoice and each message to a customer. Among the others, `data` fetches a list from the web into `data/raw/` (`data-fetch`), cleans files, checks datasets and answers questions from a table.

`finance` keeps the checked bank account of each supplier. An invoice that names another one, or an account typed or imported on the supplier, holds the supplier's payments (`supplier-account`) until somebody has called the supplier on a number already known; accounts are compared in capitals, without spaces, dots and dashes. With `people:` two people confirm, and not the last one to write the typed record or the one who started the run; the second leaves `how` as the first wrote it, else the count starts again. An invoice whose question was asked while the account was not checked offers only refusing: after the check, run `invoice-intake` on the file again. A first account is shown in the invoice's question and recorded on approval; one refused in a check leaves the supplier at `check`, not payable, until people have confirmed one. `account_ok` is an ordinary field: whoever may edit records can write it, and the record's history says who did.

What this does not stop: a supplier name that is only nearly the same is a new supplier, and one yes records its account (also, of two suppliers with one name, only the first is looked at, and the question says so); editing `account_ok`, a supplier's status or an invoice's status or account by hand; and `retry` of a run from a step after the question, which acts on the old answer or none.

`flow-maker` writes flows: `make-flow` talks through what you want, you accept a plan, an agent writes it under `flow-draft/` in a worktree (agents may not write `.flows/`), a script runs `validate` and `test` on it and sends failures back up to 3 times, and you accept the steps and the diff before it is merged. `change-flow` does the same for a flow you have. It needs your `.flows/` committed, and writes no config, rules or secrets. Its skill `openflow-authoring` is a short reference for writing flows.

`translation`, `production` (film, video, games), `construction` and `insurance` (claims made) work the same way: the model drafts, a person corrects the rows and sends.

`compliance` (evidence for controls, exceptions, questionnaire answers), `grants` (calls, applications, reports due), `property` (repairs, lease renewals) and `community` (welcome, moderation, appeals, newsletter): in each a person decides and sends.

`school` (the office of a school): `school-enrol` reads an application and ticks the papers named in `school/enrolment.md`; `school-register` takes the names of who is not in class and asks the office to call home for each absence nobody explained, up to four times, before it goes to the person who protects pupils; `school-absence` reads what a family writes, sends leave to the head, and passes worrying words on as they were written; `school-trip-letter` opens one answer for each pupil of a class. The office sends every message.

`care` (visits to older people at home): `care-visit-date` makes the visit of each date a day ahead, and `care-visit-watch` asks the office to call when nobody has said, half an hour after its hour, that the carer is there; `care-carer-away` takes a carer off the visits of some days, and `care-cover` asks for each visit without a carer who goes; `care-visit-note` reads a carer's note and passes every change on in the carer's words; `care-pause` sets the visits aside while a person is not at home. It decides nothing about care or medicine. The watch works while `openflow up` runs, so it does not replace an alarm the person wears.

`transport` (rides for passengers): `transport-request` reads what somebody asks for and records the ride, there and back as two; `transport-assign` shows for each ride the vehicles with room and the drivers who are free, and asks again when a choice clashes with another ride; `transport-day` writes one sheet for each driver into `out/transport/` every afternoon; `transport-out` takes a vehicle or a driver off the rides; `transport-papers` asks before an inspection or a licence runs out. It works out no routes and no prices.

`development` (from the list of tasks to merged work): `development-next` shows the `task` records that are ready, the most pressing first, and starts the one a person picks; after a task that was built this way is done, it asks for the next. `development-task` calls `build-task`, where a person decides on the merge, and sets the task to done, or to blocked with what happened and where the work is. `development-stopped` does the latter for a run that was cancelled or failed, under `openflow up`. It calls the flow `build-task` that `openflow init` writes: after `openflow init --pack development`, run `openflow init --template build-task`. The check is that of `build-task` unless `development-task` gets one: write yours there once, as the `default` of `check`.

`contacts` (the `contact` kind, a page of people, and the monthly look for doubles).

`health` (practice mail, appointments, missing papers, recalls), `public` (requests of residents, deadlines in working days, decisions an official makes), `agriculture` (plots, field jobs, harvest record, stock) and `logistics` (shipments, proof of delivery, carrier claims).

- Before anything is written, `add` lists the files, what the pack needs and whether the project has it, its scripts, and what its flows start by themselves or run. Then it asks; without a terminal it needs `--yes`. Nothing from a pack runs at install.
- A file that is there with other content is a conflict: all are listed and nothing is written, unless `--replace <path>` names each.
- The kinds that openflow ships (`contact`, `project`, `milestone`, `task`) are written when a pack needs one and the project has none of that name, together with those it links to. A kind of your own with that name stays as it is; `add` and `update` name the fields it lacks and the flows that do not run without them. See [PACKS.md](../PACKS.md).
- `update` replaces a file only when it is as the pack wrote it. For one you changed, the new version of a changed file is written beside it as `<file>.new`. A file you deleted stays deleted. A file the pack dropped is deleted when unchanged.
- A pack in `needs_packs` that is not installed is installed in the same go, before the pack that needs it, also by `packs update`: `add` lists what all of them would write, need and start, asks once, and a conflict in any writes nothing. An installed one is left as it is. A circle or a name that is no built-in pack is an error. `packs remove` of a pack that an installed one needs is refused; `packs.lock` keeps `needs_packs` for that, and `openflow packs --json` shows it.
- Records and runs are never touched.
- A git address is `https`, `ssh` (also `user@host:path`) or `file`, without a token in it. It is cloned shallow to a temporary folder, with hooks off and no submodules.
- A pack holds no link, at most 500 files and 10 MB, and writes nothing outside the folders above. Files are not written through a link in the project.
- A pack is code you take in: a script, a `{run: true}` test or an agent prompt of it acts with your rights once you run it.
- Web: `GET /api/flow/packs` (each built-in and installed pack with its version, the installed one, how many of its files you changed, what it brings (`flows`, `domains`, `kinds` and `roles`, each `{name, title}`) and needs), `GET /api/flow/packs/:name/plan` (the files, each `new`, `same` or `changed`; conflicts; what starts by itself; `also`, the needed packs it would add, each `{name, title, needs}`, whose files and starts are included) and `POST /api/flow/packs/:name` (write mode: add or update; `409 pack_conflicts` with the list, nothing written). The page names built-in packs only, never a folder or an address. A change to a pack sends the `flows` stream event.
