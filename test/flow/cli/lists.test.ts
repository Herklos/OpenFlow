// A step over a list in the terminal: how far it is while it runs, and what each item said at the end.
import assert from "node:assert/strict"
import { test } from "node:test"
import { project } from "./helpers.ts"

/** A flow of one script over a list. The script is a file, so that its text needs no quoting in YAML. */
const each = (items: string, more = "") => `version: 1
nodes:
  parts: { type: script, sandbox: false, env: { PART: "{{ item }}" }, run: sh part.sh, for_each: { items: "${items}", max_parallel: 1 }${more} }
`

const linesOf = (out: string) => out.trimEnd().split("\n")
const idOf = (out: string) => /^(r-\S+)/m.exec(out)![1]!

test("a long list says how far it is from time to time, and never the same twice", (t) => {
  const p = project(t, { long: each("range(40)") })
  p.write("part.sh", "echo done $PART\n")
  const { code, out, err } = p.cli(["run", "long"])
  assert.equal(code, 0, err)
  const said = linesOf(out).filter((line) => /^ {2}parts/.test(line))
  assert.deepEqual(said, ["  parts started", ...[4, 8, 12, 16, 20, 24, 28, 32, 36].map((n) => `  parts: ${n}/40 items`), "  parts succeeded  40/40 items"])
})

test("a list whose items all passed shows a few, by name, with their last words, and a count", (t) => {
  const p = project(t, { few: each("['cli', 'docs', 'run', 'web', 'def', 'ops', 'app']") })
  p.write("part.sh", `case $PART in
  cli) printf 'TAP version 13\\n# Subtest: a\\nok 1 - a\\n1..1\\n# tests 12\\n# suites 0\\n# pass 12\\n# fail 0\\n# duration_ms 99.5\\n' ;;
  docs) printf 'first\\nall \\033[32mgood\\033[0m\\n-----\\n\\n' ;;
  run) echo 'only a warning' >&2 ;;
  web) ;;
  *) echo "$PART is fine" ;;
esac
`)
  const { code, out, err } = p.cli(["run", "few"])
  assert.equal(code, 0, err)
  const words = ["parts: 7/7 items", "  item 0 (cli): tests 12, pass 12, duration_ms 99.5", "  item 1 (docs): all good", "  item 2 (run): only a warning", "  item 3 (web)", "  item 4 (def): def is fine", "  and 2 more passed"]
  const id = idOf(out)
  assert.deepEqual(linesOf(out).slice(linesOf(out).indexOf(`${id} succeeded`) + 1), words)
  assert.ok(p.cli(["status", id]).out.includes(["outputs:", ...words.map((line) => `  ${line}`)].join("\n")), "status says the same")
})

test("the answer of a script is shown as it is, cut to one line", (t) => {
  const p = project(t, { answers: each("[1, 2]", ", output_as: json, output: { type: object }") })
  p.write("part.sh", `[ $PART = 1 ] && echo '{"ok": true}' || echo "{\\"text\\": \\"$(printf 'x%.0s' $(seq 400))\\", \\"n\\": 1}"\n`)
  const { out } = p.cli(["run", "answers"])
  assert.match(out, /^ {2}item 0 \(1\): \{"ok":true\}$/m)
  assert.match(out, /^ {2}item 1 \(2\): \{"text":"x+\.\.\.$/m)
  assert.ok(linesOf(out).every((line) => line.length < 230))
})

test("a failed item is said at once with its name and why, and at the end with the command for its log", (t) => {
  const p = project(t, { mixed: each("['cli', 'docs', 'run']"), kept: each("['cli', 'docs', 'run']", ", allow_failed: true").replace(", max_parallel: 1 }, allow_failed: true", ", max_parallel: 1, allow_failed: true }") })
  p.write("part.sh", "[ $PART = docs ] && { echo 'a link is broken' >&2; exit 3; }\necho $PART passed\n")
  const { code, out } = p.cli(["run", "mixed"])
  assert.equal(code, 1)
  const id = idOf(out)
  const why = out.match(/item 1 \(docs\) failed: .*a link is broken/g)!
  const log = `openflow log ${id} parts --index 1`
  assert.deepEqual(linesOf(out).slice(1), [
    "  parts started",
    "  parts: 1/3 items",
    `  parts: ${why[0]}`,
    "  parts failed  2/3 items",
    linesOf(out)[5],
    `${id} failed`,
    "parts: 2/3 items",
    `  ${why[0]}  (${log})`,
    "  item 0 (cli): cli passed",
    "  item 2 (run): run passed",
    `see why with: ${log}`,
  ])
  assert.ok(p.cli(["status", id]).out.includes(`${why[0]}  (${log})`), "in the words of status")
  assert.match(p.cli(["log", id, "parts", "--index", "1"]).out, /a link is broken/)

  // Allowed to fail: the run succeeds, and status names the failed item once.
  const kept = p.cli(["run", "kept"])
  assert.equal(kept.code, 0, kept.err)
  assert.match(kept.out, /^parts: 2\/3 items\n {2}item 1 \(docs\) failed: .*--index 1\)\n {2}item 0 \(cli\): cli passed$/m)
  assert.equal(p.cli(["status", idOf(kept.out)]).out.match(/item 1 \(docs\) failed/g)!.length, 1)

  // Tried again, the run counts on from the items it kept.
  p.write("part.sh", "echo $PART passed\n")
  const again = p.cli(["retry", id])
  assert.equal(again.code, 0, again.err)
  assert.match(again.out, /parts started[^\n]*\n {2}parts succeeded {2}3\/3 items\n/)
})

test("an attempt that is made again is not a failed item", (t) => {
  const p = project(t, { again: each("['cli']", ", retry: { max: 1, delay_ms: 0 }") })
  p.write("part.sh", "[ -f tried ] && echo fine && exit 0\ntouch tried\necho busy >&2\nexit 1\n")
  const { code, out, err } = p.cli(["run", "again"])
  assert.equal(code, 0, err)
  assert.match(out, /^ {2}parts: item 0 \(cli\) attempt 1 failed: .*busy$/m)
  assert.doesNotMatch(out, /\(cli\) failed/)
})

test("--json prints what it did: the whole results, and nothing of how far a list is", (t) => {
  const p = project(t, { few: each("['cli', 'docs']") })
  p.write("part.sh", "echo one\necho $PART\n")
  const { code, out, err } = p.cli(["run", "few", "--json"])
  assert.equal(code, 0, err)
  const { run, ...rest } = JSON.parse(out)
  const gave = (part: string) => ({ stdout: `one\n${part}\n`, stderr: "", exit_code: 0 })
  assert.deepEqual(rest, { flow: "few", status: "succeeded", outputs: { parts: [gave("cli"), gave("docs")] }, needs: [] })
  assert.deepEqual(linesOf(err), [`${run} few`, "  parts started", "  parts succeeded", "  run succeeded"])
})
