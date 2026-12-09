/** UUID when available (HTTPS / localhost); otherwise a unique-enough fallback for HTTP deploys. */
export function newId(prefix = "id"): string {
  const c = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === "function") {
    try {
      return c.randomUUID();
    } catch {
      // Non-secure contexts may expose the method but reject the call.
    }
  }
  const rand =
    c && typeof c.getRandomValues === "function"
      ? Array.from(c.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}
