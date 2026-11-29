// The public files the CONSOLE process itself serves under /assets/ — before the auth gate, no login.
//
// Why the console serves them at all: admin.citoviso.com's nginx sends EVERYTHING to the console (:4600), and the
// owner's approval page shows the mock in an iframe from there. A mock picture the console does not serve answers
// with the login redirect, and the preview shows an empty frame (owner 2026-11-29: empty „UZORAK” slots on a
// Croatian mock — the styled room library lives one level deeper, stock/styled/<style>/<file>). The lead's own link
// (citoviso.com) routes /assets/ to the public server, so the lead never saw the gap.
//
//   ui/<file> · runtime/<file>              the design core and the cookie bar (ADR-0172)
//   stock/<category>/<file>                 the mock's watermarked illustrations (engine/stock.ts)
//   stock/styled/<style>/<file>             the styled room library (engine/stock.ts, styled picks)
//
// Fence: the resolved file must stay under public/assets/<the allowed root>; „..”, encoded or not, never passes.

import path from "node:path";

const ALLOWED = /^\/assets\/(?:(?:ui|runtime)\/|stock\/(?:styled\/)?[a-z0-9-]+\/)[a-z0-9._-]+$/i;
const ROOTS = ["ui", "runtime", "stock"] as const;

/** The absolute file the console serves for this URL path, or null when the path is not one it serves. */
export function consolePublicAsset(urlPath: string, cwd: string = process.cwd()): string | null {
  if (!ALLOWED.test(urlPath) || urlPath.includes("..")) return null;
  const base = path.resolve(cwd, "public", "assets");
  const file = path.resolve(cwd, "public", urlPath.slice(1));
  const inRoot = ROOTS.some((r) => file.startsWith(path.join(base, r) + path.sep));
  return inRoot ? file : null;
}
