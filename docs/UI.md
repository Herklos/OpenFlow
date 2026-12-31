# OpenFlow interface

The page is a control room for processes. The people who use it do three things: see what is moving, unblock what waits for them, and change how a flow works. Its reference is the railway control panel, a schematic of lines on which the state of the network is lit up.

## The one idea: the line

A flow is drawn as a line. Nodes are stops on it, edges are track, a loop is a siding that curves back. The same drawing appears at three sizes, so a flow is recognised by its shape everywhere:

- **Stage**: the full canvas on the flow and run pages.
- **Strip**: about 48 px high, one per run or flow in lists. Stops only, no text, coloured by state; the stop where work is happening is larger and is named beside the strip.
- **Mark**: the logo.

A run lights its route: track that was taken is solid and thick in ink, track not taken yet is thin and pale, track not taken is broken. Nothing else on the page is decorated.

## Colour means state

Chrome is monochrome. Buttons, selection, focus and links use ink. A hue on screen is always the state of a run, so a glance finds what matters.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| panel | `#E6EBE7` | `#18221E` | page and stage |
| plate | `#FAFCFA` | `#212D28` | cards, stops, inspector |
| groove | `#CBD4CE` | `#35443D` | borders, idle track |
| ink | `#15201B` | `#E9F0EC` | text, primary buttons, lit track |
| ink 2 | `#4A5852` | `#A9B8B0` | secondary text |
| running | `#1557D6` | `#7FB0FF` | work in progress |
| waiting | `#875500` on `#FFD978` | `#FFD978` on `#4A3A10` | a person is needed; the only filled hue |
| done | `#196E42` | `#6CCB97` | succeeded |
| failed | `#BE2A1C` | `#FF8E80` | failed |

State is never colour alone: each has a mark and a word. Text meets 4.5:1; on the waiting fill, words are ink and the mark keeps the hue.

## Type

Overpass, drawn from highway signs, for everything; Overpass Mono only for code, commands, YAML and logs. Sizes 12, 13, 15, 18, 24, 32. Weights 400, 600, 800. Sentence case. No all-caps, no letter-spaced labels, no middle dots, no arrows in button text.

## Shape

Stops are plates with a 6 px radius, stage tools and dialogs 10 px, buttons 6 px. No shadows on things that rest on the panel; only what floats (inspector on phones, menus, dialogs) has one. Lists are rows divided by a groove, not stacks of cards.

## Screens

**Overview** (`/`). One column, most urgent first. *Waiting for you*: each request with its strip, prompt and choices, answered in place. *In progress*: strips that move live, with the current stop and elapsed time. *Flows*: rows with strip, title, description, last result, and Run. An empty section is not drawn; with no flows the page offers Browse packs and Create a flow. With domains and more than eight flows, the flows are grouped under their domains and each group opens; a search lists them flat. A request is headed by the title of its run, with the step under it. A retry that would send something outside again lists what it would send and asks first. The recommended choice is the primary button, and the note is behind Add a note. `needs` keeps its own address for links and shows only the first section.

**Flow** (`/flow?name=`). The stage fills the page, with a toolbar: Edit, YAML, Runs, Run. A long flow opens at a size that can be read, and while steps are out of sight the zoom buttons say `Show all 8 steps` in place of `Fit`. In Edit the graph is changed directly:
- Add a step from a palette of the nine types, in three groups (people and AI, work, data and flow), or from the `+` on a stop and on track (which inserts between), in a list that opens beside the `+`.
- Drag from the edge of a stop to another to connect. A connection backwards becomes a loop and asks for its limit.
- Click a stop or a track to edit it in the inspector, with real fields: provider, model, skills, prompt, output shape, worktree, retries, conditions.
- Drag a stop to place it. Tidy up restores the automatic layout.
- Undo and redo. Problems appear on the stop they belong to while typing. Save is one action, and it writes the same YAML file: comments, key order and keys the editor does not know survive. Save and run saves, then starts.

A flow without inputs starts at once; one with inputs asks for them first.

