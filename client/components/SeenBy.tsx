'use client';
/**
 * Wer sieht ein Material (Jo, 29. Dezember 2026: „viel kürzer“): ein kleines Feld mit Auge. „Entwurf“ = nur
 * Lehrkräfte, sonst Auge mit den Gewählten („alle“ oder z. B. „Frankreich, Tunesien“). Ein Klick klappt eine
 * Mehrfachauswahl auf; jede Änderung wird sofort gespeichert.
 */
import { useEffect, useRef, useState } from 'react';
import { patch } from '@/lib/api';
import { Icon } from './Icon';
import type { Audience, Material, Target } from './Materials';
import st from './seenBy.module.css';

export function seenText(x: Pick<Material, 'visible' | 'audience'>, t: Pick<Target, 'groups' | 'members'>): string {
  if (!x.visible) return 'Entwurf';
  const a = x.audience;
  if (!a || (!a.groups.length && !a.users.length)) return 'alle';
  const names = [...a.groups.map((g) => t.groups.find((y) => y.id === g)?.title ?? 'Gruppe'), ...a.users.map((u) => t.members.find((y) => y.id === u)?.name ?? 'Person')];
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
}

export function SeenBy({ projectId, x, target, onSaved, onError }: { projectId: number; x: Material; target: Target; onSaved: () => void; onError: (e: unknown) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => (document.removeEventListener('pointerdown', close), document.removeEventListener('keydown', esc));
  }, [open]);

  const a: Audience = x.audience ?? { groups: [], users: [] };
  const all = x.visible && !a.groups.length && !a.users.length;
  const put = (visible: boolean, audience: Audience | null) =>
    patch(`/api/projects/${projectId}/materials/${x.id}`, { visible, audience: audience && (audience.groups.length || audience.users.length) ? audience : null }).then(onSaved, onError);
  const toggle = (k: 'groups' | 'users', id: number) => {
    const base: Audience = x.visible ? a : { groups: [], users: [] };
    const next = { ...base, [k]: base[k].includes(id) ? base[k].filter((y) => y !== id) : [...base[k], id] };
    // nichts mehr gewählt = wieder Entwurf
    if (!next.groups.length && !next.users.length) return put(false, null);
    return put(true, next);
  };
  const on = (k: 'groups' | 'users', id: number) => x.visible && a[k].includes(id);
  const text = seenText(x, target);

  return (
    <span className={st.wrap} ref={ref}>
      <button className={`${st.chip} ${x.visible ? st.shown : st.draft}`} onClick={() => setOpen((o) => !o)} aria-haspopup="true" aria-expanded={open} title={x.visible ? `Sichtbar für ${text}` : 'Entwurf: nur Lehrkräfte sehen es'}>
        <Icon name={x.visible ? 'eye' : 'eyeOff'} size={13} />
        <span>{x.visible ? text : 'Entwurf'}</span>
      </button>
      {open && (
        <div className={st.menu} role="menu">
          <label className={st.opt}>
            <input type="checkbox" checked={!x.visible} onChange={() => void put(false, x.audience)} />
            <Icon name="eyeOff" size={13} /> Entwurf <span className="muted">(nur Lehrkräfte)</span>
          </label>
          <label className={st.opt}>
            <input type="checkbox" checked={all} onChange={() => void (all ? put(false, null) : put(true, null))} />
            <Icon name="eye" size={13} /> alle Lernenden
          </label>
          {target.groups.length > 0 && <div className={st.sep}>Gruppen</div>}
          {target.groups.map((g) => (
            <label key={`g${g.id}`} className={st.opt}>
              <input type="checkbox" checked={on('groups', g.id)} onChange={() => void toggle('groups', g.id)} /> {g.title}
            </label>
          ))}
          {target.members.length > 0 && <div className={st.sep}>Einzelne</div>}
          {target.members.map((u) => (
            <label key={`u${u.id}`} className={st.opt}>
              <input type="checkbox" checked={on('users', u.id)} onChange={() => void toggle('users', u.id)} /> {u.name}
            </label>
          ))}
        </div>
      )}
    </span>
  );
}
