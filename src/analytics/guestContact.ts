// DIRECT-GUEST MEASURE ① (tulaj 2026-12-03, ADR-0556): every guest booking request / enquiry on a live site, with
// WHERE the guest came from. "Előbb magunknak mérni": before the cold letter promises that a guest finds the
// lodging on Google instead of the portal, we count it on our own sites.
//
// The source is the referrer host of the SAME visitor's first page on this site today (site_visit, the daily
// visitor hash) — a guest who came from Google and booked after reading three pages is a Google guest. Its own
// host (the site's internal navigation) never counts; no such page = 'direct' (typed address, an app, a link in
// a mail or a messenger, or a portal that hides the referrer). The hash rotates daily, so a guest who came
// yesterday and books today is 'direct' — an undercount of the outside sources, never an overcount.
//
// Fire-and-forget, like site_visit: the guest's request never waits for or fails with this insert.

import type { IncomingMessage } from "node:http";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { todaysVisitorHash } from "./siteVisit.js";

const bare = (h: string): string => h.trim().toLowerCase().replace(/^www\./, "");

/**
 * The source of one visitor's day from their stored page views (oldest first): the first referrer that is
 * not the site's own host. Pure.
 */
export function sourceOfVisits(visits: readonly { referrer: string | null; host: string }[]): string {
  for (const v of visits) {
    if (!v.referrer) continue;
    const r = bare(v.referrer);
    const own = bare(v.host);
    if (r === own || r.endsWith(`.${own}`) || own.endsWith(`.${r}`)) continue;
    return r;
  }
  return "direct";
}

export function recordGuestContact(
  req: IncomingMessage,
  input: { readonly siteId: string; readonly kind: "booking" | "enquiry"; readonly bookingRequestId?: string | null },
): void {
  const hash = todaysVisitorHash(req);
  void (async () => {
    // The same request re-sent (a network retry answered with the first row) is counted once.
    if (input.bookingRequestId) {
      const seen = await db.selectFrom("site_guest_contact").select("id").where("booking_request_id", "=", input.bookingRequestId).executeTakeFirst();
      if (seen) return;
    }
    const visits = await db
      .selectFrom("site_visit")
      .select(["referrer", "host"])
      .where("site_id", "=", input.siteId)
      .where("visitor_hash", "=", hash)
      .where(sql<boolean>`occurred_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`)
      .orderBy("occurred_at")
      .limit(50)
      .execute();
    await db
      .insertInto("site_guest_contact")
      .values({ site_id: input.siteId, kind: input.kind, source: sourceOfVisits(visits), booking_request_id: input.bookingRequestId ?? null })
      .execute();
  })().catch((e) => console.error(`[guest-contact] ${input.siteId}: ${(e as Error).message}`));
}