**Run** (`/run?id=`). The stage lit with the state of the run, the inspector on the right, and the **replay** bar along the bottom: every event on a time axis, one lane per stop, with bars for attempts. Dragging the head shows the run as it was at that moment; Live returns to now. Actions sit in the header; Cancel run asks first, because it stands where Run stood a moment before. The inspector shows output as text and named values, with the raw JSON one click away, and a person's step says what they chose instead of "Succeeded". A step over a list names its items and shows their files, and a failed one offers to retry only what failed. A step with proposals shows them side by side; while a person is to pick, nothing on the page names a model, and its logs are held back. An agent's step lists the tools it used. A question asked by a subflow is answered on the step that started it. A run paused for a provider says so above the graph. An idle stretch over a minute that takes more than a quarter of the run is drawn as a short break in the line.

**Runs** (`/runs`). A dense table with strips, filters by flow and status, grouped by day.

**Domains** (`/domain?name=&screen=`). The entry shows only when the project has a domain; with several, `/domain` lists them. The header has the title, description and run counts, and a tab strip with the screens. A flow page puts the screens its file declares in its own tab strip, after Graph.

- **Board**: columns that scroll sideways, one plate per run: title, flow, state, active step, elapsed time, cost, error. A waiting run is filled and is answered from its card, in a dialog with the same choices as Overview. Empty columns stay, narrow. A phone shows one column, picked from a list that opens on the one that needs a person.
- **Graph**: a flow is its stage, with counts of runs on the stops. A domain draws flows as stops and calls and triggers as track, lit once a run has taken them. A stop opens its flow.
- **Timeline**: a row per run with a bar on a shared time axis and a line for now. The axis starts at the oldest run shown, at most the window.
- **Table**: the columns as declared, with status and a link to the run; it scrolls sideways in its own frame.
- **Needs you**: the rows of Overview.
- **Connectors**: a block per flow, what it touches grouped by kind, each with a mark and OK, Missing or Problem. What is wrong comes first.
- **Metrics**: four figures, a list of each figure against the days before with a verdict in words and the figure that guards it, runs per day as plain bars with a readout for the day pointed at or picked with the arrow keys, and figures by flow.

- **Form**: a page to start a flow from, with an intro, the fields and one button. The latest runs from it are beside it.
- **Documents**: a list on the left and the chosen page on the right, set for reading. A phone shows the list, then the page.
- **Calendar**: a month of days with runs on the day they belong to and, outlined, what a schedule will start. A phone shows an agenda.
- **Dashboard**: other screens of the same owner as blocks, full, half or a third wide, each with a link to its own page. A phone stacks them.

- **Records**: the records of one kind as a board, table, calendar or tree, with Filter and New above it.
- **Figures**: up to six numbers over the records of a kind, then a bar per group or per period. One colour. A group's name and value are text, so the bars are also a table, and the name opens the records it stands for.

What a screen could not work out is one line above it. When a domain has more screens than fit in the strip, All screens lists them.

A list of records is narrowed with Filter: one choice per field that has a few values, a link, or a date (late, past, the next 7 or 30 days, not set). The address holds them, and the ones in use stay in words and go one at a time. A record added from a filtered list starts with its values. A board column says the sum of the first money field, a table has a total under each, and only when every record is there. An open record past a `deadline` says "3 days late" in bold. A table leaves out columns that are empty everywhere; Columns brings them back. Rows can be ticked: change one field of all, copy, or save as CSV. Each is its own change, and a refused one stays ticked with its reason.

**Records** (`/records?kind=&view=`, `/record?id=`). The entry shows only when the project has a kind. The list of kinds comes first when there are several. A board has a column per status or per value of another field: a card is dragged or moved with its Move to menu, moves at once and goes back with a reason if the save is refused. A record's status is not a run's state, so it has no colour. The page of a record shows its fields, its text, what links to it and the runs that touched it; the empty fields are one line. Flows that take a record of this kind start from here, with the record filled in. An empty month offers the nearest one with something in it, and a screen whose filter hides everything says so. Under them, Notes and history: a box for a note and one list, newest first, where a change is a sentence. Edit sends only the fields that changed. When someone else saved meanwhile, the form says which fields they changed, and whether both changed the same one, before it asks what to keep.

