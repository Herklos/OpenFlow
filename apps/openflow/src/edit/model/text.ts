// Line diffs, and keeping the untouched lines of a file exactly as their author wrote them.

/** Pairs of equal lines (by `key`), in order: a longest common subsequence. */
export function match(a: string[], b: string[], key: (line: string) => string = (line) => line): [number, number][] {
  const x = a.map(key)
  const y = b.map(key)
  let head = 0
  while (head < x.length && head < y.length && x[head] === y[head]) head++
  let tail = 0
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++
  const n = x.length - head - tail
  const m = y.length - head - tail
  const pairs: [number, number][] = []
  for (let i = 0; i < head; i++) pairs.push([i, i])
  // Very large middles are left unmatched rather than allocating a huge table.
  if (n && m && n * m <= 4_000_000) {
    const table = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i]![j] = x[head + i] === y[head + j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (x[head + i] === y[head + j]) pairs.push([head + i++, head + j++])
      else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++
      else j++
    }
  }
  for (let i = tail; i > 0; i--) pairs.push([x.length - i, y.length - i])
  return pairs
}

/** The entries of a list typed with commas. One inside `{{ }}` or a pattern such as `{a,b}` belongs to its entry. */
export const splitList = (text: string): string[] =>
  (text.match(/(?:\{\{.*?\}\}|\{[^{}]*\}|[^,])+/g) ?? []).map((one) => one.trim()).filter(Boolean)

const bare = (line: string) => line.replace(/\s+/g, "")

/**
 * `normalized` is `original` as the YAML library would write it; `modified` is the same after an edit.
 * Returns the edit applied to `original`, so lines the edit did not reach keep their own layout.
 */
export function keepLayout(original: string, normalized: string, modified: string): string {
  const o = original.split("\n")
  const n = normalized.split("\n")
  const m = modified.split("\n")
  const toOriginal = new Map(match(n, o, bare))
  const anchors: [number, number, number][] = []
  for (const [ni, mi] of match(n, m)) {
    const oi = toOriginal.get(ni)
    if (oi !== undefined) anchors.push([oi, ni, mi])
  }
  anchors.push([o.length, n.length, m.length])
  const out: string[] = []
  let last: [number, number, number] = [-1, -1, -1]
  for (const anchor of anchors) {
    const [oi, ni, mi] = anchor
    const before = n.slice(last[1] + 1, ni)
    const after = m.slice(last[2] + 1, mi)
    const same = before.length === after.length && before.every((line, i) => line === after[i])
    out.push(...(same ? o.slice(last[0] + 1, oi) : after))
    if (oi < o.length) out.push(o[oi]!)
    last = anchor
  }
  return out.join("\n")
}

export type DiffLine = { kind: "same" | "removed" | "added" | "gap"; text: string }

/** What changes from `a` to `b`, with `around` unchanged lines of context. */
export function diffLines(a: string, b: string, around = 2): DiffLine[] {
  const x = a.split("\n")
  const y = b.split("\n")
  const all: DiffLine[] = []
  let i = 0
  let j = 0
  for (const [mi, mj] of [...match(x, y), [x.length, y.length] as [number, number]]) {
    while (i < mi) all.push({ kind: "removed", text: x[i++]! })
    while (j < mj) all.push({ kind: "added", text: y[j++]! })
    if (i < x.length) all.push({ kind: "same", text: x[i]! })
    i++
    j++
  }
  const near = all.map((_, at) => all.slice(Math.max(0, at - around), at + around + 1).some((line) => line.kind !== "same"))
  return all.flatMap((line, at): DiffLine[] => (near[at] ? [line] : near[at - 1] || at === 0 ? [{ kind: "gap", text: "" }] : []))
}
