// Pure text helper of the own-domain thread (ADR-0608) — no DB, so views can import it.

/** Render a stored thread body for the reader: automatic lines translated, free text as typed. */
export function threadText(body: string, tr: (hu: string, vars?: Record<string, string>) => string): string {
  if (!body.startsWith("§{")) return body;
  try {
    const j = JSON.parse(body.slice(1)) as { t?: unknown; v?: unknown };
    if (typeof j.t !== "string") return body;
    const v = j.v && typeof j.v === "object" ? (j.v as Record<string, string>) : {};
    return tr(j.t, v);
  } catch {
    return body;
  }
}
