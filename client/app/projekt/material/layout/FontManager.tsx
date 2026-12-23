'use client';
/**
 * Fenster „Schriften verwalten“ (Wunsch Jo, 24. Dezember 2026: „mach das gerne so, das man fonts hinzufügen kann und
 * einsortieren kann“). Alle Schriften nach Gruppen mit Schriftprobe; jede Schrift lässt sich in eine andere oder neue
 * Gruppe verschieben oder ausblenden, eigene Schriftdateien kommen dazu. Gilt für diese Person in diesem Browser.
 */
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fontCss } from '@/lib/layout';
import { BASE_GROUPS, OWN_GROUP, readFontFile, savePrefs, useFontLibrary } from '@/lib/fontLibrary';
import st from './layout.module.css';

export function FontManager({ onClose }: { onClose: () => void }) {
  const lib = useFontLibrary();
  const { prefs } = lib;
  const [sample, setSample] = useState('Fünf Bücher über Bäume, Quark & Zebras');
  const [newGroup, setNewGroup] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const save = (p: typeof prefs) => {
    try {
      savePrefs(p);
      setErr('');
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const groups = lib.allGroups;
  const move = (css: string, g: string) => {
    save({ ...prefs, move: { ...prefs.move, [css]: g }, groups: prefs.groups.includes(g) ? prefs.groups : [...prefs.groups, g] });
  };
  const toggleHide = (css: string) => save({ ...prefs, hidden: prefs.hidden.includes(css) ? prefs.hidden.filter((x) => x !== css) : [...prefs.hidden, css] });
  const addGroup = () => {
    const g = newGroup.trim();
    if (!g || groups.includes(g)) return setNewGroup('');
    save({ ...prefs, groups: [...prefs.groups, g] });
    setNewGroup('');
  };
  const shiftGroup = (g: string, dir: -1 | 1) => {
    const gs = [...groups];
    const i = gs.indexOf(g);
    const j = i + dir;
    if (j < 0 || j >= gs.length) return;
    [gs[i], gs[j]] = [gs[j], gs[i]];
    save({ ...prefs, groups: gs });
  };
  const dropGroup = (g: string) => {
    // Schriften der Gruppe gehen zurück an ihren Ursprung
    const move2 = Object.fromEntries(Object.entries(prefs.move).filter(([, v]) => v !== g));
    const own = prefs.own.map((f) => (f.group === g ? { ...f, group: OWN_GROUP } : f));
    save({ ...prefs, groups: prefs.groups.filter((x) => x !== g), move: move2, own });
  };
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      let own = [...prefs.own];
      for (const fl of Array.from(files)) {
        const { name, src } = await readFontFile(fl);
        let css = name;
        for (let n = 2; lib.all.some((f) => f.css === css) || own.some((f) => f.css === css); n++) css = `${name} ${n}`;
        own = [...own, { css, label: css, group: OWN_GROUP, src }];
      }
      save({ ...prefs, own, groups: prefs.groups.includes(OWN_GROUP) ? prefs.groups : [...prefs.groups, OWN_GROUP] });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };
  const rename = (css: string, label: string) => save({ ...prefs, own: prefs.own.map((f) => (f.css === css ? { ...f, label } : f)) });
  const remove = (css: string) => save({ ...prefs, own: prefs.own.filter((f) => f.css !== css) });
  const reset = () => save({ groups: [...BASE_GROUPS, ...(prefs.own.length ? [OWN_GROUP] : [])], move: {}, hidden: [], own: prefs.own });

  const hiddenN = prefs.hidden.length;
  return createPortal(
    <div className={st.modalBack} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`${st.modal} ${st.fontModal}`} role="dialog" aria-label="Schriften verwalten">
        <h2>Schriften verwalten</h2>
        <div className={st.fontTools}>
          <input value={sample} onChange={(e) => setSample(e.target.value)} placeholder="Schriftprobe" aria-label="Schriftprobe" />
          <button type="button" className="btn primary" onClick={() => file.current?.click()} disabled={busy}>
            {busy ? 'Liest …' : 'Schrift hinzufügen …'}
          </button>
          <input ref={file} type="file" hidden multiple accept=".woff2,.woff,.ttf,.otf" onChange={(e) => void add(e.target.files)} />
        </div>
        {err && <p className={st.setupWarn}>{err}</p>}
        <div className={st.fontGroups}>
          {groups.map((g, gi) => {
            const items = lib.all.filter((f) => f.group === g && (showHidden || !prefs.hidden.includes(f.css)));
            const custom = !BASE_GROUPS.includes(g);
            return (
              <section key={g}>
                <header>
                  <b>{g}</b>
                  <small>{items.length}</small>
                  <span style={{ flex: 1 }} />
                  <button type="button" onClick={() => shiftGroup(g, -1)} disabled={gi === 0} title="Gruppe nach oben">
                    ↑
                  </button>
                  <button type="button" onClick={() => shiftGroup(g, 1)} disabled={gi === groups.length - 1} title="Gruppe nach unten">
                    ↓
                  </button>
                  {custom && (
                    <button type="button" onClick={() => dropGroup(g)} title="Gruppe auflösen; ihre Schriften gehen an ihren alten Platz zurück">
                      Auflösen
                    </button>
                  )}
                </header>
                {!items.length && <small>Noch leer: Schriften über „Gruppe“ hierher verschieben.</small>}
                {items.map((f) => {
                  const hidden = prefs.hidden.includes(f.css);
                  const own = prefs.own.some((o) => o.css === f.css);
                  return (
                    <div key={f.css} className={`${st.fontRow} ${hidden ? st.fontHidden : ''}`}>
                      <div className={st.fontSample}>
                        {own ? (
                          <input defaultValue={f.label} onBlur={(e) => e.target.value.trim() && e.target.value !== f.label && rename(f.css, e.target.value.trim())} aria-label="Name der Schrift" />
                        ) : (
                          <small>{f.label}</small>
                        )}
                        <span style={{ fontFamily: fontCss(f.css) }}>{sample || f.label}</span>
                      </div>
                      <select value={g} onChange={(e) => move(f.css, e.target.value)} title="In eine andere Gruppe einsortieren" aria-label="Gruppe">
                        {groups.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                      <button type="button" onClick={() => toggleHide(f.css)} title={hidden ? 'Wieder in den Menüs zeigen' : 'In den Menüs ausblenden'}>
                        {hidden ? 'Zeigen' : 'Ausblenden'}
                      </button>
                      {own && (
                        <button type="button" onClick={() => remove(f.css)} title="Eigene Schrift entfernen (Dokumente, die sie benutzen, behalten ihre Kopie)">
                          Entfernen
                        </button>
                      )}
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
        <div className={st.fontTools}>
          <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addGroup()} placeholder="Neue Gruppe, z. B. Unser Zine" aria-label="Neue Gruppe" />
          <button type="button" className="btn" onClick={addGroup} disabled={!newGroup.trim()}>
            Gruppe anlegen
          </button>
          {hiddenN > 0 && (
            <label className={st.setupCheck}>
              <input type="checkbox" checked={showHidden} onChange={() => setShowHidden(!showHidden)} /> {hiddenN} ausgeblendete zeigen
            </label>
          )}
        </div>
        <div className={st.modalFoot} style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={reset} title="Gruppen und Ausblenden zurücksetzen; eigene Schriften bleiben">
            Zurücksetzen
          </button>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn primary" onClick={onClose}>
            Fertig
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
