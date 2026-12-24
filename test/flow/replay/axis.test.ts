import assert from "node:assert/strict"
import { test } from "node:test"
import { BREAK_PX, buildAxis, type Axis } from "../../../apps/openflow/src/replay/model/axis.ts"

/** A line from stretches of [seconds, whether something was working]. */
function line(...parts: [number, boolean][]) {
  const times = [0]
  for (const [s] of parts) times.push(times[times.length - 1]! + s * 1000)
  return { times, working: [...parts.map(([, w]) => w), false], end: times[times.length - 1]! }
}

/** No holes: the segments run from 0 to 1, each with some width, and time comes back from place. */
function whole(axis: Axis) {
  assert.equal(axis.segments[0]!.x0, 0)
  assert.equal(axis.segments.at(-1)!.x1, 1)
  axis.segments.forEach((s, i) => {
    assert.ok(s.x1 > s.x0)
    if (i) assert.ok(Math.abs(s.x0 - axis.segments[i - 1]!.x1) < 1e-9)
    const mid = (s.t0 + s.t1) / 2
    assert.ok(Math.abs(axis.toT(axis.toX(mid)) - mid) < 1)
  })
}

const px = (axis: Axis, s: { x0: number; x1: number }, width: number) => Math.round((s.x1 - s.x0) * width)

test("a short wait is drawn at scale, however large its share", () => {
  const axis = buildAxis(line([1.7, true], [33, false]), 1000)
  assert.equal(axis.breaks.length, 0)
  assert.ok(Math.abs(axis.toX(1700) - 1.7 / 34.7) < 1e-9)
})

test("a wait over a minute but a small part of the run is drawn at scale", () => {
  assert.equal(buildAxis(line([600, true], [90, false], [600, true])).breaks.length, 0)
})

test("a long wait is a break of fixed width at any width of the line", () => {
  for (const width of [220, 390, 820, 1280]) {
    const axis = buildAxis(line([1.7, true], [3600, false], [1, true]), width)
    whole(axis)
    assert.equal(axis.breaks.length, 1)
    assert.equal(px(axis, axis.breaks[0]!, width), BREAK_PX)
    assert.ok(1 - axis.breaks[0]!.x1 >= 15 / width, "the line goes on past the break")
  }
})

test("a break that ends the line leaves the head clear of its strokes", () => {
  const axis = buildAxis(line([1.7, true], [3600, false]), 390)
  whole(axis)
  assert.equal(px(axis, axis.breaks[0]!, 390), BREAK_PX + 16)
})

test("two breaks keep enough line between them for their labels", () => {
  const axis = buildAxis(line([60, true], [3600, false], [0.01, true], [3600, false], [60, true]), 600)
  whole(axis)
  const [a, b] = axis.breaks
  assert.ok((b!.x0 - a!.x1) * 600 >= 43.9)
})

test("with hardly any activity there is nothing to give the width to, so it stays at scale", () => {
  const axis = buildAxis(line([0.01, true], [3600, false]))
  assert.equal(axis.breaks.length, 0)
  whole(axis)
})
