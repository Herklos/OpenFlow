import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate } from "../../../src/flow/def/expr-eval.ts"
import { atTime } from "../../../src/flow/def/functions/clock.ts"

const run = (expr: string, scope: Record<string, unknown> = {}) => evaluate(expr, scope)
const zone = (tz: string, fn: () => void) => {
  const before = process.env.TZ
  process.env.TZ = tz
  try { fn() } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
}

test("lists and numbers", () => {
  const rows = [{ t: "b", n: 2 }, { t: "a", n: 1 }, { t: "b", n: null }]
  assert.equal(run("sum(pluck(rows, 'n'))", { rows }), 3)
  assert.equal(run("avg(pluck(rows, 'n'))", { rows }), 1.5)
  assert.equal(run("max(3, 9, 1)"), 9)
  assert.equal(run("min([])"), null)
  assert.equal(run("round(1.005, 2)"), 1.01)
  assert.equal(run("round(-2.5)"), -3)
  assert.deepEqual(run("pluck(sort_by(rows, 'n'), 't')", { rows }), ["a", "b", "b"])
  assert.deepEqual(run("keys(group_by(rows, 't'))", { rows }), ["b", "a"])
  assert.equal(run("len(where(rows, 't', 'b'))", { rows }), 2)
  assert.deepEqual(run("unique(concat([1, 2], [2], null))"), [1, 2])
  assert.deepEqual(run("range(3)"), [0, 1, 2])
  assert.deepEqual(run("values(merge(a, b))", { a: { x: 1 }, b: { x: 2, y: 3 } }), [2, 3])
  assert.equal(run("replace('a.b.c', '.', '-')"), "a-b-c")
  assert.equal(run("slug('  Déjà vu, again! ')"), "deja-vu-again")
  assert.equal(run("number(' 12.5 ')"), 12.5)
  assert.equal(run("number('')"), null)
})

test("a failure names the function, and nothing inherited is reachable", () => {
  for (const expr of ["sum('a')", "sum(['a'])", "range(10001)", "range(-1)", "number('1,5')", "round(1, 99)", "add_days('soon', 1)", "max(1, 'a')", "merge([1])"]) {
    assert.throws(() => run(expr), new RegExp(`^ExprError: ${expr.split("(")[0]}\\(\\)`), expr)
  }
  assert.throws(() => run("pluck(x, 'a')", { x: Array(10_001).fill(1) }), /pluck\(\) takes at most 10000 items/)
  assert.deepEqual(run("pluck([m], '__proto__')", { m: {} }), [null])
  assert.deepEqual(run("pluck([m], 'constructor.name')", { m: {} }), [null])
  assert.equal(run("group_by([m], 'k').__proto__[0].k", { m: { k: "__proto__" } }), "__proto__")
  assert.equal(({} as Record<string, unknown>).k, undefined)
})

test("an unknown function and a wrong argument count are said at parse time", () => {
  assert.throws(() => run("summ([1])"), /unknown function "summ".*sum/)
  assert.throws(() => run("today(1)"), /today\(\) takes 0 argument/)
  assert.throws(() => run("add_days('2026-01-01')"), /add_days\(\) takes 2/)
})

test("the clock is the one given with the scope", () => {
  zone("UTC", () => {
    const scope = atTime({}, "2026-03-05T22:30:00.000Z")
    assert.equal(run("today()", scope), "2026-03-05")
    assert.equal(run("now()", scope), "2026-03-05T22:30:00+00:00")
  })
})

test("calendar days across month ends, leap days and daylight saving", () => {
  zone("Europe/Paris", () => {
    assert.equal(run("add_days('2026-01-31', 1)"), "2026-02-01")
    assert.equal(run("add_days('2028-02-28', 1)"), "2028-02-29")
    assert.equal(run("add_days('2026-02-28', 1)"), "2026-03-01")
    assert.equal(run("days_between('2026-03-28', '2026-03-30')"), 2)
    assert.equal(run("add_days('2026-03-28T09:00', 1)"), "2026-03-29T09:00:00+02:00")
    assert.equal(run("add_days('2026-10-24T09:00', 1)"), "2026-10-25T09:00:00+01:00")
    assert.equal(run("date('2026-01-31T23:30:00Z')"), "2026-02-01")
    assert.equal(run("format_date('2026-03-05', 'EEE d MMMM yyyy [at] HH:mm')"), "Thu 5 March 2026 at 00:00")
    assert.throws(() => run("date('2026-02-30')"), /date\(\) cannot read/)
  })
  zone("America/Santiago", () => assert.equal(run("add_days('2026-09-05', 1)"), "2026-09-06"))
})

test("add_months keeps the end of a month inside the month", () => {
  assert.equal(run("add_months('2027-01-31', 1)"), "2027-02-28")
  assert.equal(run("add_months('2028-01-31', 1)"), "2028-02-29")
  assert.equal(run("add_months('2027-03-31', -1)"), "2027-02-28")
  assert.equal(run("add_months('2027-12-15', 3)"), "2028-03-15")
  assert.match(String(run("add_months('2027-01-31T09:30', 1)")), /^2027-02-28T09:30:00/)
  assert.equal(run("add_months(null, 1)"), null)
  assert.throws(() => run("add_months('2027-01-01', 1.5)"), /add_months\(\)/)
})

test("working hours are said like working days: a missing date gives nothing, a wrong one names the function", () => {
  // Monday to Friday without `hours`: 2026-03-07 is a Saturday.
  assert.equal(run("workhours_between('2026-03-06T23:00', '2026-03-09T01:00')"), 2)
  assert.equal(run("workhours_between(null, '2026-03-09')"), null)
  assert.match(String(run("add_workhours('2026-03-07', 0.5)")), /^2026-03-09T00:30:00[+-]\d\d:\d\d$/)
  assert.throws(() => run("add_workhours('2026-03-07', 'one')"), /add_workhours\(\) needs a number/)
  assert.throws(() => run("add_workhours('2026-03-07')"), /add_workhours\(\) takes 2/)
})
