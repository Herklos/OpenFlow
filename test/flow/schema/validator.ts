// The part of JSON Schema (draft 7) that the schema of a flow file uses. An unknown keyword is an error, so nothing passes unread.
import type { Schema } from "../../../src/flow/schema/shapes.ts"

type Any = any
const WORDS = ["$schema", "title", "description", "definitions", "patternErrorMessage"]
const isMap = (value: unknown): value is Record<string, Any> => typeof value === "object" && value !== null && !Array.isArray(value)
const kind = (value: unknown) => (Array.isArray(value) ? "array" : value === null ? "null" : typeof value === "object" ? "object" : typeof value)

const CHECKS: Record<string, (rule: Any, value: Any, schema: Schema, root: Schema, path: string) => string[]> = {
  $ref: (rule, value, _s, root, path) => check(resolve(root, { $ref: rule }), value, root, path),
  type: (rule, value, _s, _r, path) => ([rule].flat().some((one) => (one === "integer" ? Number.isInteger(value) : one === kind(value))) ? [] : [`${path}: not ${[rule].flat().join(" or ")}`]),
  enum: (rule, value, _s, _r, path) => (rule.includes(value) ? [] : [`${path}: not one of ${rule.join(", ")}`]),
  const: (rule, value, _s, _r, path) => (rule === value ? [] : [`${path}: not ${rule}`]),
  pattern: (rule, value, _s, _r, path) => (typeof value !== "string" || new RegExp(rule).test(value) ? [] : [`${path}: does not match ${rule}`]),
  minimum: (rule, value, _s, _r, path) => (typeof value !== "number" || value >= rule ? [] : [`${path}: below ${rule}`]),
  maximum: (rule, value, _s, _r, path) => (typeof value !== "number" || value <= rule ? [] : [`${path}: above ${rule}`]),
  exclusiveMinimum: (rule, value, _s, _r, path) => (typeof value !== "number" || value > rule ? [] : [`${path}: not above ${rule}`]),
  minItems: (rule, value, _s, _r, path) => (!Array.isArray(value) || value.length >= rule ? [] : [`${path}: fewer than ${rule}`]),
  maxItems: (rule, value, _s, _r, path) => (!Array.isArray(value) || value.length <= rule ? [] : [`${path}: more than ${rule}`]),
  items: (rule, value, _s, root, path) => (Array.isArray(value) ? value.flatMap((item, i) => check(rule, item, root, `${path}.${i}`)) : []),
  minProperties: (rule, value, _s, _r, path) => (!isMap(value) || Object.keys(value).length >= rule ? [] : [`${path}: fewer than ${rule} keys`]),
  maxProperties: (rule, value, _s, _r, path) => (!isMap(value) || Object.keys(value).length <= rule ? [] : [`${path}: more than ${rule} keys`]),
  required: (rule, value, _s, _r, path) => (isMap(value) ? rule.filter((key: string) => !Object.hasOwn(value, key)).map((key: string) => `${path}: needs ${key}`) : []),
  properties: (rule, value, _s, root, path) => (isMap(value) ? Object.entries(value).flatMap(([key, item]) => (Object.hasOwn(rule, key) ? check(rule[key], item, root, `${path}.${key}`) : [])) : []),
  propertyNames: (rule, value, _s, root, path) => (isMap(value) ? Object.keys(value).flatMap((key) => check(rule, key, root, `${path}.${key}`)) : []),
  additionalProperties: (rule, value, schema, root, path) => (isMap(value)
    ? Object.entries(value).filter(([key]) => !Object.hasOwn((schema.properties as object) ?? {}, key)).flatMap(([key, item]) => (rule === false ? [`${path}.${key}: unknown key`] : check(rule, item, root, `${path}.${key}`)))
    : []),
  allOf: (rule, value, _s, root, path) => rule.flatMap((one: Schema) => check(one, value, root, path)),
  anyOf: (rule, value, _s, root, path) => {
    const all: string[][] = rule.map((one: Schema) => check(one, value, root, path))
    return all.some((found) => !found.length) ? [] : all.sort((a, b) => b.join().length - a.join().length)[0]!
  },
  if: (rule, value, schema, root, path) => (check(rule, value, root, path).length ? [] : check(schema.then as Schema, value, root, path)),
  then: () => [],
}

export const resolve = (root: Schema, schema: Schema): Schema => ("$ref" in schema ? (root.definitions as Record<string, Schema>)[String(schema.$ref).split("/").at(-1)!]! : schema)

export function check(schema: Schema, value: unknown, root: Schema = schema, path = ""): string[] {
  return Object.entries(schema).flatMap(([word, rule]) => {
    if (word === "description" && typeof rule !== "string") throw new Error(`${path}: a description is a text`)
    if (WORDS.includes(word)) return []
    if (!CHECKS[word]) throw new Error(`the validator of the tests does not know "${word}"`)
    return CHECKS[word](rule, value, schema, root, path)
  })
}

/** The parser reads a key without a value as a missing key. */
export const withoutNull = (value: Any): Any => (Array.isArray(value) ? value.map(withoutNull)
  : isMap(value) ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null).map(([key, item]) => [key, withoutNull(item)])) : value)
