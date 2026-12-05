import { z } from 'zod'

const jsonSchema = z.json()

export function toJson<Value>(value: Value): z.core.util.JSONType {
  return jsonSchema.parse(dropUndefined(structuredClone(value)))
}

export function toJsonObject<Value>(
  value: Value,
): Record<string, z.core.util.JSONType> {
  return z
    .record(z.string(), jsonSchema)
    .parse(dropUndefined(structuredClone(value)))
}

function dropUndefined<Value>(value: Value): z.core.util.JSONType {
  if (Array.isArray(value))
    return value.map((entry) =>
      entry === undefined ? null : dropUndefined(entry),
    )

  if (value === undefined) return null

  if (value instanceof Date) return value.toISOString()

  if (!(value instanceof Object)) {
    // SAFETY: primitives reach here and every JSON primitive is a JSON value; undefined is handled above.
    return value as z.core.util.JSONType
  }

  const result: Record<string, z.core.util.JSONType> = {}

  for (const [key, entry] of Object.entries(value))
    if (entry !== undefined) result[key] = dropUndefined(entry)

  return result
}
