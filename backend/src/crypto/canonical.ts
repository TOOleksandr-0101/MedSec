/**
 * MedSec-CJSON v1 — deterministic JSON serialization (docs/api.md §3.1).
 *
 * A strict subset of RFC 8785 (JCS): floats are forbidden, so for every value
 * MedSec produces the output is identical to JCS. Hashes and signatures are
 * always computed over canonical(value) encoded as UTF-8.
 */
export function canonical(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isSafeInteger(value)) throw new TypeError("canonical: only safe integers are allowed");
      return Object.is(value, -0) ? "0" : String(value);
    case "string":
      if (!value.isWellFormed()) throw new TypeError("canonical: string contains a lone surrogate");
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
      if (Object.getPrototypeOf(value) !== Object.prototype) {
        throw new TypeError("canonical: only plain objects are allowed");
      }
      const obj = value as Record<string, unknown>;
      return (
        "{" +
        Object.keys(obj)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonical(obj[k]))
          .join(",") +
        "}"
      );
    }
    default:
      throw new TypeError(`canonical: unsupported type ${typeof value}`);
  }
}

/** canonical(value) as UTF-8 bytes — the exact input to SHA-256 and Ed25519. */
export function canonicalBytes(value: unknown): Buffer {
  return Buffer.from(canonical(value), "utf8");
}
