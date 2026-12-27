# Runs with real models

What OpenFlow did with a paid model, what it cost, and what was changed because of it. First round: 27 December 2026, OpenFlow 0.19.0, opencode 2.6.7, xAI (Grok 4.3 and Grok 4.7), on Linux. A relay between opencode and xAI noted what xAI said each call cost.

## Is the cost right?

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

## Open

- A cap that stops an agent between two of its calls (part M of the roadmap). The figures above speak for doing so by default.
- An estimate for calls that were stopped, so that a cap does not take them for free.
- With only one provider, the built-in flows with a reviewer cannot run as they are. For these runs two Grok models were named apart under `families:`; that keeps two different models, not two makers.
- 21 steps of the packs still open a file themselves. A `file` node before them would let them go without tools too.
- Claude, OpenAI and Mistral have not been tried, nor has macOS.