**Packs** (`/packs`). Ready-made work for a field, reached from Overview, Domains and Go to. A row says what a pack is for and what it brings, and opens to its flows, records, needs, what it does by itself and the files it would write. Files that differ from the project's stop it, and are named. The packs in the project come first, the others stand in groups by kind of work; the pack of a new field goes into one of them in `packs/model.ts`.

**Settings** (`/settings?section=`). *Spending*: today's cost against the daily cap of everything, each provider, domain and flow, edited in the row. Below, whether an agent at work is stopped at a cap or ends its work first. *Providers*: the ones that work, with their models, and the ones that can be connected with what to run in a terminal. *Roles*: who the agents are, what each may use and the steps that take it. *Evaluations*: a table by model (and prompt, when there are several), then the cases that did not pass everywhere, each opening to the answers side by side with the checks they missed. Run this evaluation shows the calls and the estimate, asks for a limit in dollars and for a yes to calls without a price, and only then starts; while it is at work it says how far it is and what it spent, and Stop keeps what it has. A cost that is not known says so. A result can be held against an earlier one: better, worse, the same, or why it cannot be compared. *Knowledge*: the files, records and past runs that agents can look things up in, added and changed there. *Rules*: which questions are answered without a person, when, how often today, and each answer with its run. *Notices*: quiet hours and the daily digest. A command is never set from the page, and a save that comes too late loads the new settings and says so. *Connections*: outside services, their state, and the flows that use them. The page never asks for a key.

## Reusable parts

Every screen for a new subject is made of these, so a value or a question looks the same everywhere.

- `data/value`: one value of any shape, drawn by its declared look (`title`, `format`, `unit`) or, without one, by what it is. A list of alike objects is a table, an object is named values, text with markdown marks is set as markdown, a diff is coloured lines.
- `data/table`: the one table. It sorts by a column, keeps its header in view, scrolls in its own frame and turns numbers to the right.
- `forms/table-input`: a table in a form, for rows that a program read and a person corrects. Cells of a spreadsheet are pasted from any cell on, a first row with the names of the columns says which goes where, and a CSV file adds rows. What is wrong is said in its cell once the form was sent. A sum stands under amounts only while every one of them can be read. On a phone each row is a list of named values.
- `forms/inputs-form`: the one form. Labels come from `title`, else from the name in plain words. Dates, lists of choices, long text and money each have their control. An input with a `kind` is a record, picked by searching its title; when its `when` reads other inputs, the list follows them.
- `forms/condition-builder`: a condition made of a value, a sign and what it is held against, with "all of" or "any of", said in words by `sayConditions` in `forms/conditions`. An expression it can not hold is edited as text and never rewritten. Rules use it.
- `forms/alike`: "Also answer the 2 others" under a question that waiting items share. Each item gets its own answer, for the question that was read, and the button says the number.
- `blocks/split`: a list and what is picked in it, side by side, or one after the other on a phone. Used by Documents and by the waiting list.
- `blocks/section`: a titled block with an optional link and actions. Used by Overview and by dashboards.

