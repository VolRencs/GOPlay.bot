import { isSnowflake, isSnowflakeOrNull } from "../lib/ids.ts";
import type { ParseResult } from "../lib/json.ts";

type FieldRule<T> = (value: unknown) => ParseResult<T>;
type SchemaShape = Record<string, FieldRule<unknown>>;
type InferSchema<S extends SchemaShape> = {
  [K in keyof S]: S[K] extends FieldRule<infer T> ? T : never;
};

export const fieldError = <T = never>(error: string): ParseResult<T> => ({ ok: false, error });

/** Parses a plain object against a named field schema. */
export function parseSchema<S extends SchemaShape>(body: unknown, schema: S, objectError: string): ParseResult<InferSchema<S>> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return fieldError(objectError);
  const raw = body as Record<string, unknown>;
  const value: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(schema)) {
    const parsed = rule(raw[key]);
    if (!parsed.ok) return parsed;
    value[key] = parsed.value;
  }
  return { ok: true, value: value as InferSchema<S> };
}

export const field = {
  boolean(error: string): FieldRule<boolean> {
    return value => typeof value === "boolean" ? { ok: true, value } : fieldError(error);
  },
  integer(min: number, max: number, error: string): FieldRule<number> {
    return value => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
      ? { ok: true, value }
      : fieldError(error);
  },
  string(maxLength: number, error: string): FieldRule<string> {
    return value => typeof value === "string" && value.length <= maxLength ? { ok: true, value } : fieldError(error);
  },
  enumOf<const V extends readonly string[]>(values: V, error: string): FieldRule<V[number]> {
    return value => typeof value === "string" && (values as readonly string[]).includes(value)
      ? { ok: true, value: value as V[number] }
      : fieldError(error);
  },
  snowflakeOrNull(error: string, missingAsNull = false): FieldRule<string | null> {
    return value => {
      if ((value === undefined || value === null) && missingAsNull) return { ok: true, value: null };
      return isSnowflakeOrNull(value) ? { ok: true, value } : fieldError(error);
    };
  },
  snowflakeList(options: {
    arrayError: string;
    itemError: string;
    maxItems?: number;
    maxError?: string;
    missingAsEmpty?: boolean;
  }): FieldRule<string[]> {
    return value => {
      const source = (value === undefined || value === null) && options.missingAsEmpty ? [] : value;
      if (!Array.isArray(source)) return fieldError(options.arrayError);
      if (!source.every(isSnowflake)) return fieldError(options.itemError);
      if (options.maxItems !== undefined && source.length > options.maxItems) return fieldError(options.maxError ?? options.arrayError);
      return { ok: true, value: [...new Set(source as string[])] };
    };
  },
  object<S extends SchemaShape>(schema: S, error: string): FieldRule<InferSchema<S>> {
    return value => parseSchema(value, schema, error);
  },
  custom<T>(parse: (value: unknown) => ParseResult<T>): FieldRule<T> {
    return parse;
  },
};
