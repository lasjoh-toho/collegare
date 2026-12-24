import { describe, expect, it } from 'vitest';
import { diffOf, mergeTeam, TeamError, type TeamDoc } from '../src/shared/layoutTeam.js';

const doc = (): TeamDoc => ({
  team: { editors: [9], sections: [{ id: 'a', groupId: 1, title: 'A', pages: 1 }, { id: 'b', groupId: 2, title: 'B', pages: 1 }] },
  pages: [{ id: 'p0', frames: [{ id: 'f0', story: 's0' }] }, { id: 'pa', sec: 'a', frames: [{ id: 'fa', story: 'sa' }] }, { id: 'pb', sec: 'b', frames: [{ id: 'fb', story: 'sb' }] }],
  stories: { s0: { frames: ['f0'], html: 'Titel' }, sa: { frames: ['fa'], html: 'A alt' }, sb: { frames: ['fb'], html: 'B alt' } } as never,
});
const html = (d: TeamDoc, id: string) => (d.stories[id] as unknown as { html: string }).html;

describe('gemeinsame Broschüre', () => {
  it('Gruppe ändert nur ihren Abschnitt', () => {
    const stored = doc();
    const next = doc();
    (next.stories.sa as unknown as { html: string }).html = 'A neu';
    (next.stories.sb as unknown as { html: string }).html = 'B von A überschrieben';
    (next.stories.s0 as unknown as { html: string }).html = 'Titel von A';
    const out = mergeTeam(stored, next, { role: 'group', sections: ['a'], teacher: false, touched: [] });
    expect(html(out, 'sa')).toBe('A neu');
    expect(html(out, 'sb')).toBe('B alt');
    expect(html(out, 's0')).toBe('Titel');
  });
  it('Seitenzahl der Gruppe ist fest', () => {
    const next = doc();
    next.pages.push({ id: 'pa2', sec: 'a', frames: [] });
    expect(() => mergeTeam(doc(), next, { role: 'group', sections: ['a'], teacher: false, touched: [] })).toThrow(TeamError);
  });
  it('fertiger Abschnitt bleibt gesperrt', () => {
    const stored = doc();
    stored.team!.sections[0].done = { at: 1, by: 1 };
    const next = doc();
    (next.stories.sa as unknown as { html: string }).html = 'A neu';
    expect(html(mergeTeam(stored, next, { role: 'group', sections: ['a'], teacher: false, touched: [] }), 'sa')).toBe('A alt');
  });
  it('Redaktion überschreibt nicht, was sie nicht angefasst hat', () => {
    const stored = doc();
    (stored.stories.sb as unknown as { html: string }).html = 'B inzwischen neu';
    const next = doc();
    (next.stories.s0 as unknown as { html: string }).html = 'Neuer Titel';
    const out = mergeTeam(stored, next, { role: 'redaktion', sections: ['a', 'b'], teacher: false, touched: [] });
    expect(html(out, 's0')).toBe('Neuer Titel');
    expect(html(out, 'sb')).toBe('B inzwischen neu');
  });
});

describe('Redaktion Seite für Seite (zwei Personen gleichzeitig)', () => {
  const H = (d: TeamDoc, id: string, t: string) => ((d.stories[id] as unknown as { html: string }).html = t);
  it('zwei aus der Redaktion ändern verschiedene Seiten: beide Änderungen bleiben', () => {
    const base = doc();
    const a = doc();
    H(a, 's0', 'Titel von Frau A');
    const b = doc();
    H(b, 'sb', 'B von Herrn B');
    const s1 = mergeTeam(base, a, { role: 'redaktion', sections: [], teacher: false, touched: [], diff: diffOf(a, doc()) });
    const s2 = mergeTeam(s1, b, { role: 'redaktion', sections: [], teacher: false, touched: [], diff: diffOf(b, doc()) });
    expect(html(s2, 's0')).toBe('Titel von Frau A');
    expect(html(s2, 'sb')).toBe('B von Herrn B');
  });
  it('neue Seite der einen, Seite gelöscht von der anderen', () => {
    const a = doc();
    a.pages.splice(1, 0, { id: 'neu', frames: [] });
    const b = doc();
    b.pages = b.pages.filter((p) => p.id !== 'pb');
    const s1 = mergeTeam(doc(), a, { role: 'redaktion', sections: [], teacher: true, touched: [], diff: diffOf(a, doc()) });
    const s2 = mergeTeam(s1, b, { role: 'redaktion', sections: [], teacher: true, touched: [], diff: diffOf(b, doc()) });
    expect(s2.pages.map((p) => p.id)).toEqual(['p0', 'neu', 'pa']);
  });
  it('Notizen kommen nie mit dem Speichern', () => {
    const stored = { ...doc(), notes: [{ id: 'n1', page: 'p0', x: 1, y: 1, by: 2, name: 'Anna', text: 'Hallo', at: 1 }] };
    const next = doc();
    const out = mergeTeam(stored, next, { role: 'redaktion', sections: [], teacher: true, touched: [], diff: diffOf(next, doc()) });
    expect(out.notes?.length).toBe(1);
    const g = mergeTeam(stored, { ...doc(), notes: [] }, { role: 'group', sections: ['a'], teacher: false, touched: [] });
    expect(g.notes?.length).toBe(1);
  });
});