- `blocks/board`: columns of cards of any kind, with drag, a drop hint, narrow empty columns and one column at a time on a phone. Runs and records both use it.
- `blocks/figures` and `blocks/bars`: headline numbers, and bars across or upright. Metrics and Figures both use them.
- `blocks/sheet-tools`: Copy and Save as CSV for any table, and Print. A page that prints is laid out by `styles/print.css` in light, without the chrome, with links written out.
- `edit/file`: the editor of one YAML file, for domains and kinds: a list of parts with order and removal, a form for the part that is picked, the YAML itself, undo, and the choice when the file changed on disk. A new kind of file is a `FileSort` (where it is loaded, checked and saved) and its forms.
- `blocks/filters`: a choice per field and the filters in use. It knows nothing of records.
- `forms/talk`: the conversation of a `chat` step, in the step's panel and among what waits. While it is open there it stays in the list, also when the agent is to speak; the count beside Overview leaves it out.
- `blocks/conversation`: a talk as a log, who and when at the side, with a box to answer. `blocks/compare`: two to five values with a row per field, and a switch for only what differs; without room for columns, on a phone or in a panel, the sides of a field stand under each other. Proposals (`forms/proposals`) and evaluations are made of it. `blocks/tool-call`: what would be sent to a service, before it is.
- `blocks/month`: a month of days, or an agenda on a phone. Runs and records both use it. What lasts several days is a bar (`views/model/stays`), cut straight where it goes on in another week, in the same order in every week; five lie under each other and the rest is behind "more". A list of days shows a stay once, with its dates.
- `records/merge/merge-dialog`: two records as one table with what stays and what goes to the history; the side that stays can be swapped. `records/merge/duplicates` leads to it. There and in the list, Not the same sets a pair apart until one of the two changes.
- `records/late`: beside a date, how late an open record is, or the next date of one that repeats.
- `forms/zone-input`: a time zone by name, with the browser's list. `useClock` says the time there.
- `privacy/forget-dialog`: what forgetting a record takes, keeps and can not reach, before the button. When that changed meanwhile nothing is taken and the new list is shown.
- `records/record-picker`: one record of a kind, held as its id. `records/link-picker` is the same for the link fields of a record, one or many.
- `forms/resend-dialog`: what a retry would send again, for any button that retries.
- `settings/kit`: providers that stopped with the button that lets runs use them again (Overview, Needs you, the run and Settings), services that fail when asked for new items (not counted as a question, since nobody has to answer), a meter against a limit, a line to copy, a fold, a state word with its mark, and links to the flows that use something.
- `blocks/shown-files`: the photos, scans and letters a question is about, between the question and the answer. Pictures and text are drawn, a PDF opens in the browser's viewer, the rest is a download. A file that is missing or changed says so. When a question also has fields, Check side by side opens both in a wide dialog, with the file kept in view; what was typed stays when it closes.
- `forms/doubt`: which values of a form were read with doubt. A dark rule beside the field and a sentence say so, never a colour, until the person changes the value.
- `records/like-offer`: records that may be about the person being typed. In a link field, Use picks one; on a new record of the same kind it only names them, before the button.
- `screens/run/waits`: why something that is due has not started, in one sentence, with a way on when there is something to do.
- `screens/run/agent-log`: what an agent said, as text, and the tools it called, as a quiet list with the newest in view. Under it one line says what it used so far, and one line says why nothing moves: a refused call with the time of the next try, or how long it has been quiet.
- `screens/run/cost-table` and `screens/run/attempts`: what each step cost, and what became of each attempt. An error says what it means first, then what the service said, then where to go.
- `edit/ui/steps`: one form per step type, made of the settings controls. A new step type is a form here and an entry in `edit/model/steps.ts`.

**Go to** (`⌘K` or `Ctrl K`). One field that finds domains and their screens, flows, records (by title, id or anything written in them, six at most), runs and actions (Run a flow, Create a flow, switch theme).

## Behaviour

- A forecast is a guess and says so: "about", "probably". A cap on its way to be reached gets a mark at its row and one sentence above the table; the amounts stay in ink. Nothing is shown with too little history.
- A refusal goes to the field it is about, with the focus, and under the form only when it is about no field on screen.
- One moment of motion: when a stop finishes, its outgoing track fills towards the next stop in 400 ms. The running stop has a slow pulse on its mark. Both are off under reduced motion.
- Everything works by keyboard: arrows walk the graph along the track (with Shift they move the picture), Enter opens the inspector, Escape closes it and goes back to its step (in a field it only leaves the field), Delete removes in Edit, `⌘Z` undoes, `⌘S` saves.
- Phones: the stage runs top to bottom, the inspector is a sheet, touch targets are 44 px, and Edit supports adding, connecting by choosing a target from a list, and editing fields.
- An answer carries the time of the question it was read from. When the question changed, the form starts again and says so, and nothing is sent.
- An error under a field goes as soon as the field is typed in. A comma before one or two digits is a decimal point.
- Destructive actions name what they destroy. A button keeps its name in the message that follows it.
