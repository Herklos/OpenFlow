// `type: figures` under `screens:`, checked against the kind it counts.
import { whereProblem } from "../../records/query.ts"
import type { FieldSpec, Figure, FigureAs, Json, KindDef, LoadedKind, Measure, Period, Screen } from "../../types.ts"
import { at, didYouMean, ID, knownKeys, Reader, type Problems } from "../check.ts"
import { isObject } from "../expr-eval.ts"

export const FIGURES_SCREEN_KEYS = ["kind", "where", "figures", "by", "measure"]
export const FIGURES_MAX = 6
const AS: readonly FigureAs[] = ["count", "sum", "average", "min", "max"]
const EVERY: readonly Period[] = ["week", "month", "quarter", "year"]
const STAMPS = ["created_at", "updated_at"]

export const isDateField = (def: KindDef, name: string): boolean => {
  if (STAMPS.includes(name)) return true
  const spec = def.fields[name]
  return !!spec && spec.type !== "link" && spec.type === "string" && (spec.format === "date" || spec.format === "datetime")
}

const groupable = (spec: FieldSpec): boolean =>
  spec.type === "link" ? !spec.many : spec.type !== "json" && spec.format !== "markdown" && spec.format !== "multiline"

function measure(problems: Problems, path: string, item: Record<string, Json>): Measure {
  const reader = new Reader(problems, path, item)
  const of = reader.string("of")
  const as = reader.oneOf("as", AS) ?? (of === undefined ? "count" : "sum")
  if (as === "count" && of !== undefined) problems.error(at(path, "of"), "count takes no field: remove `of`, or use sum, average, min or max")
  if (as !== "count" && of === undefined) problems.error(at(path, "of"), `is required with \`as: ${as}\``)
  return of === undefined || as === "count" ? { as } : { as, of }
}

function figureList(problems: Problems, path: string, raw: Json | undefined): Figure[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    problems.error(path, "must be a list such as [{ title: Open amount, of: amount }]")
    return []
  }
  if (raw.length > FIGURES_MAX) problems.error(path, `at most ${FIGURES_MAX} figures`)
  return raw.slice(0, FIGURES_MAX).flatMap((item, i): Figure[] => {
    const where = at(path, i)
    if (!isObject(item)) {
      problems.error(where, "must be a map")
      return []
    }
    knownKeys(problems, where, item, ["title", "of", "as", "where"])
    const reader = new Reader(problems, where, item)
    const title = reader.string("title")
    if (title === undefined) problems.error(at(where, "title"), "is required")
    const figure: Figure = { title: title ?? "", ...measure(problems, where, item) }
    const filter = reader.string("where")
    if (filter !== undefined) figure.where = filter
    return [figure]
  })
}

function grouping(problems: Problems, path: string, raw: Json | undefined): { field: string; every?: Period } | undefined {
  if (raw === undefined) return
  if (typeof raw === "string") return { field: raw }
  if (!isObject(raw)) {
    problems.error(path, "must be a field, status, or { field, every }")
    return
  }
  knownKeys(problems, path, raw, ["field", "every"])
  const reader = new Reader(problems, path, raw)
  const field = reader.string("field")
  const every = reader.oneOf("every", EVERY)
  if (field === undefined) problems.error(at(path, "field"), "is required")
  return field === undefined ? undefined : every ? { field, every } : { field }
}

/** What `of` may be read as: a number, and for the smallest and largest also a date. */
function checkMeasure(problems: Problems, path: string, def: KindDef, one: Measure, dates: boolean): void {
  if (one.of === undefined) return
  const spec = def.fields[one.of]
  const numeric = spec?.type === "number"
  const date = dates && (one.as === "min" || one.as === "max") && isDateField(def, one.of)
  if (numeric || date) return
  if (!spec && !STAMPS.includes(one.of)) problems.error(at(path, "of"), `kind "${def.name}" has no field "${one.of}"${didYouMean(one.of, Object.keys(def.fields))}`)
  else problems.error(at(path, "of"), `"${one.of}" is not a number field${dates ? ", or a date field for min and max" : ""}`)
}

function checkKind(reader: Reader, def: KindDef, screen: Screen & { type: "figures" }) {
  const { path, problems } = reader
  const filter = (where: string | undefined, key: string) => {
    const wrong = where === undefined ? undefined : whereProblem(where, [def])
    if (wrong) problems.error(key, wrong)
  }
  filter(screen.where, at(path, "where"))
  screen.figures.forEach((figure, i) => {
    checkMeasure(problems, at(at(path, "figures"), i), def, figure, true)
    filter(figure.where, at(at(at(path, "figures"), i), "where"))
  })
  checkMeasure(problems, at(path, "measure"), def, screen.measure, false)
  if (!screen.by) return
  const { field, every } = screen.by
  const spec = def.fields[field]
  const known = ["status", "title", ...STAMPS, ...Object.keys(def.fields)]
  if (!known.includes(field)) problems.error(at(path, "by"), `kind "${def.name}" has no field "${field}"${didYouMean(field, known)}`)
  else if (spec && !groupable(spec)) problems.error(at(path, "by"), `"${field}" cannot be grouped by: it is long text, a list or data`)
  else if (every && !isDateField(def, field)) problems.error(at(path, "by"), `\`every\` needs a date field, and "${field}" is not one`)
}

export function parseFiguresScreen(reader: Reader, base: { id: string; title?: string; flows?: string[] }, kinds?: () => LoadedKind[]): Screen | undefined {
  const { path, problems } = reader
  const kind = reader.string("kind")
  if (kind === undefined && reader.get("kind") === undefined) problems.error(at(path, "kind"), "is required")
  if (kind === undefined || !ID.test(kind)) {
    if (kind !== undefined) problems.error(at(path, "kind"), "must be the name of a kind")
    return
  }
  const rawMeasure = reader.object("measure")
  if (rawMeasure) knownKeys(problems, at(path, "measure"), rawMeasure, ["of", "as"])
  const screen: Screen & { type: "figures" } = {
    ...base, type: "figures", kind,
    figures: figureList(problems, at(path, "figures"), reader.get("figures")),
    measure: rawMeasure ? measure(problems, at(path, "measure"), rawMeasure) : { as: "count" },
  }
  const where = reader.string("where")
  if (where !== undefined) screen.where = where
  const by = grouping(problems, at(path, "by"), reader.get("by"))
  if (by) screen.by = by
  else if (rawMeasure) problems.error(at(path, "measure"), "needs `by`: it says what each group shows")
  if (!kinds) return screen
  const all = kinds()
  const found = all.find((k) => k.name === kind)
  if (!found) problems.error(at(path, "kind"), `unknown kind "${kind}"${didYouMean(kind, all.map((k) => k.name))}: it is defined in .flows/kinds/${kind}.yaml`)
  else if (!found.def) problems.error(at(path, "kind"), `kind "${kind}" is invalid: see openflow validate ${kind}`)
  else checkKind(reader, found.def, screen)
  return screen
}
