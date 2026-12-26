/** GeoGebra als Projektwerkzeug (Wunsch Jo vom 22. Dezember 2026): gemeinsame Typen für Werkzeug-Seite und Folien */
import { BASE_PATH } from './api';

export type GgbApp = 'graphing' | 'geometry' | 'classic' | '3d' | 'cas';
export const GGB_APP_TITLE: Record<GgbApp, string> = {
  graphing: 'Grafikrechner',
  geometry: 'Geometrie',
  classic: 'GeoGebra Classic',
  '3d': '3D-Rechner',
  cas: 'CAS-Rechner',
};
export const GGB_APP_SUB: Record<GgbApp, string> = {
  graphing: 'Funktionen zeichnen, Schnittpunkte, Schieberegler',
  geometry: 'Konstruieren mit Zirkel und Lineal',
  classic: 'Alle Ansichten: Algebra, Grafik, Tabelle, CAS',
  '3d': 'Körper und Flächen im Raum',
  cas: 'Rechnen mit Termen und Gleichungen',
};

export interface GgbItem {
  id: number;
  scope: string;
  title: string;
  app: GgbApp;
  version: number;
  updatedAt: number;
  hasImage: boolean;
  by: string;
}
export interface GgbScope {
  scope: string;
  title: string;
  test: boolean;
  items: GgbItem[];
}
export interface GgbList {
  role: 'teacher' | 'student';
  write: boolean;
  scopes: GgbScope[];
}

/** Bild einer Konstruktion (Übersicht, Folien); die Version im Pfad hält es im Browser, bis sich etwas ändert */
export const ggbImageUrl = (projectId: number, it: Pick<GgbItem, 'scope' | 'id' | 'version'>) =>
  `${BASE_PATH}/api/projects/${projectId}/geogebra/${encodeURIComponent(it.scope)}/${it.id}/bild.png?v=${it.version}`;

