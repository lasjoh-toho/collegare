/**
 * Mindmap des Projekts für den Baustein „Mindmap“ der Infografik (Wunsch Jo, 23. Dezember 2026: „die Übernahme
 * unserer Mindmaps hierhin“). Holt die Mindmap über den Socket wie die Gliederung (map:join) und macht daraus
 * Äste (Knoten ohne Ast darüber) mit ihren Karten als Zweige. Gibt es nur einen obersten Knoten, ist er das Thema.
 */
import { projectSocket } from '@/lib/api';
import { kidsOf } from '@/lib/lines';
import type { MapCard, MindMap } from '@/lib/types';
import type { InfoItem } from '@/lib/infoDoc';

type Join = { ok: boolean; error?: string; map?: MindMap; scope?: string | null; scopes?: { scope: string; title: string }[] };

export function mindmapToItems(m: MindMap): { topic: string; items: InfoItem[] } {
  const roots = m.roots
    .map((id) => m.cards[id])
    .filter((c): c is MapCard => !!c && !(c.under && m.cards[c.under]) && !!c.title.trim())
    .sort((a, b) => a.y - b.y || a.x - b.x);
  let topic = '';
  let branches = roots;
  if (roots.length === 1 && kidsOf(m, roots[0]).length) {
    topic = roots[0].title;
    branches = kidsOf(m, roots[0]);
  }
  const items: InfoItem[] = [];
  for (const c of branches) {
    if (!c.title.trim()) continue;
    items.push({ t: c.title.trim(), d: c.text?.trim() || undefined, lv: 1 });
    // Zweige: Karten am Ast und Karten in Karten, flach unter dem Ast
    const walk = (k: MapCard, depth: number) => {
      for (const x of kidsOf(m, k)) {
        if (x.title.trim()) items.push({ t: x.title.trim(), lv: 2 });
        if (depth < 3) walk(x, depth + 1);
      }
    };
    walk(c, 1);
  }
  return { topic, items };
}

export function mindmapItems(projectId: number, scope?: string): Promise<{ topic: string; items: InfoItem[]; scopes: { scope: string; title: string }[]; map: MindMap; title: string }> {
  return new Promise((resolve, reject) => {
    const so = projectSocket();
    const done = (f: () => void) => (clearTimeout(t), so.disconnect(), f());
    const t = setTimeout(() => done(() => reject(new Error('Die Mindmap antwortet nicht.'))), 8000);
    so.on('connect', () =>
      so.emit('map:join', { projectId, scope }, (r: Join) => {
        if (!r?.ok) return done(() => reject(new Error(r?.error ?? 'Mindmap nicht erreichbar')));
        // leer: andere Mindmaps (z. B. die Themen-Mindmap) zur Auswahl mitgeben
        const empty = (msg: string) => done(() => reject(Object.assign(new Error(msg), { scopes: r.scopes ?? [] })));
        if (!r.map) return empty('In diesem Projekt gibt es noch keine Mindmap.');
        const o = mindmapToItems(r.map);
        if (!o.items.length) return empty('Diese Mindmap ist noch leer.');
        const title = r.scopes?.find((x) => x.scope === r.scope)?.title ?? '';
        done(() => resolve({ ...o, scopes: r.scopes ?? [], map: r.map!, title }));
      }),
    );
    so.on('connect_error', () => done(() => reject(new Error('Keine Verbindung zur Mindmap.'))));
  });
}
