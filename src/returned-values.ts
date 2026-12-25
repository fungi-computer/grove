import type { ParakeetToolItem } from "@fungi.computer/parakeet";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { z } from "zod";

const jsonValue = z.json();
/** A returned value's children: an array's items or an object's values. */
const jsonChildren = z
  .array(jsonValue)
  .or(
    z
      .record(z.string(), jsonValue)
      .transform((record) => Object.values(record)),
  );

function matchesIn<T>(
  value: z.output<typeof jsonValue>,
  schema: z.ZodType<T>,
  depth: number,
): T[] {
  const match = schema.safeParse(value);
  if (match.success) return [match.data];
  if (depth >= 3) return [];
  const children = jsonChildren.safeParse(value);
  return children.success
    ? children.data.flatMap((child) => matchesIn(child, schema, depth + 1))
    : [];
}

/**
 * Every value of one shape that a finished `execute` returned, in order: one
 * result, a list, or an Agent's own wrapper such as
 * `{ panels: [{ panel, result }] }`. Refusals and other values are skipped;
 * the walk stops three levels down.
 */
export function returnedValues<T>(
  item: ParakeetToolItem,
  schema: z.ZodType<T>,
): T[] {
  const head = item.result?.content.at(0);
  if (
    item.name !== "execute" ||
    item.status !== "completed" ||
    head?.type !== "text"
  )
    return [];
  const text = Schema.decodeUnknownOption(
    Schema.fromJsonString(Schema.Unknown),
  )(head.text);
  if (Option.isNone(text)) return [];
  const value = jsonValue.safeParse(text.value);
  return value.success ? matchesIn(value.data, schema, 0) : [];
}
