// An output shape as a flat list of fields, when it is simple enough to be one.
import { isRaw, type Plain, type Raw } from "./doc.ts"

export type Field = { name: string; type: "string" | "number" | "boolean" | "array" | "object"; required: boolean; values: string }

const TYPES = ["string", "number", "boolean", "array", "object"]

/** Undefined when the shape says more than the list can show. */
export function fieldsOf(schema: Plain | undefined): Field[] | undefined {
  if (schema === undefined) return []
  if (!isRaw(schema) || schema.type !== "object" || Object.keys(schema).some((k) => !["type", "properties", "required"].includes(k))) return undefined
  const required = Array.isArray(schema.required) ? schema.required : []
  const props = isRaw(schema.properties) ? schema.properties : {}
  if (required.some((name) => !Object.hasOwn(props, String(name)))) return undefined
  const out: Field[] = []
  for (const [name, spec] of Object.entries(props)) {
    if (!isRaw(spec) || !TYPES.includes(String(spec.type)) || Object.keys(spec).some((k) => k !== "type" && k !== "enum")) return undefined
    const values = spec.enum
    if (values !== undefined && !(Array.isArray(values) && spec.type === "string" && values.every((v) => typeof v === "string" && v && !v.includes(",") && v === v.trim()))) return undefined
    out.push({ name, type: spec.type as Field["type"], required: required.includes(name), values: values ? (values as string[]).join(", ") : "" })
  }
  return out
}

export function schemaOf(fields: Field[]): Raw | undefined {
  if (!fields.length) return undefined
  const required = fields.filter((f) => f.required).map((f) => f.name)
  const properties = Object.fromEntries(fields.map((f): [string, Plain] => {
    const values = f.type === "string" ? f.values.split(",").map((v) => v.trim()).filter(Boolean) : []
    return [f.name, values.length ? { type: f.type, enum: values } : { type: f.type }]
  }))
  return { type: "object", ...(required.length ? { required } : {}), properties }
}
