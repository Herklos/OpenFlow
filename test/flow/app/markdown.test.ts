import { test } from "node:test"
import assert from "node:assert/strict"
import { markdown } from "../../../apps/openflow/src/ui/markdown.ts"
import { logAdds } from "../../../apps/openflow/src/model/timeline.ts"

type Element = { type: string; props: Record<string, unknown> & { children?: unknown } }

/** The rendered tree as short markup, to compare by eye. */
function show(node: unknown): string {
  if (Array.isArray(node)) return node.map(show).join("")
  if (typeof node === "string") return node
  if (!node) return ""
  const { type, props } = node as Element
  const href = typeof props.href === "string" ? ` ${props.href}` : ""
  return `<${type}${href}>${show(props.children)}</${type}>`
}

test("headings, bold, code and lists", () => {
  assert.equal(show(markdown("# Audit\n\nIs **this** `ok`?\n- one\n- two\n\n3. three")),
    "<h4>Audit</h4><p>Is <strong>this</strong> <code>ok</code>?</p><ul><li>one</li><li>two</li></ul><ol><li>three</li></ol>")
  assert.equal(show(markdown("```sh\n**raw** <b>\n```")), "<pre><code>**raw** <b></code></pre>")
  assert.equal(show(markdown("```\nnever closed")), "<pre><code>never closed</code></pre>")
})

test("only https links become links, and html stays text", () => {
  assert.equal(show(markdown("[a](https://example.com/x)")), "<p><a https://example.com/x>a</a></p>")
  for (const text of ["[a](javascript:alert(1))", "[a](http://example.com)", "[a](data:text/html,x)", "<img src=x onerror=alert(1)>"]) {
    assert.equal(show(markdown(text)), `<p>${text}</p>`)
  }
})

test("a log is worth showing only when it says more than the output", () => {
  assert.equal(logAdds("a\nwarn\nb\n", { stdout: "a\nb\n", stderr: "warn\n", exit_code: 0 }), false)
  assert.equal(logAdds('{"n": 1}\n', { n: 1 }), false)
  assert.equal(logAdds("[text] done\n", { text: "done" }), false)
  assert.equal(logAdds("[tool] read\n[text] done\n", { text: "done" }), true)
  assert.equal(logAdds("a\na\n", { stdout: "a\n", stderr: "" }), true)
  assert.equal(logAdds("", { n: 1 }), false)
})

test("tables, quotes, rules, nesting and emphasis", () => {
  assert.equal(show(markdown("a | b\n--|:-:\n1 | x\\|y\n\nafter")),
    "<div><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>x|y</td></tr></tbody></table></div><p>after</p>")
  assert.equal(show(markdown("> said\n> - so\n\n---")), "<blockquote><p>said</p><ul><li>so</li></ul></blockquote><hr></hr>")
  assert.equal(show(markdown("- one\n  - inner\n    1. deeper\n- two")), "<ul><li>one<ul><li>inner</li><li>deeper</li></ul></li><li>two</li></ul>")
  assert.equal(show(markdown("*a* and _b_, not snake_case_name or 2 * 3 * 4")), "<p><em>a</em> and <em>b</em>, not snake_case_name or 2 * 3 * 4</p>")
  assert.equal(show(markdown("![pic](https://example.com/p.png) ![](http://x.test/p.png)")), "<p><a https://example.com/p.png>pic</a> ![](http://x.test/p.png)</p>")
})

test("hostile text is read in little time", () => {
  const started = Date.now()
  for (const text of [">".repeat(20_000), "*a ".repeat(20_000), "_a ".repeat(20_000), "[".repeat(20_000), "|".repeat(20_000) + "\n" + "|-".repeat(20_000), "- ".repeat(20_000) + "x", "`".repeat(20_000)]) markdown(text)
  assert.ok(Date.now() - started < 3000)
})
