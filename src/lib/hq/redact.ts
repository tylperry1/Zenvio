/**
 * Redaction for anything leaving Zenvio for a free-tier AI provider.
 * Pure and testable: no network, no database, no secrets.
 */
export function redactSensitive(input: string): { text: string; count: number } {
  let count = 0;
  let text = String(input || "");
  const apply = (pattern: RegExp, replacement: string) => {
    text = text.replace(pattern, () => {
      count += 1;
      return replacement;
    });
  };
  // Provider keys and bearer tokens first, so their digits are not re-counted.
  apply(/\b(?:sk|rk|pk|gsk|ghp|gho|ghs|ghu|xox[baprs])[-_][A-Za-z0-9_-]{10,}\b/g, "[secret]");
  apply(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[secret]");
  apply(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, "Bearer [secret]");
  apply(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]");
  apply(/\b(?:\d[ -]?){13,19}\b/g, "[payment card]");
  apply(/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[phone]");
  apply(/\b\d{9,}\b/g, "[identifier]");
  return { text, count };
}

/** A short, non-reversible signature for logs: never the value itself. */
export function redactionSummary(count: number) {
  return count === 0 ? "no sensitive fields" : `${count} sensitive field${count === 1 ? "" : "s"} removed`;
}
