import { describe, expect, it } from 'vitest';
import { emptyLines, joinWithPrev, type LinePoint } from '../../client/lib/lines';

const pt = (id: string, sub: LinePoint[] = []): LinePoint => ({ id, key: id, card: null, title: id, owner: null, hidden: false, removed: false, items: [{ id: 'i' + id, note: 1, card: null, label: 'N', kind: 'note', visible: true, by: 1, items: [] }], sub });

describe('Gliederung: Punkte verbinden', () => {
  it('hängt Objekte und Unterpunkte an den Punkt darüber, der untere kommt unter „Entfernt“', () => {
    const l = emptyLines();
    l.ausarb.points = [pt('a'), pt('b', [pt('b1')]), pt('c')];
    const r = joinWithPrev(l, 'ausarb', 'b');
    const [a, b] = r.ausarb.points;
    expect(a.items.map((x) => x.id)).toEqual(['ia', 'ib']);
    expect(a.sub.map((x) => x.id)).toEqual(['b1']);
    expect(b).toMatchObject({ removed: true, items: [], sub: [] });
    // entfernte Punkte dazwischen zählen nicht: c verbindet sich mit a
    const r2 = joinWithPrev(r, 'ausarb', 'c');
    expect(r2.ausarb.points[0].items.map((x) => x.id)).toEqual(['ia', 'ib', 'ic']);
    // der erste Punkt hat keinen darüber
    expect(joinWithPrev(l, 'ausarb', 'a')).toBe(l);
    // Unterpunkte nur mit Geschwistern
    expect(joinWithPrev(l, 'ausarb', 'b1')).toBe(l);
  });
});
