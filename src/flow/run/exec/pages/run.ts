// `pages:`: an http node asks page after page and joins their lists. A list cut short never passes for the whole.
import { ConnectError } from "../../../connect/error.ts"
import { mask, maskData } from "../../../connect/mask.ts"
import { linkNext } from "../../../connect/pages.ts"
import { addQuery } from "../../../connect/template.ts"
import { evaluate, validateOutput } from "../../../def/index.ts"
import type { HttpNode, Json } from "../../../types.ts"
import type { ConnectJob, prepare } from "../http.ts"
import { fail, messageOf, type Outcome } from "../outcome.ts"

const MAX_ITEMS = 10_000
const MAX_BYTES = 50 * 1024 * 1024

type Ready = ReturnType<typeof prepare>
/** One page: where it is asked, and who takes its answer once the status is fine. */
export type Page = { ready: Ready; took: (status: number, headers: Record<string, string>, body: Json | undefined, url: URL, size: number) => Outcome }

function value(key: string, expression: string, scope: Record<string, unknown>): Json {
  try { return evaluate(expression, scope) } catch (e) {
    throw new ConnectError("bad_expression", `pages.${key}: ${messageOf(e)}`, false)
  }
}

function got(found: Json): string {
  if (found === null) return "null"
  if (Array.isArray(found)) return "a list"
  // Masked before it is cut: a cut through a secret would leave half of it.
  if (typeof found === "object") return `a map with the keys ${mask(Object.keys(found).join(", ")).slice(0, 100) || "(none)"}`
  return typeof found === "string" ? `the text "${mask(found).slice(0, 60)}"` : `the ${typeof found} ${String(found)}`
}

/** The address `next` gives, under the rules of the first one. */
function address(to: Json, from: URL, first: Ready): URL {
  const refuse = (why: string): never => { throw new ConnectError("bad_url", `the address of the next page ${why}`, false) }
  if (typeof to !== "string") return refuse(`is ${got(to)}, not text`)
  let url: URL
  try { url = new URL(to, from) } catch { return refuse("is not a valid address") }
  if (url.protocol !== "http:" && url.protocol !== "https:") refuse("must be http or https")
  if (url.username || url.password) refuse("must not hold a user or password")
  // Without headers, the origin a redirect led to is as good as the first: nothing goes along.
  if (url.origin !== first.url.origin && (Object.keys(first.headers).length || url.origin !== from.origin)) {
    refuse(`is on ${url.origin}: ${first.connection ? "a connection stays on its own origin" : "pages stay on the origin of the first address, so that headers never go elsewhere"} (${first.url.origin})`)
  }
  url.hash = ""
  return url
}

/** The first address with the values of `query` in place of its own, or null when one of them ends the list. */
function changed(query: Record<string, string>, scope: Record<string, unknown>, first: URL): URL | null {
  const url = new URL(first)
  for (const [name, expression] of Object.entries(query)) {
    const found = value(`query.${name}`, expression, scope)
    if (found === null || found === "") return null
    url.searchParams.delete(name)
    addQuery(url, { [name]: found })
  }
  return url
}

/** The order of the parameters does not make another address. */
function same(url: URL): string {
  const copy = new URL(url)
  copy.searchParams.sort()
  return copy.href
}

export async function runPages(job: ConnectJob<HttpNode>, first: Ready, ask: (page: Page) => Promise<Outcome>): Promise<Outcome> {
  const { node } = job
  const spec = node.pages!
  const all: Json[] = []
  const seen = new Set<string>()
  let bytes = 0
  let url = first.url
  for (let page = 1; ; page++) {
    seen.add(same(url))
    let answer: { status: number; headers: Record<string, string>; body: Json | undefined; url: URL; size: number } | undefined
    const outcome = await ask({
      ready: { ...first, url },
      took: (status, headers, body, from, size) => {
        answer = { status, headers, body, url: from, size }
        return { status: "succeeded" }
      },
    })
    if (!answer) return outcome
    const { status, headers, body } = answer
    if (body === undefined) throw new ConnectError("invalid_output", `page ${page} is no text, so there is no list in it`)
    const scope = { ...job.scope, status, headers, body, page }
    const items = value("items", spec.items, scope)
    if (!Array.isArray(items)) throw new ConnectError("invalid_output", `pages.items must give the list of a page: on page ${page} "${spec.items}" gives ${got(items)}`)
    bytes += answer.size
    if (all.length + items.length > MAX_ITEMS || bytes > MAX_BYTES) throw new ConnectError("too_large", `the pages hold more than ${MAX_ITEMS} items or ${MAX_BYTES / 1024 / 1024} MB`, false)
    for (const item of items) all.push(item)
    const after = { ...scope, items, link: linkNext(headers.link) }
    let next: URL | null
    if (spec.query) next = changed(spec.query, after, first.url)
    else {
      const to = value("next", spec.next!, after)
      next = to === null || to === "" ? null : address(to, answer.url, first)
    }
    if (!next) {
      const problems = node.output ? validateOutput(node.output, all) : []
      const output = maskData<Json>({ status, body: all, headers, pages: page })
      return problems.length ? { ...fail("invalid_output", problems.join("; "), true), output } : { status: "succeeded", output }
    }
    if (seen.has(same(next))) throw new ConnectError("same_page", `page ${page} leads to an address that was read already`, false)
    if (page >= spec.max) throw new ConnectError("too_many_pages", `there are more than ${spec.max} pages: raise \`pages.max\`, or ask for less`, false)
    url = next
  }
}
