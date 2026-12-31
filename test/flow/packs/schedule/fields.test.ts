// Energy, sport, museums and places: an open question holds back no later one, is not asked twice, and a change of a record starts what it should.
import assert from "node:assert/strict"
import { test } from "node:test"
import { schedule } from "./helpers.ts"

/** The first input of every run of `flow` that asks something, itself or through a flow it called. */
const asked = (s: Awaited<ReturnType<typeof schedule>>, flow: string) => s.needs().flatMap((need) => {
  const run = s.host.engine.get(need.run)!
  const of = run.flow === flow ? run : run.parent && s.host.engine.get(run.parent.run)
  return of?.flow === flow ? [Object.values(of.inputs)[0]] : []
}).sort()

test("a statement that is missing is asked about beside one nobody has answered", { timeout: 60_000 }, async (t) => {
  const s = await schedule(t, ["energy"], "2027-02-28T06:00:00Z")
  await s.known(["energy-owed"])
  s.create("energy-plant", { title: "Barn roof", status: "running", fields: { meter: "4711" } })
  const month = (of: string) => s.create("energy-month", { title: `Barn roof, ${of}`, status: "metered", fields: { plant: "PLNT-1", month: `${of}-01`, metered: 100 } })
  month("2026-12")
  await s.at("2027-03-01T09:00:00Z", ["energy-owed"])
  assert.deepEqual(asked(s, "energy-chase"), ["EMON-1"])
  month("2027-01")
  await s.at("2027-03-22T09:00:00Z", ["energy-owed"])
  assert.deepEqual(asked(s, "energy-chase"), ["EMON-1", "EMON-2"], "December is not asked about twice")
  await s.answer("energy-chase", "EMON-1", "later")
  await s.at("2027-03-29T09:00:00Z", ["energy-owed"])
  assert.deepEqual(asked(s, "energy-chase"), ["EMON-2"], "not again in the same month")
  await s.at("2027-04-05T09:00:00Z", ["energy-owed"])
  assert.deepEqual(asked(s, "energy-chase"), ["EMON-1", "EMON-2"], "but in the next")
})

test("a stop is asked about when it is written down, and an answer after it was closed changes nothing", { timeout: 60_000 }, async (t) => {
  const s = await schedule(t, ["energy"], "2027-02-28T06:00:00Z")
  s.create("energy-plant", { title: "Hill", status: "running", fields: { meter: "1" } })
  s.create("energy-stop", { title: "Hill", status: "suspected", fields: { plant: "PLNT-1", from: "2027-02-27" } })
  await s.until(() => s.says().length === 1, "the question")
  s.update("energy-stop", "ESTP-1", { status: "over" })
  await s.answer("energy-stop", "ESTP-1", "stands", { cause: "fault", from: "2027-02-27" })
  assert.equal(s.get("energy-stop", "ESTP-1").status, "over")
})

test("a squad is asked for each morning, and at once when a player of it is hurt", { timeout: 60_000 }, async (t) => {
  const s = await schedule(t, ["association", "sport"], "2027-02-28T06:00:00Z")
  await s.known(["sport-squads"])
  s.create("sport-team", { title: "Women 1" })
  for (const name of ["Lena Voss", "Nora Berg"]) s.create("sport-player", { title: name, fields: { name, team: "TEAM-1" } })
  const match = (title: string, at: string) => s.create("sport-match", { title, status: "asked", fields: { team: "TEAM-1", at } })
  match("First", "2027-03-03T19:00")
  for (const player of ["PLYR-1", "PLYR-2"]) s.create("sport-answer", { title: player, status: "yes", fields: { match: "MTCH-1", player } })
  await s.at("2027-03-01T10:00:00Z", ["sport-squads"])
  match("Second", "2027-03-05T19:00")
  await s.at("2027-03-02T10:00:00Z", ["sport-squads"])
  assert.equal(s.says().length, 2, "each match once")
  await s.answer("sport-squad", "MTCH-1", "pick", { squad: "PLYR-1, PLYR-2" })
  s.update("sport-match", "MTCH-2", { status: "cancelled" })
  await s.answer("sport-squad", "MTCH-2", "pick", { squad: "PLYR-1" })
  assert.deepEqual(["MTCH-1", "MTCH-2"].map((id) => s.get("sport-match", id).status), ["picked", "cancelled"])
  const done = await s.host.engine.apply({ type: "start", flow: "sport-out", inputs: { player: "PLYR-2", why: "injury" } })
  assert.ok(done.ok, JSON.stringify(done))
  await s.until(() => s.says().length === 1, "the squad to be asked for again")
  assert.match(s.says()[0]!, /First/)
  assert.match(s.says()[0]!, /Can play:\s+- PLYR-1 [^]*Perhaps[^]*Must not play[^]*- PLYR-2 /, "whoever is hurt is not among those who can play, though they said yes")
  assert.equal(s.says()[0]!.match(/PLYR-2/g)!.length, 1)
  assert.deepEqual(s.get("sport-match", "MTCH-1").fields.squad, ["PLYR-1"])
})

