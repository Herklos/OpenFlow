// The parts of the JSON Schema of a flow file that several places share.
import { COLUMN_TYPES } from "../files/table.ts"
import { FORMATS } from "../def/value/look.ts"
import type { Json } from "../types.ts"
import { about } from "./words.ts"

/** A JSON Schema (draft 7, which editors read). */
export type Schema = { [key: string]: Json }

export const text: Schema = { type: "string" }
export const flag: Schema = { type: "boolean" }
export const map: Schema = { type: "object" }
export const any: Schema = {}
export const whole = (minimum: number): Schema => ({ type: "integer", minimum })
export const oneOf = (...values: readonly string[]): Schema => ({ enum: [...values] })
export const list = (items: Schema, minItems = 0): Schema => ({ type: "array", items, ...(minItems ? { minItems } : {}) })
export const either = (...anyOf: Schema[]): Schema => ({ anyOf })
export const ref = (name: string): Schema => ({ $ref: `#/definitions/${name}` })
export const texts = list(text)
export const mapOf = (value: Schema): Schema => ({ type: "object", additionalProperties: value })

/** Spaces around it are allowed, as the parser trims. Editors show `patternErrorMessage`, and others pass it over. */
export const span: Schema = { type: "string", pattern: "^\\s*\\d+(ms|s|m|h|d)\\s*$", patternErrorMessage: "A duration such as 30s, 5m, 2h or 1d." }
export const money: Schema = { type: "number", exclusiveMinimum: 0 }

/** `name` finds the words of a key that means something else here than elsewhere. */
export function object(name: string, properties: Record<string, Schema>, required: string[] = []): Schema {
  const described = Object.fromEntries(Object.entries(properties).map(([key, value]) => {
    const words = about(name, key)
    // Beside `$ref` nothing else is read in draft 7.
    return [key, words === undefined ? value : { description: words, ...("$ref" in value ? { allOf: [value] } : value) }]
  }))
  return { type: "object", properties: described, additionalProperties: false, ...(required.length ? { required } : {}) }
}

/** The shapes of the keys that a parser accepts. A key without a shape stops the build of the schema. */
export function pick(keys: readonly string[], shapes: Record<string, Schema>): Record<string, Schema> {
  return Object.fromEntries(keys.map((key) => {
    if (!Object.hasOwn(shapes, key)) throw new Error(`the schema has no shape for the key "${key}"`)
    return [key, shapes[key]!]
  }))
}

/** One of several maps, told apart by `type`: an editor then speaks of the keys of that type only. */
export function byType(name: string, types: Record<string, Schema>): Schema {
  return {
    type: "object",
    required: ["type"],
    properties: { type: { description: about(name, "type") ?? "Which one it is.", enum: Object.keys(types) } },
    allOf: Object.entries(types).map(([type, then]) => ({ if: { properties: { type: { const: type } }, required: ["type"] }, then })),
  }
}

const look: Record<string, Schema> = { title: text, format: oneOf(...FORMATS), unit: text }

const columns: Schema = either(list(text, 1), {
  type: "object",
  minProperties: 1,
  additionalProperties: either(oneOf(...COLUMN_TYPES), object("column", { type: oneOf(...COLUMN_TYPES), ...look, enum: texts, required: flag })),
})

const input = (types: string[]): Schema => either(oneOf(...types), object("input", {
  type: oneOf(...types), ...look, items: list(text, 1), description: text, required: flag, default: any, enum: { type: "array", minItems: 1 },
  kind: text, person: flag, like: flag, when: text, personal: flag, columns, min: { type: "number" }, max: { type: "number" },
}, ["type"]))

const value = object("value", { title: text, value: text, ...pick(["format", "unit"], look) }, ["title", "value"])

export const shared: Record<string, Schema> = {
  input: input(["string", "number", "boolean", "json"]),
  field: input(["string", "number", "boolean", "json", "table"]),
  value,
  columns,
  output: object("output", {
    type: oneOf("object", "array", "string", "number", "boolean"), ...look, properties: mapOf(ref("output")), required: texts, items: ref("output"), enum: { type: "array", minItems: 1 }, description: text,
  }, ["type"]),
  option: either(text, object("option", { id: text, label: text, description: text, recommended: flag, when: text, requires: texts, approvals: either(whole(1), object("approvals", { of: whole(1), alone: flag }, ["of"])) }, ["id"])),
  grant: either(text, object("grant", { name: text, tools: texts, write: oneOf("refuse", "ask", "allow") }, ["name"])),
  knowledge: either(text, object("knowledge", { source: text, query: text, limit: whole(1), max_chars: whole(1) }, ["source"])),
  attach: either(text, list(text, 1), object("attach", { files: either(text, list(text, 1)), unsupported: oneOf("skip") }, ["files"])),
}
