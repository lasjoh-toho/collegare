import { describe, expect, it } from 'vitest';
import * as U from '../src/shared/uebung';

// Zeitstrahl-Skalen (Jo, 27. Dezember 2026): Auto-Bereich, gleicher Abstand, logarithmisch mit Stärke
const items = (vs: number[]) => vs.map((value, i) => ({ id: 'k' + i, text: 'x' + i, value }));
const base: U.LineDef = { min: 0, max: 1, step: 1, tol: 0, marks: false, kind: 'number' };

describe('Zeitstrahl-Skalen', () => {
  it('Auto: 5 % vor und hinter den Ereignissen', () => {
    const l = U.resolvedLine({ ...base, kind: 'year', auto: true }, items([1914, 1989]));
    expect(l.min).toBe(1910);
    expect(l.max).toBe(1993);
    expect(U.resolvedLine({ ...base, auto: true }, [])).toMatchObject({ min: 0, max: 1 });
  });

  it('gleicher Abstand verteilt die Ereignisse gleichmäßig und lässt sich umkehren', () => {
    const l = { ...base, min: 1900, max: 2000, scale: 'even' as const };
    const s = U.makeScale(l, [1914, 1939, 1989]);
    expect([1914, 1939, 1989].map((v) => s.pos(v))).toEqual([0.25, 0.5, 0.75]);
    expect(s.inv(0.5)).toBeCloseTo(1939);
  });

  it('logarithmisch: Größen über Zehnerpotenzen, Stärke 0 fast proportional', () => {
    const vs = [1e-10, 1e-5, 1.7, 1.27e7];
    const l = U.resolvedLine({ ...base, unit: 'm', auto: true, scale: 'log' }, items(vs));
    const s = U.makeScale(l, vs);
    expect(s.log).toBe('up');
    const p = vs.map((v) => s.pos(v));
    expect(p[1] - p[0]).toBeGreaterThan(0.2);
    for (const v of vs) expect(s.inv(s.pos(v)) / v).toBeCloseTo(1, 3);
    const flat = U.makeScale(l, vs, 'log', 0);
    expect(flat.pos(1.7)).toBeLessThan(0.01);
  });

  it('logarithmisch bei Jahren: gemessen an heute, Prüfen mit Toleranz in Prozent', () => {
    const t: U.Task = { id: 't', type: 'timeline', prompt: '', line: { ...base, kind: 'year', auto: true, scale: 'log', tol: 10 }, lineItems: items([-13.8e9, -66e6, 1492]) };
    const l = U.resolvedLine(t.line!, t.lineItems!);
    expect(l.max).toBe(Math.max(1492, new Date().getFullYear()));
    const v = U.check(t, { type: 'timeline', at: { k0: -13e9, k1: -50e6, k2: 1480 } });
    expect(v.marks).toEqual({ k0: true, k1: false, k2: true });
  });
});

describe('Marker mit Auswahl', () => {
  it('pinOptions: der richtige Begriff und andere, ohne doppelte', () => {
    const sp = ['Auge', 'Auge', 'Mund', 'Nase', 'Ohr', 'Kinn', 'Stirn', 'Wange', 'Hals'].map((label, i) => ({ id: 'z' + i, x: 0, y: 0, w: 1, h: 1, label }));
    const six = U.pinOptions(sp, sp[2], 6, 3);
    expect(six).toHaveLength(6);
    expect(six.map((s) => s.label)).toContain('Mund');
    expect(new Set(six.map((s) => s.label)).size).toBe(6);
    expect(U.pinOptions(sp, sp[2], 0, 3)).toHaveLength(8);
  });
});