test("a loan and an exhibition are asked about on their day, one beside the other", { timeout: 60_000 }, async (t) => {
  const s = await schedule(t, ["museum"], "2027-02-28T06:00:00Z")
  await s.known(["museum-day"])
  s.create("museum-object", { title: "Bowl", status: "collection", fields: { place: "Room 1" } })
  const loan = (partner: string, from: string) => s.create("museum-loan", { title: partner, status: "agreed", fields: { partner, direction: "out", objects: ["OBJ-1"], from, until: "2027-09-01" } })
  loan("City Museum", "2027-03-04")
  await s.at("2027-03-01T08:00:00Z", ["museum-day"])
  assert.deepEqual(asked(s, "museum-loan-start"), ["MLON-1"])
  s.create("museum-exhibition", { title: "Clay", status: "planned", fields: { place: "Hall", from: "2027-03-03", until: "2027-06-01", objects: ["OBJ-1"] } })
  await s.at("2027-03-02T08:00:00Z", ["museum-day"])
  assert.deepEqual([asked(s, "museum-loan-start"), asked(s, "museum-exhibition-day")], [["MLON-1"], ["MEXH-1"]])
  await s.answer("museum-exhibition-day", "MEXH-1", "later", { ask_on: "2027-03-04" })
  await s.at("2027-03-03T08:00:00Z", ["museum-day"])
  assert.deepEqual(asked(s, "museum-exhibition-day"), [])
  await s.at("2027-03-04T08:00:00Z", ["museum-day"])
  assert.deepEqual([asked(s, "museum-loan-start"), asked(s, "museum-exhibition-day")], [["MLON-1"], ["MEXH-1"]], "again on the day that was said")
})

test("a regular use is booked four weeks ahead, and who serves is asked for when a booking is near", { timeout: 60_000 }, async (t) => {
  const now = new Date()
  const day = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10)
  const s = await schedule(t, ["places"], now.toISOString())
  s.create("place-room", { title: "Hall", status: "open" })
  s.create("place-regular", { title: "Choir", status: "running", fields: { room: "ROOM-1", first: `${day(20)}T19:00`, ends: "21:00", every: "week", until: day(20) } })
  await s.until(() => s.get("place-booking", "PBKG-1"), "the booking")
  assert.equal(s.get("place-booking", "PBKG-1").fields.at, `${day(20)}T19:00`)
  s.create("place-booking", { title: "Service", status: "confirmed", fields: { room: "ROOM-1", at: `${day(6)}T10:00`, until: `${day(6)}T11:00`, roles: "Reader\nMusic" } })
  await s.until(() => asked(s, "place-roster").length === 1, "the question who serves")
  s.update("place-duty", "PDTY-2", { status: "dropped" })
  await s.answer("place-roster", "PBKG-2", "keep", { names: [{ id: "PDTY-1", title: "Reader", who: "Ruth" }, { id: "PDTY-2", title: "Music", who: "Tom" }] })
  assert.deepEqual(["PDTY-1", "PDTY-2"].map((id) => s.get("place-duty", id).status), ["taken", "dropped"])
})
