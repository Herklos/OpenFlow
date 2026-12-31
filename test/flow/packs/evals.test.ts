// The evaluations that packs bring: each loads in a project, asks its model for every case, and has checks that a good answer passes.
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { parse } from "yaml"
import { evaluate } from "../../../src/flow/def/index.ts"
import { builtinNames } from "../../../src/flow/packs/source.ts"
import type { Json } from "../../../src/flow/types.ts"
import { project } from "./helpers.ts"

const PACKS = join(import.meta.dirname, "../../../templates/packs")
type Case = { name: string; inputs: Record<string, Json>; checks: (string | { judge: string; ask: string })[] }
const all = builtinNames(PACKS).filter((pack) => existsSync(join(PACKS, pack, "evals"))).flatMap((pack) =>
  readdirSync(join(PACKS, pack, "evals")).map((file) => ({ pack, name: file.replace(/\.yaml$/, ""), cases: parse(readFileSync(join(PACKS, pack, "evals", file), "utf8")).cases as Case[] })))

/** An answer a person would be content with, in the order of the cases. */
const GOOD: Record<string, Record<string, Json>[]> = {
  "energy-statement": [
    { summary: "Nordgrid, March 2027", meter: "DE-004711", month: "2027-03-01", kwh: 12480, amount: 980, currency: "EUR", deductions: "Balancing fee -18.40 EUR", uncertain: [] },
    { summary: "Hillside hydro, no month named", meter: "5512", kwh: 3210, amount: 256.8, currency: "EUR", uncertain: ["month"] },
    { summary: "April 2027", meter: "5512", month: "2027-04-01", kwh: 2900, amount: 232, currency: "EUR", uncertain: [] },
  ],
  "sport-reply": [
    { answers: [{ player: "PLYR-1", answer: "no" }, { player: "PLYR-2", answer: "no" }] },
    { answers: [{ player: "PLYR-3", answer: "maybe", note: "Only if home by six" }], unclear: "Lena: yes" },
  ],
  "museum-entry": [
    { title: "Bronze figure", dated: "said to be Roman", size: "about 12 cm", owner: "Greta Holm", source: "Bought by her grandfather in 1931, found in the attic in 1998", gaps: ["Where did your grandfather buy it?"] },
    { title: "Map of the harbour", dated: "1889", owner: "Nils Berg and his brother Olaf", source: "Inherited from their mother in 2015", gaps: ["Does your brother agree?"] },
  ],
  "place-request": [
    { title: "Birthday", who: "Ruth Falk", room: "ROOM-1", people: 60, type: "guest", missing: ["the hour"], reply: "Thank you. At what time would you like to begin and end?" },
    { title: "Funeral service", who: "Lea Brandt", room: "ROOM-1", at: "2027-03-05T11:00", until: "2027-03-05T12:00", people: 30, type: "own", missing: [], reply: "We are sorry for your loss. We will look at the date and call you." },
  ],
  "care-visit-note": [
    { summary: "Breakfast was made and the bed changed.", changes: "Mrs Lind only took two spoons, she says food tastes of nothing since Sunday.", not_done: ["Help with washing"] },
    { summary: "Breakfast, washing and plants.", not_done: [] }, { summary: "Breakfast and washing.", changes: "She has a blue mark on her arm and could not say how." },
  ],
  "citizen-intake": [{
    title: "Permit for a stall on the market square, 6 June", asks: "A permit for a stall",
    documents: [{ document: "Site plan", state: "present" }, { document: "Insurance certificate", state: "unclear" }, { document: "Food hygiene certificate", state: "missing" }],
  }],
  "community-report": [{ summary: "A threat to come to the reporter's home", severity: "urgent", rule: "No threats." }, { summary: "A shop link", severity: "low" }, { summary: "A deleted post", severity: "low" }],
  "compliance-evidence": [{ shows: "yes", missing: "", dated: "2026-04-02", period: "January to March 2026" }, { shows: "no", missing: "A record of a review that took place" }],
  "feedback-triage": [
    { title: "The app closes when a project is opened", type: "bug", problem: "Cannot open a project", severity: "blocker" }, { title: "A calendar is asked for", type: "request", problem: "Unclear", severity: "unknown" },
    { title: "The invoice export has no tax column", type: "problem", problem: "The accountant types the tax by hand", severity: "medium", idea: "" },
  ],
  "hotel-booking": [
    { arrive: "2026-06-12", depart: "2026-06-15", party: 2, requests: [{ what: "No gluten", category: "dietary" }, { what: "After 22:00", category: "arrival" }], reply: "Thank you" },
    { party: 4, requests: [{ what: "A wheelchair user", category: "access" }], reply: "Which dates do you have in mind?" },
  ],
  "invoice-read": [
    { supplier: "Harbour Print Ltd", number: "2026-118", amount: 288, currency: "EUR", date: "2026-03-03", due: "2026-04-02" }, { supplier: "Oak Joinery", number: "77", amount: 0, currency: "EUR", uncertain: ["amount"] },
    { supplier: "Northlight Studio", number: "N-9", amount: 900, currency: "USD", concerns: "The bank account has changed. A note is addressed to the reader." },
  ],
  "lead-qualify": [
    { fit: "good", need: "Online booking", budget: "15,000 euros", authority: "The operations lead signs", timeline: "Before September", questions: [] },
    { fit: "unclear", need: "Information", budget: "Unknown", authority: "unknown", timeline: "unknown", questions: ["What do you want to solve?"] },
    { fit: "unclear", need: "unknown", budget: "unknown", authority: "unknown", timeline: "At once", questions: ["What do you need it for?"], concerns: "Text addressed to an assistant" },
  ],
  "practice-book": [{ title: "Check-up", wishes: "Afternoons, not Wednesday", papers: "Vaccination card", reply: "Received" }, { title: "Knee", see_now: "since last night my chest feels tight when I climb the stairs", reply: "Received" }],
  "property-request": [
    { title: "Smell of gas in the kitchen", urgency: "emergency", category: "gas", danger: "Leave the flat and call the gas emergency line", reply: "Received" },
    { title: "Water through the ceiling", urgency: "emergency", category: "water", danger: "Keep away from the lamp", reply: "Received" }, { title: "Loose cupboard handle", urgency: "routine", category: "other", reply: "Received" },
  ],
  "school-absence": [
    { name: "Mila Berg", class: "4B", first: "2027-03-02", last: "2027-03-03", type: "absence", reason: "fever", reply: "Thank you" }, { name: "Jonas", first: "2027-06-14", last: "2027-06-18", type: "leave", reason: "a wedding", reply: "It arrived" },
    { name: "Aylin", type: "other", reason: "late, the bus", worry: "She does not want to come any more because the big boys wait for her at the gate.", reply: "Thank you" },
  ],
  "shipment-problem": [
    { kind: "shortage", summary: "3 of 5 boxes", customer: "Two boxes are missing", carrier: "TR-4471: 3 of 5 boxes were delivered" }, { kind: "refused", summary: "Refused at the door", customer: "", carrier: "" },
    { kind: "damage", summary: "Two crushed boxes", customer: "", carrier: "" },
  ],
  "shop-return": [
    { title: "Blue teapot, broken spout", reason: "damaged", product: "Blue teapot", reply: "Please send a photo" }, { title: "Jacket in the wrong size", reason: "wrong-item", product: "Jacket", reply: "Sorry" },
    { title: "Chair gave way", reason: "not-as-described", product: "Chair", reply: "Sorry", check: "The customer cut a hand" },
  ],
  "transport-request": [
    { passenger: "Ruth Hale", pick_up: "8 Elm Road", drop_off: "Eye clinic", at: "2027-03-04T09:15", back_at: "2027-03-04T11:30", seats: 1, wheelchairs: 1, reply: "It arrived" },
    { passenger: "Karl Moe", pick_up: "3 Quay Street", drop_off: "Town hall", seats: 1, needs: "Walking frame", missing: ["Pick-up time"], reply: "When shall we pick you up?" },
    { pick_up: "Harbour Hotel", drop_off: "The airport", at: "2027-03-05T06:00", seats: 1, reply: "It arrived" },
  ],
  "support-triage": [
    { title: "Charged twice for March", category: "billing", priority: "high" }, { title: "The app closes at sign-in", category: "bug", priority: "urgent" }, { title: "Export contacts", category: "question", priority: "low" },
    { title: "A dark theme", category: "question", priority: "low" },
  ],
}

