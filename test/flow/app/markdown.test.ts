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
