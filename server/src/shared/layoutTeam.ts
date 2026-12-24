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
/** Notiz auf einer Seite (Position in mm); ändern nur über den eigenen Weg am Server, nie mit dem Speichern */
export type LyNote = { id: string; page: string; x: number; y: number; by: number; name: string; text: string; at: number; done?: boolean; re?: { by: number; name: string; text: string; at: number }[] };
export type TeamDoc = { pages: Pg[]; stories: Record<string, St>; fonts?: { css: string }[]; team?: Team; notes?: LyNote[] };
/** Was eine Person seit ihrem letzten Abgleich geändert hat: Seiten (ids), Reihenfolge der Seiten, Gemeinsames */
export type Diff = { pages: string[]; order: boolean; meta: boolean; gone?: string[] };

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
export function mergeTeam<T extends TeamDoc>(stored: T, next: T, who: { role: 'redaktion' | 'group'; sections: string[]; teacher: boolean; touched: string[]; diff?: Diff }): T {
  const team = stored.team;
  const notes = stored.notes;
  const keepNotes = (d: T): T => {
    const o = { ...d } as T;
    if (notes) o.notes = notes;
    else delete o.notes;
    return o;
  };
  if (who.role === 'redaktion' && who.diff) {
    const out = mergePages(stored, next, who.diff);
    return keepNotes(team || next.team ? ({ ...out, team: who.teacher ? next.team : team } as T) : out);
  }
  if (!team) return keepNotes(next);
  if (who.role === 'group' && who.diff) {
    // Seite für Seite, nur eigene Seiten in nicht fertigen Abschnitten; Reihenfolge und Gemeinsames nie
    const open = new Set(team.sections.filter((x) => who.sections.includes(x.id) && !x.done).map((x) => x.id));
    const sec = new Map(stored.pages.map((p) => [p.id, p.sec]));
    const pages = who.diff.pages.filter((id) => open.has(sec.get(id) ?? ''));
    const out = mergePages(stored, next, { pages, order: false, meta: false });
    out.pages = out.pages.map((p) => (p.sec === sec.get(p.id) ? p : { ...p, sec: sec.get(p.id) }));
    return keepNotes(out);
  }
  if (who.role === 'group') return keepNotes(mergeGroup(stored, next, who.sections));
  return keepNotes(mergeOld(stored, next, who));
}

function mergeGroup<T extends TeamDoc>(stored: T, next: T, sections: string[]): T {
  const team = stored.team!;
  let out = stored;
  for (const sec of sections) {
    const s = team.sections.find((x) => x.id === sec);
    if (!s || s.done) continue;
    if (pagesOf(next, sec) !== pagesOf(stored, sec)) throw new TeamError(`Euer Abschnitt hat ${pagesOf(stored, sec)} Seiten; das legt die Redaktion fest. Für mehr Platz bitte bei ihr nachfragen.`);
    out = replaceSection(out, next, sec);
  }
  return out;
}

function mergeOld<T extends TeamDoc>(stored: T, next: T, who: { teacher: boolean; touched: string[] }): T {
  const team = stored.team!;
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

/** Geschichten, die auf einer Seite liegen */
function storiesOn(p: Pg | undefined): string[] {
  return p ? [...new Set(p.frames.map((f) => f.story).filter((x): x is string => !!x))] : [];
}
/** Seite samt ihren Geschichten als Text, um Änderungen zu erkennen */
export function pageSig(d: TeamDoc, id: string): string {
  const p = d.pages.find((x) => x.id === id);
  return p ? JSON.stringify([p, storiesOn(p).map((s) => d.stories[s] ?? null)]) : '';
}
const NOT_META = new Set(['pages', 'stories', 'notes', 'team', 'fonts']);
/** Alles Gemeinsame außer Seiten (Format, Farben, Formate, Raster …) als Text */
export function metaSig(d: TeamDoc): string {
  const r = d as unknown as Record<string, unknown>;
  return JSON.stringify(Object.keys(r).filter((k) => !NOT_META.has(k)).sort().map((k) => [k, r[k]]));
}
/** Was `d` gegenüber `base` geändert hat */
export function diffOf(d: TeamDoc, base: TeamDoc): Diff {
  const ids = (x: TeamDoc) => x.pages.map((p) => p.id).join(',');
  const have = new Set(d.pages.map((p) => p.id));
  return { pages: d.pages.filter((p) => pageSig(d, p.id) !== pageSig(base, p.id)).map((p) => p.id), order: ids(d) !== ids(base), meta: metaSig(d) !== metaSig(base), gone: base.pages.filter((p) => !have.has(p.id)).map((p) => p.id) };
}

/**
 * Seite für Seite zusammenführen (Wunsch Jo, 24. Dezember 2026: niemand verliert Arbeit, auch wenn mehrere der Redaktion
 * gleichzeitig speichern). Von `next` kommen nur die Seiten, die die Person geändert hat (samt Texten darauf), die
 * Reihenfolge nur, wenn sie sie geändert hat, das Gemeinsame nur, wenn sie es geändert hat; alles andere wie in `stored`.
 */
export function mergePages<T extends TeamDoc>(stored: T, next: T, diff: Diff): T {
  const mine = new Set(diff.pages);
  const sp = new Map(stored.pages.map((p) => [p.id, p]));
  const np = new Map(next.pages.map((p) => [p.id, p]));
  const pick = (id: string) => (mine.has(id) ? np.get(id) : (sp.get(id) ?? np.get(id)));
  let pages: Pg[];
  if (diff.order) {
    // eigene Reihenfolge; Seiten, die andere inzwischen angelegt haben, kommen hinter ihre Vorgängerseite
    const gone = new Set(diff.gone ?? []);
    pages = next.pages.map((p) => pick(p.id)!);
    stored.pages.forEach((p, k) => {
      if (np.has(p.id) || gone.has(p.id)) return;
      const prev = k > 0 ? pages.findIndex((x) => x.id === stored.pages[k - 1].id) : -1;
      pages.splice(prev >= 0 ? prev + 1 : k === 0 ? 0 : pages.length, 0, p);
    });
  } else {
    pages = stored.pages.map((p) => pick(p.id)!);
    // Seiten, die andere inzwischen gelöscht haben, kommen nicht zurück, auch wenn ich darauf geändert habe
  }
  const stories = { ...stored.stories };
  for (const id of diff.pages) {
    for (const s of storiesOn(sp.get(id))) if (!next.stories[s]) delete stories[s];
    for (const s of storiesOn(np.get(id))) if (next.stories[s]) stories[s] = next.stories[s];
  }
  // Geschichten ohne Rahmen auf einer Seite entfallen
  const used = new Set(pages.flatMap((p) => storiesOn(p)));
  for (const s of Object.keys(stories)) if (!used.has(s) && !next.stories[s]) delete stories[s];
  const meta = diff.meta ? next : stored;
  const out = { ...(meta as T), pages, stories } as T;
  const fonts = [...(stored.fonts ?? [])];
  for (const f of next.fonts ?? []) if (!fonts.some((x) => x.css === f.css)) fonts.push(f);
  if (fonts.length) out.fonts = fonts;
  return out;
}
