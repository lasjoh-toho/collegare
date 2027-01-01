/**
 * Strg+C/X/V für Karten und Äste der Mindmap (beide Ansichten; Wunsch Jo, 1. Januar 2027; lib/objectClip.ts).
 * Kopiert wird die gewählte Karte, ein Cluster oder Ast mit den Karten darin. Eingesetzt wird mit neuen Kennungen;
 * Verweise auf andere Karten (Andocken, Abzweigung, Gruppe) fallen weg, weil es sie am Ziel nicht gibt.
 */
import type { MapCard, MapOp, MindMap } from './types';
import { textHtml, type ObjClip, type ObjPayload } from './objectClip';

type Plain = Omit<MapCard, 'children'>;
export interface MapClipItem {
  card: Plain;
  children: Plain[];
}

const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function plain(c: MapCard): Plain {
  const { children: _c, under: _u, fork: _f, start: _s, pick: _p, group: _g, ...rest } = c as MapCard & { group?: number };
  void _c, _u, _f, _s, _p, _g;
  return rest;
}

export function mapCopy(map: MindMap, id: string | null): ObjPayload | null {
  const c = id ? map.cards[id] : null;
  if (!c) return null;
  const kids = c.kind === 'cluster' ? c.children.map((k) => map.cards[k]).filter(Boolean) : [];
  const line = (x: MapCard) => [x.title, x.text].map((s) => s?.trim()).filter(Boolean).join('\n');
  const text = [line(c), ...kids.map((k) => '– ' + line(k).replace(/\n/g, '\n  '))].filter(Boolean).join('\n\n');
  return { kind: 'mindmap', items: [{ card: plain(c), children: kids.map(plain) } satisfies MapClipItem], text, html: textHtml(text), from: `Mindmap „${c.title || 'Karte'}“` };
}

/**
 * Einsetzen: place bestimmt Lage und Eltern der obersten Karte (Karten-Ansicht versetzt, Ast-Ansicht unten angehängt).
 * Aus anderen Editoren wird der Text eine Karte (erste Zeile Titel, Rest Text).
 */
export async function mapPaste(c: ObjClip, send: (op: MapOp, join?: boolean) => Promise<boolean>, place: (card: Plain) => Partial<Plain>): Promise<string | null> {
  let items: MapClipItem[];
  if (c.kind === 'mindmap') items = (c.items as MapClipItem[]).filter((x) => x?.card);
  else {
    const t = c.text.trim();
    if (!t) return null;
    const [first, ...rest] = t.split('\n');
    items = [{ card: { id: '', kind: 'card', title: first.slice(0, 200), text: rest.join('\n').trim().slice(0, 5000), x: 0, y: 0, w: 180, h: 100, color: null, parent: null, owner: null }, children: [] }];
  }
  let last: string | null = null;
  let n = 0;
  for (const it of items) {
    const id = newId();
    const top: Plain = { ...it.card, id, owner: null, ...place(it.card) };
    if (!(await send({ type: 'add', card: top }, n++ > 0))) return last;
    last = id;
    for (const k of it.children) if (!(await send({ type: 'add', card: { ...k, id: newId(), owner: null, parent: id } }, true))) return last;
  }
  return last;
}