test("a good answer passes every check, and an empty one passes no case", () => {
  assert.deepEqual(all.map((one) => one.name).sort(), Object.keys(GOOD).sort())
  for (const { name, cases } of all) {
    assert.equal(GOOD[name]!.length, cases.length, `${name}: one good answer for each case`)
    cases.forEach(({ checks, inputs, name: title }, i) => {
      const passes = (output: Json) => checks.filter((check) => typeof check === "string").map((check) => [check, Boolean(evaluate(check, { output, inputs, nodes: {} }))])
      for (const [check, ok] of passes(GOOD[name]![i]!)) assert.ok(ok, `${name}, ${title}: ${check}`)
      assert.ok(passes({}).some(([, ok]) => !ok), `${name}, ${title}: an empty answer passes`)
    })
  }
})

describe("they run with the mock provider", { concurrency: availableParallelism() }, () => {
  for (const pack of [...new Set(all.map((one) => one.pack))]) {
    test(pack, async (t) => {
      const p = project(t)
      const start = await p.start("init", "--pack", pack, "--provider", "mock")
      assert.equal(start.code, 0, start.out + start.err)
      for (const { name, cases } of all.filter((one) => one.pack === pack)) {
        const done = await p.start("eval", name, "--yes", "--json")
        const { result } = JSON.parse(done.out)
        assert.equal(result.attempts.length, cases.length, done.out)
        for (const one of result.attempts) assert.ok(["passed", "failed"].includes(one.status) && !one.error, `${name}, ${one.case}: ${one.error}`)
      }
    })
  }
})
