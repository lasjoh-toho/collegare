/** Kartendaten der Infografik (Natural Earth, gemeinfrei; scripts/karten.py), einmal geladen und zwischengespeichert */
import { BASE_PATH } from '@/lib/api';

export type MapData = { w: number; h: number; areas: { id: string; name: string; d: string; x: number; y: number }[] };
export const maps = new Map<string, MapData>();
const loading = new Map<string, Promise<MapData | null>>();
export function loadMap(name: string): Promise<MapData | null> {
  if (maps.has(name)) return Promise.resolve(maps.get(name)!);
  let p = loading.get(name);
  if (!p) {
    p = fetch(`${BASE_PATH}/karten/${name}.json?v=${process.env.NEXT_PUBLIC_DATA_V ?? ''}`)
      .then((r) => (r.ok ? (r.json() as Promise<MapData>) : null))
      .then((d) => (d && maps.set(name, d), d))
      .catch(() => null);
    loading.set(name, p);
  }
  return p;
}
export const ALIAS: Record<string, string> = { grossbritannien: 'vereinigtes königreich', 'großbritannien': 'vereinigtes königreich', england: 'vereinigtes königreich', uk: 'vereinigtes königreich', usa: 'vereinigte staaten', zypern: 'republik zypern', moldau: 'republik moldau', moldawien: 'republik moldau', bremen: 'bremen', 'tschechische republik': 'tschechien', holland: 'niederlande' };
export const norm = (s: string) => s.trim().toLowerCase();

/** Gebiet zu einem Namen (auch Kurzformen wie „USA“) */
export function findArea(m: MapData, t: string) {
  const n = ALIAS[norm(t)] ?? norm(t);
  return m.areas.find((a) => norm(a.name) === n || norm(a.id) === n) ?? m.areas.find((a) => norm(a.name).startsWith(n));
}
