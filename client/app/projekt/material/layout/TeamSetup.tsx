'use client';
/**
 * Fenster „Gemeinsame Broschüre“ (Wunsch Jo, 24. Dezember 2026): Die Lehrkraft legt die Redaktion fest und gibt jeder
 * Gruppe einen Abschnitt mit fester Seitenzahl. Die Redaktion sieht hier den Stand und öffnet fertige Abschnitte wieder.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { uid, type LayoutDoc, type LyPage } from '@/lib/layout';
import type { Team, TeamSection } from '@/lib/layoutTeam';
import st from './layout.module.css';

export type TeamInfo = {
  role: 'redaktion' | 'group' | null;
  sections: string[];
  teacher: boolean;
  groups: { id: number; title: string; color?: string | null }[];
  people: { id: number; name: string; groupId: number | null }[];
};

export const SEC_COLORS = ['#2563eb', '#db2777', '#65a30d', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#0f766e'];

/**
 * Seiten den Abschnitten zuordnen: vorne `front` Seiten der Redaktion, dann jede Gruppe mit ihren Seiten, danach der
 * Rest (Redaktion). Vorhandene Seiten eines Abschnitts bleiben, fehlende kommen leer dazu; überzählige werden nur
 * entfernt, wenn sie leer sind.
 */
export function applyTeam(d: LayoutDoc, team: Team | undefined, front: number): { doc: LayoutDoc; error?: string } {
  if (!team) return { doc: { ...d, team: undefined, pages: d.pages.map(({ sec: _s, ...p }) => p) } };
  const bySec = new Map<string, LyPage[]>();
  const loose: LyPage[] = [];
  for (const p of d.pages) {
    if (p.sec && team.sections.some((s) => s.id === p.sec)) bySec.set(p.sec, [...(bySec.get(p.sec) ?? []), p]);
    else loose.push({ ...p, sec: undefined });
  }
  const firstTime = !d.team;
  // beim ersten Einteilen: vorhandene Seiten nach der Titelei der Reihe nach verteilen
  const head = loose.splice(0, Math.min(front, loose.length));
  const pages: LyPage[] = [...head];
  while (pages.length < front) pages.push({ id: uid(), frames: [] });
  for (const s of team.sections) {
    let own = bySec.get(s.id) ?? [];
    if (firstTime) while (own.length < s.pages && loose.length && !loose[0].frames.length) own = [...own, { ...loose.shift()!, sec: s.id }];
    while (own.length < s.pages) own = [...own, { id: uid(), frames: [], sec: s.id }];
    if (own.length > s.pages) {
      const extra = own.slice(s.pages);
      if (extra.some((p) => p.frames.length)) return { doc: d, error: `„${s.title}“ hat auf den letzten ${extra.length} Seiten schon Inhalt. Erst mit der Gruppe klären, was wegfällt.` };
      own = own.slice(0, s.pages);
    }
    pages.push(...own.map((p) => ({ ...p, sec: s.id })));
  }
  pages.push(...loose);
  // Geschichten ohne Rahmen aufräumen
  const fids = new Set(pages.flatMap((p) => p.frames.map((f) => f.id)));
  const stories = Object.fromEntries(Object.entries(d.stories).filter(([, s]) => s.frames.some((f) => fids.has(f))));
  return { doc: { ...d, pages, stories, team } };
}

