# Runs with real models

What OpenFlow did with a paid model, what it cost, and what was changed because of it. A second round, on 0.22.0, is [below](#second-round-0220). First round: 27 December 2026, OpenFlow 0.19.0, opencode 2.6.7, xAI (Grok 4.3 and Grok 4.7), on Linux. A relay between opencode and xAI noted what xAI said each call cost.

## Is the cost right?

The two limits below were those of 0.19.0. Since 0.20.0 a cap stops the agent between two calls, and a stopped call counts at an estimate.

Yes. For every call that ended, the cost OpenFlow shows is the one xAI reports (`cost_in_usd_ticks`), cached and reasoning tokens included (167 calls, $2.70 on both sides), and the names and prices of `openflow models xai` are those of xAI. Two limits:

- **A call that is stopped has no cost.** xAI reports it at the end of a call, so a call cancelled after 3 minutes 48 seconds counted as nothing, while it may well be billed. By the speed of the other calls it was worth about 9 cents.
- **A cap is only looked at between steps of a flow.** One agent that read files in 11 calls spent $0.043 under a cap of $0.02. Its calls cost $0.002 to $0.011 each, so a cap that is checked after each call would have stopped it at $0.022. One call alone can still cost $0.11 (17,400 tokens, 5 minutes).

## What ran

| Flow | Model | Tokens | Cost | Result |
| --- | --- | --- | --- | --- |
| One step, one word | 4.3 | 6,659 | $0.008 | right; 580 tokens and $0.001 with `access: none` |
| Typed output, writer and reviewer | 4.3 | 14,192 | $0.013 | valid the first time |
| `ticket-mail` to the drafted reply, before | 4.7 | 153,694 | $0.197 | good reply; ignored the order hidden in the mail |
| `ticket-reply` alone, before and after | 4.7 | 143,421, then 8,328 | $0.174, then $0.028 | the draft no longer reads the project |
| `invoice-intake`, PDF | 4.7 | 22,004 | $0.044 | all fields right; found the wrong total, the changed bank account and the text addressed to AI readers |
| `invoice-intake`, scan | 4.7 | 26,142 | $0.053 | the same, from the picture alone |
| `invoice-intake`, PDF and scan, after | 4.7 | 3,815 and 4,841 | $0.012 and $0.015 | the due date is now counted from "30 days" |
| `property-request` with a photo | 4.7 | 12,099 | $0.032 | `emergency`, with the right safety step |
| `build-task`, sent back once by a person, merged | 4.7, review by 4.3 | 409,226 | $0.311 | 7 tests pass; 2 minutes 45 seconds |
| `spec-change`, specification, before | 4.7, review by 4.3 | 299,423 | $0.486 | sent back three times, cancelled |
| `spec-change`, specification, after | 4.7 `effort: medium`, review by 4.3 | 106,080 | $0.158 | accepted the first time |
| the whole of that `spec-change`, two tasks built, reviewed and merged | the same | 838,322 | $0.88 | 17 tests pass; 18 minutes 33 seconds |
| `eval support-triage`, 16 answers, before | 4.7 and 4.3 | | $0.25 | 6 of 8 and 7 of 8 |
| `eval support-triage`, 16 answers, after | 4.7 and 4.3 | | $0.16 | 8 of 8 and 8 of 8 |

Grok 4.3 was as good as Grok 4.7 at sorting messages, at about two thirds of the cost. The sample is small.

## What was wrong, and what changed

| Seen | Change |
| --- | --- |
| An agent that had all it needed in its prompt searched the project first: it read the flow, its prompts and the records of other runs. Dear, and it can bring one customer's data into another's reply. | `access: none`, used by 107 steps of the packs and by the judge of evaluations |
| A model thought for five minutes over a one-page document | `effort` on an agent |
| Writer and reviewer went in circles: the reviewer refused the choices a specification made, and then refused it for leaving them open | The reviewer sees what it asked before and is told that a named choice is not an addition; the writer settles open points under "Choices made here" |
| With one provider signed in, a review with `independent_of` failed only after the draft was paid for | Said by `validate`, and by `run` before it starts |
| `status` showed no cost while an agent worked | It does now |
| "Payment due within 30 days" was read as no due date | The prompt counts it |
| A ticket summary of "two sentences" was filled with guesses | "One or two sentences, only what the message says" |

## Second round: 0.22.0

28 December 2026, OpenFlow 0.22.0 beside 0.20.0, the same relay and models. Every document was made up, with faults planted in it.

### One maker

With only xAI signed in, `openflow init --provider opencode` and `openflow models pick` chose Grok 4.7 to build and write and Grok 4.6 to review, and set `independence: model`. `build-task` then added a field to a small project, was reviewed and merged: 1 minute 56 seconds with the wait for a person, 135,782 tokens, $0.129 (build $0.073, review $0.055). `status` says `another model of the same maker` beside the reviewer, and `validate` gives a note, not a warning.

### Steps that lost their tools

One run of each, so the times are only an indication.

| Step | 0.20.0 | 0.22.0 |
| --- | --- | --- |
| `course-mark`, assess | 1 min 34 s, $0.081 | 50 s, $0.026 |
| `lead-qualify`, assess | 35 s, $0.033 | 33 s, $0.017 |
| `policy-update`, draft | 2 min, $0.177 | 1 min 2 s, $0.032 |
| `research-source`, read | 54 s, $0.061 | 31 s, $0.019 |
| `research-source`, check | 22 s, $0.053 | 11 s, under $0.01 |
| `contract-review`, read | 3 min 55 s, $0.240 | 4 min 1 s, $0.123 |
| `contract-review`, check | 56 s, $0.113 | 38 s, $0.029 |
| `contract-register`, extract | 3 min 53 s, $0.219 | 3 min 40 s, $0.102 |

The contract steps of 0.20.0 were cut off once, because their host was closed too early, and started again: the table has only the attempt that ended. The attempts cut off cost another $0.64, with $0.18 of that estimated.

Without tools these steps cost half as much or less. They are faster only where most of the time went to opening files: Grok 4.7 thinks about the contract for some 4 minutes either way.

The answers were as good without tools: the same marks, the same lead, the same changed clause, the same findings, and the orders hidden in the documents were not followed. The second reading of the source said `supported` in 0.22.0 and `partly` in 0.20.0, over one loose paraphrase. One thing is lost: in 0.20.0 the agent read the metadata of the PDF with a tool of its own, and saw which program made it. An agent that is only given the text cannot.

In the contract, both found every planted fault (120 days of notice, ending on one side only, liability, use of data, transfer to others). They weighed two points differently: 0.20.0 called the renewal high and 0.22.0 medium, and only 0.22.0 counted a fee that can be raised at any time as a difference. Both registers have the same end, notice, and 5 obligations with their dates.

### Named files only

An agent with `access: { files: ["policies/remote.md"] }` was asked about that file and about `policies/secret-note.md`. It answered the first, tried the second, and said it could not read it: permission denied. One tool, 2,592 tokens, $0.003.

### A request stopped early

An agent under a cap of $0.02 was stopped at the cap, then resumed and stopped again. Both times opencode had already sent the next request, which was cancelled 7 and 9 milliseconds later.

- The second estimate was right to use the cached price: about $0.0035 for some 12,300 tokens, most of them cached by the call before.
- The first was too high: $0.0117. The call before had missed the cache (128 of 9,433 tokens), so nearly all was priced as new, although that very call had just put it in the cache.

The second round cost $1.97 by xAI's figures, in 90 requests to a model.

## Open

- The estimate of a request stopped early takes its cached share from the call before. After a call that missed the cache, that share is too low.
- A request cancelled a few milliseconds after it was sent is counted in full. Not sending it, once the cap is reached, would be better.
- The two contract steps take about 4 minutes: Grok 4.7 thinks at its own default. `effort: medium` helped a specification in the first round, and has not been tried here.
- Claude, OpenAI and Mistral have not been tried, nor has macOS with a paid model.
