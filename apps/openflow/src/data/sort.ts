export type SortValue = string | number | null
export type Sorting = { column: number; down: boolean } | null

/** Up, then down, then back to the order given. */
export function nextSorting(now: Sorting, column: number): Sorting {
  if (now?.column !== column) return { column, down: false }
  return now.down ? null : { column, down: true }
}

/** A stable sort. A missing value is last whichever way the column runs. */
export function sortRows<T extends { sort: SortValue[] }>(rows: T[], by: Sorting): T[] {
  if (!by) return rows
  const way = by.down ? -1 : 1
  return [...rows].sort((a, b) => {
    const x = a.sort[by.column] ?? null
    const y = b.sort[by.column] ?? null
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    if (typeof x === "number" && typeof y === "number") return (x - y) * way
    return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" }) * way
  })
}