export function TeamSetup({ d, info, onCancel, onApply, onReopen }: { d: LayoutDoc; info: TeamInfo; onCancel: () => void; onApply: (d: LayoutDoc) => void; onReopen: (sec: string) => void }) {
  const t0 = d.team;
  const [on, setOn] = useState(!!t0);
  const [editors, setEditors] = useState<number[]>(t0?.editors ?? []);
  const [secs, setSecs] = useState<TeamSection[]>(() => t0?.sections ?? info.groups.map((g, k) => ({ id: uid(), groupId: g.id, title: g.title, color: g.color || SEC_COLORS[k % SEC_COLORS.length], pages: 4 })));
  const [front, setFront] = useState(() => (t0 ? d.pages.findIndex((p) => p.sec) : 2));
  const [err, setErr] = useState('');
  const edit = info.teacher;
  const total = useMemo(() => applyTeam(d, on ? { editors, sections: secs.filter((x) => x.pages > 0) } : undefined, Math.max(0, front)).doc.pages.length, [d, on, editors, secs, front]);
  const used = new Set(secs.map((s) => s.groupId));
  const apply = () => {
    const team = on ? { editors, sections: secs.filter((s) => s.pages > 0) } : undefined;
    const r = applyTeam(d, team, Math.max(0, front));
    if (r.error) return setErr(r.error);
    onApply(r.doc);
  };
  return createPortal(
    <div className={st.modalBack} onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className={`${st.modal} ${st.teamModal}`} role="dialog" aria-label="Gemeinsame Broschüre">
        <h2>Gemeinsame Broschüre</h2>
        {edit && (
          <label className={st.setupCheck}>
            <input type="checkbox" checked={on} onChange={() => setOn(!on)} /> Mehrere Gruppen arbeiten an diesem Layout
          </label>
        )}
        {on && (
          <>
            <section className={st.teamSec}>
              <h4>Redaktion</h4>
              <small>Gestaltet Titel, Inhalt und alles Gemeinsame (Schriften, Farben, Raster) und darf alle Seiten bearbeiten. Lehrkräfte gehören immer dazu.</small>
              <div className={st.teamPeople}>
                {info.people.map((p) => (
                  <label key={p.id} className={st.setupCheck}>
                    <input type="checkbox" disabled={!edit} checked={editors.includes(p.id)} onChange={() => setEditors((e) => (e.includes(p.id) ? e.filter((x) => x !== p.id) : [...e, p.id]))} />
                    {p.name}
                    {p.groupId !== null && <small> · {info.groups.find((g) => g.id === p.groupId)?.title}</small>}
                  </label>
                ))}
                {!info.people.length && <small>Noch keine Lernenden im Projekt.</small>}
              </div>
            </section>
            <section className={st.teamSec}>
              <h4>Seiten</h4>
              <div className={st.teamRow}>
                <span className={st.teamDot} style={{ background: 'var(--fg-muted)' }} />
                <b>Redaktion vorne</b> (Titel, Inhalt)
                <span style={{ flex: 1 }} />
                <input type="number" min={0} max={20} disabled={!edit} value={Math.max(0, front)} onChange={(e) => setFront(Math.max(0, Math.min(20, +e.target.value || 0)))} /> Seiten
              </div>
              {secs.map((s) => (
                <div key={s.id} className={st.teamRow}>
                  <input type="color" disabled={!edit} value={s.color ?? SEC_COLORS[0]} onChange={(e) => setSecs((x) => x.map((y) => (y.id === s.id ? { ...y, color: e.target.value } : y)))} title="Farbe des Abschnitts" />
                  <select disabled={!edit} value={s.groupId} onChange={(e) => setSecs((x) => x.map((y) => (y.id === s.id ? { ...y, groupId: +e.target.value, title: info.groups.find((g) => g.id === +e.target.value)?.title ?? y.title } : y)))} aria-label="Gruppe">
                    {info.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                  <input className={st.teamTitle} disabled={!edit} value={s.title} onChange={(e) => setSecs((x) => x.map((y) => (y.id === s.id ? { ...y, title: e.target.value } : y)))} aria-label="Titel des Abschnitts" />
                  {s.done ? (
                    <button type="button" className="btn" onClick={() => onReopen(s.id)} title="Abschnitt wieder zum Bearbeiten öffnen">
                      fertig ✓ · öffnen
                    </button>
                  ) : (
                    <small>in Arbeit</small>
                  )}
                  <input type="number" min={0} max={40} disabled={!edit} value={s.pages} onChange={(e) => setSecs((x) => x.map((y) => (y.id === s.id ? { ...y, pages: Math.max(0, Math.min(40, +e.target.value || 0)) } : y)))} /> Seiten
                  {edit && (
                    <button type="button" className={st.teamDel} onClick={() => setSecs((x) => x.filter((y) => y.id !== s.id))} title="Abschnitt entfernen (seine Seiten gehören dann der Redaktion)">
                      ×
                    </button>
                  )}
                </div>
              ))}
              {edit && (
                <button type="button" className="btn" onClick={() => setSecs((x) => [...x, { id: uid(), groupId: info.groups.find((g) => !used.has(g.id))?.id ?? info.groups[0]?.id ?? 0, title: info.groups.find((g) => !used.has(g.id))?.title ?? 'Abschnitt', color: SEC_COLORS[x.length % SEC_COLORS.length], pages: 2 }])} disabled={!info.groups.length}>
                  + Abschnitt
                </button>
              )}
              <small className={d.kind === 'broschuere' && total % 4 ? st.setupWarn : ''}>
                Zusammen {total} Seiten{d.kind === 'broschuere' && total % 4 ? `: Für den Broschürendruck braucht es ein Vielfaches von 4 (${Math.ceil(total / 4) * 4}).` : '.'} Die Seitenzahl einer Gruppe ändert nur die Lehrkraft, am besten nach Rücksprache, weil sich damit alle folgenden Seiten verschieben.
              </small>
            </section>
          </>
        )}
        {err && <p className={st.setupWarn}>{err}</p>}
        <div className={st.modalFoot} style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={onCancel}>
            {edit ? 'Abbrechen' : 'Schließen'}
          </button>
          {edit && (
            <button type="button" className="btn primary" onClick={apply}>
              Übernehmen
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
