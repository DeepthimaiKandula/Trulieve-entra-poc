/**
 * Builds a loggable view of what Microsoft sent to /auth/callback.
 *
 * By default sensitive values (the authorization code, state, anything unknown)
 * are masked, per the project rule "never log authorization codes". Diagnostic
 * fields (error, trace/correlation ids, ...) are shown in full.
 */

const DIAGNOSTIC_KEYS = new Set([
  "error",
  "error_description",
  "error_codes",
  "error_uri",
  "timestamp",
  "trace_id",
  "correlation_id",
]);

const MAX_VALUE_LENGTH = 500;

function toText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(toText).join(",");
  return "[object]";
}

function mask(value: string): string {
  if (value.length <= 8) return `*** (len ${value.length})`;
  return `${value.slice(0, 4)}… (len ${value.length})`;
}

export function describeCallbackParams(
  query: Record<string, unknown>,
  options: { full: boolean },
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(query)) {
    const text = toText(raw);
    // Mask using the real length; only truncate values that are shown in full.
    result[key] =
      options.full || DIAGNOSTIC_KEYS.has(key) ? text.slice(0, MAX_VALUE_LENGTH) : mask(text);
  }
  console.log("describeCallbackParams", result);
  return result;
}
