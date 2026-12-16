// THE SEED MAILBOXES — the one list every placement test reads (Production 2026-12-15: „A vetőcímek ezentúl EGY helyről
// jöjjenek … kézzel beírt cím soha többé, hogy idegennek ne mehessen próbalevél”). Measured the same evening: two test
// letters went to sc1.citoviso@ / sc2.citoviso@ — typed from memory instead of citoviso.sc1@ / citoviso.sc2@; the first
// does not exist (550), the second may be a stranger's.
//
// A test names its seeds by KEY (sc1, sc2, …, or "all"); an address never comes from the command line. seedTargets
// refuses an unknown key, so a typo stops the test instead of mailing someone.

export const SEED_MAILBOXES = {
  sc1: "citoviso.sc1@gmail.com",
  sc2: "citoviso.sc2@gmail.com",
  panna: "olasz.panna2016@gmail.com",
  viktoria: "viktoria.balogh1@gmail.com",
  iroda: "irodavezeto.minerallog@gmail.com",
  // the owner's own work mailbox, added at his explicit request (Production 2026-12-16) — a non-Gmail seed
  ferenc: "olasz.ferenc@minerallog.hu",
  // the owner's own Gmail, added at his explicit request (Production 2026-12-16 evening)
  fgmail: "olaszferenc@gmail.com",
} as const;

export type SeedKey = keyof typeof SEED_MAILBOXES;

/** "sc1,sc2" / "all" → the seed addresses; an unknown key or an address-looking token throws. Pure. */
export function seedTargets(spec: string | null | undefined): string[] {
  const keys = (spec ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  if (!keys.length) throw new Error("vetőfiók-kulcs kell (pl. sc1,sc2 vagy all)"); // i18n-exempt: operátori hiba
  const out = new Set<string>();
  for (const k of keys) {
    if (k === "all") {
      for (const a of Object.values(SEED_MAILBOXES)) out.add(a);
      continue;
    }
    if (k.includes("@")) throw new Error(`kézzel beírt cím nem lehet próba-címzett (${k}) — csak a SEED_MAILBOXES kulcsa`); // i18n-exempt: operátori hiba
    const a = (SEED_MAILBOXES as Record<string, string>)[k];
    if (!a) throw new Error(`ismeretlen vetőfiók-kulcs: ${k} (ismert: ${Object.keys(SEED_MAILBOXES).join(", ")}, all)`); // i18n-exempt: operátori hiba
    out.add(a);
  }
  return [...out];
}

/** Whether an address is one of the seeds (a test's last guard before sending). Pure. */
export function isSeedMailbox(address: string | null | undefined): boolean {
  const a = (address ?? "").trim().toLowerCase();
  return (Object.values(SEED_MAILBOXES) as string[]).includes(a);
}
