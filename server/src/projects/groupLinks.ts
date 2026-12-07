/**
 * Verbindung zwischen Knoten der Themen-Mindmap und Gruppen (Wunsch Jo, 7. Dezember 2026): Ein Knoten gehört fest zu
 * einer Gruppe (card.group). Gleich benannte Knoten verbinden sich von selbst, auch wenn die Gruppe erst später
 * entsteht; benennt die Lehrkraft die Gruppe um, folgt der Knoten. Wer sich in einem Unterast eines Gruppenknotens
 * einträgt, kommt in diese Gruppe, mit dem Unterast als Thema (Rolle im Gruppen-Board).
 */
import type { MapCard, MindMap } from './maps.js';
import { emptyLines } from './outlineLines.js';

export const normTitle = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');

/** Gruppenverbindungen abgleichen; true, wenn sich etwas geändert hat. */
export function syncGroupLinks(m: MindMap, groups: { id: number; title: string }[]): boolean {
  let changed = false;
  const byId = new Map(groups.map((g) => [g.id, g]));
  const linked = new Set<number>();
  const cards = Object.values(m.cards);
  for (const c of cards) {
    if (c.group == null) continue;
    const g = byId.get(c.group);
    if (!g || linked.has(g.id)) {
      delete c.group;
      changed = true;
      continue;
    }
    linked.add(g.id);
    if (g.title.trim() && c.title !== g.title.trim().slice(0, 200)) {
      c.title = g.title.trim().slice(0, 200);
      changed = true;
    }
  }
  const byTitle = new Map<string, number>();
  for (const g of groups) if (g.title.trim() && !linked.has(g.id) && !byTitle.has(normTitle(g.title))) byTitle.set(normTitle(g.title), g.id);
  if (!byTitle.size) return changed;
  // oberste Knoten zuerst, damit ein gleichnamiger Unterast nicht den Hauptknoten verdrängt
  const order = [...m.roots.map((id) => m.cards[id]).filter(Boolean), ...cards.filter((c) => !m.roots.includes(c.id))];
  for (const c of order) {
    if (c.group != null) continue;
    const gid = byTitle.get(normTitle(c.title));
    if (gid === undefined) continue;
    c.group = gid;
    byTitle.delete(normTitle(c.title));
    changed = true;
  }
  return changed;
}

/** Nächster Knoten nach oben (Unterast → Knoten davor, Karte → Cluster) */
const up = (m: MindMap, c: MapCard): MapCard | null => (c.under ? (m.cards[c.under] ?? null) : c.parent ? (m.cards[c.parent] ?? null) : null);

/** Gruppe, zu der ein Knoten gehört: er selbst oder ein Knoten darüber ist mit einer Gruppe verbunden; sonst null */
export function groupOfCard(m: MindMap, id: string): number | null {
  let c: MapCard | null = m.cards[id] ?? null;
  for (let i = 0; c && i < 64; i++) {
    if (c.group != null) return c.group;
    c = up(m, c);
  }
  return null;
}

/**
 * Start der Gruppen-Mindmap (Wunsch Jo, 7. Dezember 2026): Die Gruppe macht mit ihrem Knoten als Zentrum weiter und
 * übernimmt dessen Unteräste aus der Themen-Mindmap. Direkte Unteräste werden Äste am Zentrum, tiefere bleiben, wie sie
 * hängen; Lage und Linienführung ordnen sich neu. null, wenn kein Knoten mit der Gruppe verbunden ist.
 */
export function groupStart(topic: MindMap, groupId: number): MindMap | null {
  const root = Object.values(topic.cards).find((c) => c.group === groupId);
  if (!root) return null;
  const keep = new Set<string>();
  const direct = (c: MapCard) => c.under === root.id || (!c.under && c.parent === root.id);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of Object.values(topic.cards)) {
      if (keep.has(c.id) || c.kind === 'cluster') continue;
      if (direct(c) || (c.under && keep.has(c.under))) {
        keep.add(c.id);
        grew = true;
      }
    }
  }
  const out: MindMap = { v: 1, cards: {}, roots: [], links: [], outline: null, lines: emptyLines() };
  let y = 0;
  for (const id of keep) {
    const c: MapCard = JSON.parse(JSON.stringify(topic.cards[id]));
    delete c.group;
    c.pick = false;
    c.parent = null;
    c.children = [];
    c.bx = null;
    c.by = null;
    c.start = null;
    c.via = [];
    c.free = false;
    if (direct(topic.cards[id])) {
      c.under = null;
      c.fork = null;
    } else if (c.fork && !keep.has(c.fork.from)) c.fork = null;
    c.x = 0;
    c.y = y;
    y += c.h + 20;
    out.cards[id] = c;
    out.roots.push(id);
  }
  out.links = topic.links.filter((l) => keep.has(l.from) && keep.has(l.to)).map((l) => ({ ...l }));
  return out;
}
