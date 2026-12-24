/**
 * Gemeinsame Broschüre mehrerer Gruppen (Wunsch Jo, 24. Dezember 2026: „Redaktion wird festgelegt ebenso die
 * Seitenzahl, die eine gruppe zur verfügung hat. Das kann nur in rücksprache geändert werden“).
 *
 * Ein Layout (`ag-layout/1`) bekommt `team`: Redaktion (Personen) und Abschnitte je Gruppe mit fester Seitenzahl. Seiten
 * tragen `sec` (Abschnitt); Seiten ohne `sec` gehören der Redaktion. Beim Speichern übernimmt der Server von einer Gruppe
 * nur die Seiten ihres Abschnitts (samt Texten darauf); alles andere bleibt, wie es auf dem Server steht. So überschreibt
 * niemand die Arbeit anderer, auch wenn mehrere gleichzeitig speichern.
 *
 * Diese Datei gibt es zweimal: server/src/shared/layoutTeam.ts und client/lib/layoutTeam.ts (gleicher Inhalt).
 */
export type TeamSection = { id: string; groupId: number; title: string; color?: string; pages: number; done?: { at: number; by: number } };
export type Team = { editors: number[]; sections: TeamSection[] };
type Pg = { id: string; frames: { id: string; story?: string }[]; sec?: string };
type St = { frames: string[] };
export type TeamDoc = { pages: Pg[]; stories: Record<string, St>; fonts?: { css: string }[]; team?: Team };

/** Rolle einer Person in einer gemeinsamen Broschüre */
export function teamRole(team: Team | undefined, p: { teacher: boolean; userId: number; groupId: number | null }): { role: 'redaktion' | 'group' | null; sections: string[] } {
  if (!team) return { role: p.teacher ? 'redaktion' : null, sections: [] };
  if (p.teacher || team.editors.includes(p.userId)) return { role: 'redaktion', sections: team.sections.map((s) => s.id) };
  const sections = team.sections.filter((s) => p.groupId !== null && s.groupId === p.groupId).map((s) => s.id);
  return { role: sections.length ? 'group' : null, sections };
}

/** Geschichten, die ganz auf den Seiten eines Abschnitts liegen (und nur dort) */
function ownStories(d: TeamDoc, sec: string | undefined): string[] {
  const on = new Set<string>();
  const off = new Set<string>();
  for (const p of d.pages) for (const f of p.frames) if (f.story) (p.sec === sec ? on : off).add(f.story);
  return [...on].filter((s) => !off.has(s));
}

/**
 * Seiten des Abschnitts `sec` in `target` durch die aus `src` ersetzen (gleiche Anzahl, gleiche Stellen), samt den
 * Geschichten, die nur auf diesen Seiten liegen. Neue Schriften aus `src` kommen dazu.
 */
export function replaceSection<T extends TeamDoc>(target: T, src: TeamDoc, sec: string): T {
  const from = src.pages.filter((p) => p.sec === sec);
  let k = 0;
  const pages = target.pages.map((p) => (p.sec === sec ? (from[k++] ?? p) : p));
  // mehr Seiten in src als in target: nicht übernehmen (Seitenzahl ist festgelegt)
  const stories = { ...target.stories };
  for (const id of ownStories(target, sec)) delete stories[id];
  const merged = { ...target, pages } as T;
  for (const id of ownStories(merged, sec)) {
    if (src.stories[id]) stories[id] = src.stories[id];
  }
  // Geschichten, die auch auf fremden Seiten liegen, bleiben wie in target
  const fonts = [...(target.fonts ?? [])];
  for (const f of src.fonts ?? []) if (!fonts.some((x) => x.css === f.css)) fonts.push(f);
  return { ...merged, stories, ...(fonts.length ? { fonts } : {}) };
}

/** Anzahl der Seiten eines Abschnitts */
export const pagesOf = (d: TeamDoc, sec: string) => d.pages.filter((p) => p.sec === sec).length;

export class TeamError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}

/**
 * Speichern zusammenführen. Gruppe: nur die eigenen, nicht fertigen Abschnitte aus `next`, Seitenzahl muss stimmen.
 * Redaktion: alles aus `next`, aber Abschnitte, die sie nicht angefasst hat (`touched`), so wie sie auf dem Server
 * stehen; die Einteilung (team) ändert nur die Lehrkraft.
 */
export function mergeTeam<T extends TeamDoc>(stored: T, next: T, who: { role: 'redaktion' | 'group'; sections: string[]; teacher: boolean; touched: string[] }): T {
  const team = stored.team;
  if (!team) return next;
  if (who.role === 'group') {
    let out = stored;
    for (const sec of who.sections) {
      const s = team.sections.find((x) => x.id === sec);
      if (!s || s.done) continue;
      if (pagesOf(next, sec) !== pagesOf(stored, sec)) throw new TeamError(`Euer Abschnitt hat ${pagesOf(stored, sec)} Seiten; das legt die Redaktion fest. Für mehr Platz bitte bei ihr nachfragen.`);
      out = replaceSection(out, next, sec);
    }
    return out;
  }
  let out = { ...next, team: who.teacher ? next.team : team } as T;
  for (const s of team.sections) {
    if (who.touched.includes(s.id)) continue;
    if (pagesOf(out, s.id) !== pagesOf(stored, s.id)) continue; // Seitenzahl geändert: Stand der Redaktion gilt
    out = replaceSection(out, stored, s.id);
  }
  return out;
}

/** Stand eines Abschnitts als Text, um Änderungen zu erkennen */
export function sectionSig(d: TeamDoc, sec: string): string {
  const pages = d.pages.filter((p) => p.sec === sec);
  const stories = ownStories(d, sec)
    .sort()
    .map((id) => d.stories[id]);
  return JSON.stringify([pages, stories]);
}
