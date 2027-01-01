'use client';
/**
 * Fenster „Infografik“ für alle Editoren (wie der WordArt-Editor): Reiterleiste oben, Vorschau in der Mitte
 * (Klick wählt einen Baustein), rechts der Inhalt des gewählten Bausteins. Ergebnis: Daten (InfoDoc) und SVG.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MindMap } from '@/lib/types';
import { freshIds, fromElements, registerObjectClip, type ObjEditor } from '@/lib/objectClip';
import { renderToStaticMarkup } from 'react-dom/server';
import { Drop, Group, MI, RB, Stack, Num, rk } from '@/components/RibbonKit';
import { ChartPanel } from './Chart';
import { isEcKind, parseTable } from '@/lib/infographic';
import { loadFor } from './ecRender';
import { InfoSvg, areaNames, layoutInfo, loadMaps } from './InfoSvg';
import { mindmapItems } from './mindmapImport';
import { snapshotMap } from './mapSnapshot';
import { KIND_LABEL, RATIOS, THEMES, VARIANTS, newBlock, newInfoDoc, themeOf, type InfoBlock, type InfoDoc, type InfoItem, type InfoKind } from '@/lib/infoDoc';
import st from './infoeditor.module.css';

export type InfoResult = { doc: InfoDoc; svg: string; w: number; h: number };

const KIND_ICON: Record<InfoKind, string> = {
  head: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="5" rx="1" fill="#2f7fd0"/><path d="M6 13h12M8 16h8" stroke="#888" stroke-width="1.5"/></svg>',
  steps: '<svg viewBox="0 0 24 24"><g fill="#5f9e8f"><rect x="3" y="3" width="18" height="5" rx="2.5"/><rect x="3" y="10" width="18" height="5" rx="2.5" opacity=".7"/><rect x="3" y="17" width="18" height="5" rx="2.5" opacity=".45"/></g><g fill="#fff"><circle cx="5.5" cy="5.5" r="1.6"/><circle cx="5.5" cy="12.5" r="1.6"/><circle cx="5.5" cy="19.5" r="1.6"/></g></svg>',
  facts: '<svg viewBox="0 0 24 24"><rect x="2.5" y="5" width="9" height="14" rx="2" fill="#e3f0fa"/><rect x="12.5" y="5" width="9" height="14" rx="2" fill="#fbe7da"/><text x="7" y="14" font-size="6" font-weight="800" text-anchor="middle" fill="#1e8bcd" font-family="sans-serif">8</text><text x="17" y="14" font-size="6" font-weight="800" text-anchor="middle" fill="#e07a3f" font-family="sans-serif">%</text></svg>',
  chart: '<svg viewBox="0 0 24 24"><g fill="#1e8bcd"><rect x="4" y="11" width="4" height="9" rx="1"/><rect x="10" y="5" width="4" height="15" rx="1"/><rect x="16" y="8" width="4" height="12" rx="1"/></g><path d="M3 20.5h18" stroke="#666"/></svg>',
  timeline: '<svg viewBox="0 0 24 24"><path d="M2 12h20" stroke="#555" stroke-width="1.4"/><g fill="#e0245e"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2" fill="#2f7fd0"/><circle cx="19" cy="12" r="2" fill="#18a058"/></g><path d="M5 9V5M12 15v4M19 9V5" stroke="#999"/></svg>',
  icons: '<svg viewBox="0 0 24 24"><g fill="#8a63d2"><circle cx="5" cy="7" r="2"/><path d="M2.5 10h5v6h-5z"/><circle cx="12" cy="7" r="2"/><path d="M9.5 10h5v6h-5z"/></g><g fill="#d9d2e9"><circle cx="19" cy="7" r="2"/><path d="M16.5 10h5v6h-5z"/></g></svg>',
  compare: '<svg viewBox="0 0 24 24"><circle cx="9" cy="12" r="6.5" fill="#ea9a82" opacity=".7"/><circle cx="15" cy="12" r="6.5" fill="#8fb3a9" opacity=".7"/></svg>',
  map: '<svg viewBox="0 0 24 24"><path d="M8 2.5l4 1.5 3-1 2 3-1 3 2 3-2 3 1 4-4 2-3-1-3 1-1-4-2-2 1-3-1-3 2-2z" fill="#a8c3bb" stroke="#5a7d76" stroke-width=".8"/><path d="M10 9l3 1-1 3-3-1z" fill="#ea9a82"/></svg>',
  mindmap: '<svg viewBox="0 0 24 24"><g fill="none" stroke-width="1.8" stroke-linecap="round"><path d="M12 12C8 12 8 6 4 6" stroke="#e07a3f"/><path d="M12 12C8 12 8 18 4 18" stroke="#2f7fd0"/><path d="M12 12C16 12 16 6 20 6" stroke="#18a058"/><path d="M12 12C16 12 16 18 20 18" stroke="#8a63d2"/></g><rect x="8.5" y="9.5" width="7" height="5" rx="2.5" fill="#fff" stroke="#333"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 10h16M4 14h16M4 18h10" stroke="#666" stroke-width="1.6"/></svg>',
};
const KINDS = Object.keys(KIND_LABEL) as InfoKind[];

/** welche Felder ein Eintrag hat */
const FIELDS: Partial<Record<InfoKind, { v?: string; t: string; d?: string }>> = {
  steps: { t: 'Schritt', d: 'Erläuterung' },
  facts: { v: 'Zahl', t: 'Bedeutung', d: 'Zusatz' },
  timeline: { v: 'Wann', t: 'Was', d: 'Erläuterung' },
  icons: { v: 'Prozent', t: 'Bedeutung' },
  compare: { t: 'Seite', d: 'Punkte (je Zeile einer)' },
  map: { v: 'Wert', t: 'Gebiet', d: 'Beschriftung' },
  mindmap: { t: 'Ast oder Zweig' },
};

/** Schriften als @font-face ins SVG legen: als Bild (img, Folien) lädt ein SVG keine Schriften der Seite */
async function fontCss(families: string[]): Promise<string> {
  const want = new Set(families.map((f) => f.toLowerCase()));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const sh of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sh.cssRules;
    } catch {
      continue;
    }
    for (const r of Array.from(rules)) {
      if (!(r instanceof CSSFontFaceRule)) continue;
      const fam = r.style.getPropertyValue('font-family').replace(/["']/g, '').trim();
      if (!want.has(fam.toLowerCase()) || r.style.getPropertyValue('font-style') === 'italic') continue;
      const m = /url\(["']?([^"')]+\.woff2)["']?\)/.exec(r.style.getPropertyValue('src'));
      if (!m) continue;
      const url = new URL(m[1], sh.href ?? location.href).href;
      const wt = r.style.getPropertyValue('font-weight') || '400';
      if (seen.has(fam + wt)) continue;
      seen.add(fam + wt);
      try {
        const buf = await (await fetch(url)).arrayBuffer();
        let bin = '';
        const u = new Uint8Array(buf);
        for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
        out.push(`@font-face{font-family:"${fam}";font-weight:${wt};src:url(data:font/woff2;base64,${btoa(bin)}) format("woff2")}`);
      } catch {
        /* ohne diese Schrift */
      }
    }
  }
  return out.join('');
}

export async function infoSvgString(doc: InfoDoc, embed = true): Promise<InfoResult> {
  await loadMaps(doc);
  for (const b of doc.blocks) if (b.chart && isEcKind(b.chart.kind)) await loadFor(b.chart);
  const L = layoutInfo(doc, 'x');
  let svg = renderToStaticMarkup(<InfoSvg d={doc} uid={'i' + Math.random().toString(36).slice(2, 7)} />);
  if (embed) {
    const th = themeOf(doc);
    const css = await fontCss([th.head, th.body]);
    if (css) svg = svg.replace(/^<svg([^>]*)>/, `<svg$1><style>${css}</style>`);
  }
  return { doc, svg, w: L.w, h: L.h };
}

export function InfoEditor({ init, kind, width, embed = true, projectId, onDone, onCancel }: { init?: InfoDoc | null; kind?: InfoKind; width?: number; /** Projekt, aus dessen Mindmap ein Baustein „Mindmap“ übernehmen kann */ projectId?: number; /** Schriften ins SVG legen (für Bilder; der Layout-Editor zeichnet selbst) */ embed?: boolean; onDone: (r: InfoResult) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [mm, setMm] = useState<{ busy?: boolean; error?: string; scopes?: { scope: string; title: string }[] } | null>(null);
  const [doc, setDoc] = useState<InfoDoc>(() => init ?? newInfoDoc(kind, width ? Math.round(width) : kind ? 160 : 180));
  const [sel, setSel] = useState<string | null>(() => doc.blocks[0]?.id ?? null);
  const [tab, setTab] = useState<'start' | 'insert' | 'block'>('block');
  const [past, setPast] = useState<InfoDoc[]>([]);
  const b = doc.blocks.find((x) => x.id === sel) ?? null;
  const th = themeOf(doc);
  const set = (fn: (d: InfoDoc) => InfoDoc) => {
    setPast((p) => [...p.slice(-40), doc]);
    setDoc(fn);
  };
  const setB = (p: Partial<InfoBlock>) => b && set((d) => ({ ...d, blocks: d.blocks.map((x) => (x.id === b.id ? { ...x, ...p } : x)) }));
  const move = (dir: -1 | 1) =>
    b &&
    set((d) => {
      const i = d.blocks.findIndex((x) => x.id === b.id), j = i + dir;
      if (j < 0 || j >= d.blocks.length) return d;
      const l = [...d.blocks];
      [l[i], l[j]] = [l[j], l[i]];
      return { ...d, blocks: l };
    });
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !(e.target as HTMLElement).closest('input,textarea')) {
        e.preventDefault();
        setPast((p) => {
          if (!p.length) return p;
          setDoc(p[p.length - 1]);
          return p.slice(0, -1);
        });
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onCancel]);
  // gewählten Baustein in der Vorschau zeigen
  useEffect(() => {
    if (!sel) return;
    const t = setTimeout(() => document.querySelector(`[data-block="${sel}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
    return () => clearTimeout(t);
  }, [sel]);
  // Strg+C/X/V für den gewählten Baustein (Wunsch Jo, 1. Januar 2027; lib/objectClip.ts); solange die Infografik offen
  // ist, gilt sie statt des Editors darunter
  const clipEd = useRef<ObjEditor | null>(null);
  clipEd.current = {
    kind: 'infografik',
    copy: () => {
      if (!b) return null;
      const r = fromElements([...document.querySelectorAll(`[data-block="${CSS.escape(b.id)}"]`)].slice(0, 1));
      return { kind: 'infografik', items: [b], text: r.text || b.kind, html: r.html, images: r.images, from: 'Infografik' };
    },
    cut: () => b && (set((d) => ({ ...d, blocks: d.blocks.filter((x) => x.id !== b.id) })), setSel(null)),
    paste: (c) => {
      if (c.kind !== 'infografik') return false;
      const list = (c.items as InfoBlock[]).filter((x) => x && typeof x === 'object' && 'kind' in x).map((x) => freshIds(x, () => newBlock(x.kind).id));
      if (!list.length) return false;
      set((d) => {
        const i = d.blocks.findIndex((x) => x.id === sel);
        const l = [...d.blocks];
        l.splice(i < 0 ? l.length : i + 1, 0, ...list);
        return { ...d, blocks: l };
      });
      setSel(list[0].id);
      return true;
    },
  };
  useEffect(() => registerObjectClip(() => clipEd.current!), []);
  const add = (k: InfoKind) => {
    const nb = newBlock(k);
    set((d) => {
      const i = d.blocks.findIndex((x) => x.id === sel);
      const l = [...d.blocks];
      l.splice(i < 0 ? l.length : i + 1, 0, nb);
      return { ...d, blocks: l };
    });
    setSel(nb.id);
    setTab('block');
    if (k === 'mindmap' && projectId !== undefined && Number.isFinite(projectId)) {
      setMm({ busy: true });
      void takeMap(undefined, nb.id, nb.variant).then(
        (r) => setMm(r.scopes.length > 1 ? { scopes: r.scopes } : null),
        (e: Error & { scopes?: { scope: string; title: string }[] }) => setMm({ error: e.message, scopes: e.scopes && e.scopes.length > 1 ? e.scopes : undefined }),
      );
    }
  };
  // Mindmap des Projekts übernehmen: als Äste/Zweige und, für „Wie in Collegare“, als Bild der echten Ansicht
  const lastMap = useRef<{ map: MindMap; title: string } | null>(null);
  const patchBlock = (id: string, p: Partial<InfoBlock>) => set((d) => ({ ...d, blocks: d.blocks.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  const takeMap = async (scope?: string, id = b?.id, variant = b?.variant) => {
    if (!id || projectId === undefined) throw new Error('Kein Projekt');
    const r = await mindmapItems(projectId, scope);
    lastMap.current = { map: r.map, title: r.title || r.topic };
    const snap = variant === 'real' || variant === 'realcards' ? await snapshotMap(r.map, r.title || r.topic, variant === 'realcards' ? 'karten' : 'aeste') : undefined;
    patchBlock(id, { sub: r.topic || r.title || undefined, items: r.items, ...(snap ? { snap } : {}) });
    return r;
  };
  // Einfügen → Import → Mindmap: gleich die Mindmap des Projekts holen (Wunsch Jo, 23. Dezember 2026)
  const autoMap = useRef(!init && kind === 'mindmap');
  useEffect(() => {
    if (!autoMap.current || projectId === undefined || !Number.isFinite(projectId)) return;
    autoMap.current = false;
    const b0 = doc.blocks[0];
    if (!b0) return;
    setMm({ busy: true });
    void takeMap(undefined, b0.id, b0.variant).then(
      (r) => setMm(r.scopes.length > 1 ? { scopes: r.scopes } : null),
      (e: Error & { scopes?: { scope: string; title: string }[] }) => setMm({ error: e.message, scopes: e.scopes && e.scopes.length > 1 ? e.scopes : undefined }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setVariant = (v: string) => {
    if (!b) return;
    setB({ variant: v });
    const lm = lastMap.current;
    if (b.kind === 'mindmap' && (v === 'real' || v === 'realcards') && lm) {
      const id = b.id;
      void snapshotMap(lm.map, lm.title, v === 'realcards' ? 'karten' : 'aeste').then((snap) => patchBlock(id, { snap }), () => {});
    }
  };
  const items = b?.items ?? [];
  const setItem = (i: number, p: Partial<InfoItem>) => setB({ items: items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const fields = b ? FIELDS[b.kind] : undefined;
  const preview = useMemo(() => <InfoSvg d={doc} uid="pv" sel={sel} onPick={(id) => (setSel(id), setTab('block'))} className={st.svg} fit />, [doc, sel]);

  const img = (cb: (url: string) => void) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/*';
    i.onchange = () => {
      const f = i.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => typeof r.result === 'string' && cb(r.result);
      r.readAsDataURL(f);
    };
    i.click();
  };

  return (
    <div className={st.back} onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className={`panel ${st.box}`} role="dialog" aria-label="Infografik" style={{ ['--rk' as string]: '#5f9e8f' }}>
        <div className={rk.ribbon}>
          <div className={rk.tabs} role="tablist">
            {(
              [
                ['start', 'Start'],
                ['insert', 'Einfügen'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={`${rk.tab} ${tab === k ? rk.tabOn : ''}`} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
            {b && (
              <span className={rk.ctxWrap}>
                <button className={`${rk.tab} ${rk.tabCtx} ${tab === 'block' ? rk.tabOn : ''}`} onClick={() => setTab('block')}>
                  {KIND_LABEL[b.kind]}
                </button>
              </span>
            )}
            <span style={{ flex: 1 }} />
            <button className={st.cancel} onClick={onCancel}>
              Abbrechen
            </button>
            <button className={st.ok} disabled={busy} onClick={() => (setBusy(true), void infoSvgString(doc, embed).then(onDone, () => setBusy(false)))}>
              {busy ? 'Einen Moment …' : 'Übernehmen'}
            </button>
          </div>
          <div className={rk.groups}>
            {tab === 'start' && (
              <>
                <Group label="Stilvorlage">
                  <div className={st.themes}>
                    {THEMES.map((t) => (
                      <button key={t.id} type="button" className={`${st.theme} ${doc.theme === t.id ? st.themeOn : ''}`} title={t.label} onClick={() => set((d) => ({ ...d, theme: t.id }))} style={{ background: t.bg, fontFamily: `"${t.head}"`, color: t.ink }}>
                        <i style={{ background: t.accent }} />
                        <i style={{ background: t.accent2 }} />
                        <i style={{ background: t.accent3 }} />
                        <span>{t.label}</span>
                      </button>
                    ))}
                  </div>
                </Group>
                <Group label="Seite">
                  <RB big icon="pagecolor" label="Hintergrund" on={!!doc.bg} onClick={() => set((d) => ({ ...d, bg: !d.bg || undefined }))} title="Mit Hintergrund als ganze Infografik, ohne als freies Element" />
                  <Drop big icon="pagesetup" label="Format" value={RATIOS.find((r) => r[1] !== undefined && doc.ratio !== undefined && Math.abs(r[1] - doc.ratio) < 1e-3)?.[0] ?? 'frei'}>
                    {RATIOS.map(([l, r]) => (
                      <MI key={l} label={l} on={r === undefined ? !doc.ratio : !!doc.ratio && Math.abs(r - doc.ratio) < 1e-3} onClick={() => set((d) => ({ ...d, ratio: r }))} />
                    ))}
                  </Drop>
                  <Stack>
                    <Num label="Breite" unit="mm" value={doc.w} min={40} max={600} step={5} onChange={(v) => set((d) => ({ ...d, w: v }))} />
                  </Stack>
                </Group>
              </>
            )}
            {tab === 'insert' && (
              <Group label="Bausteine">
                {KINDS.map((k) => (
                  <RB key={k} big icon={KIND_ICON[k]} label={KIND_LABEL[k]} onClick={() => add(k)} title={`${KIND_LABEL[k]} unter dem gewählten Baustein einfügen`} />
                ))}
              </Group>
            )}
            {tab === 'block' && b && (
              <>
                <Group label="Form">
                  <div className={st.variants}>
                    {VARIANTS[b.kind].map(([v, l]) => (
                      <button key={v} type="button" className={`${st.variant} ${(b.variant ?? VARIANTS[b.kind][0][0]) === v ? st.variantOn : ''}`} onClick={() => setVariant(v)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </Group>
                <Group label="Anordnen">
                  <Stack>
                    <RB icon="moveup" label="Nach oben" disabled={doc.blocks[0]?.id === b.id} onClick={() => move(-1)} />
                    <RB icon="movedown" label="Nach unten" disabled={doc.blocks[doc.blocks.length - 1]?.id === b.id} onClick={() => move(1)} />
                  </Stack>
                  <Stack>
                    <RB
                      icon="copy"
                      label="Doppeln"
                      onClick={() => {
                        const nb = { ...structuredClone(b), id: newBlock(b.kind).id };
                        set((d) => {
                          const i = d.blocks.findIndex((x) => x.id === b.id);
                          const l = [...d.blocks];
                          l.splice(i + 1, 0, nb);
                          return { ...d, blocks: l };
                        });
                        setSel(nb.id);
                      }}
                    />
                    <RB
                      icon="delete"
                      label="Löschen"
                      disabled={doc.blocks.length < 2}
                      onClick={() => {
                        set((d) => ({ ...d, blocks: d.blocks.filter((x) => x.id !== b.id) }));
                        setSel(doc.blocks.find((x) => x.id !== b.id)?.id ?? null);
                      }}
                    />
                  </Stack>
                </Group>
              </>
            )}
          </div>
        </div>
        <div className={st.body}>
          <div className={st.stage} style={{ background: doc.bg ? '#d9d9d9' : `repeating-conic-gradient(#eee 0 25%, #fff 0 50%) 0 0 / 16px 16px` }}>
            <div className={st.paper} style={{ width: `min(100%, ${Math.max(320, doc.w * 3.4)}px)`, fontFamily: `"${th.body}"` }}>
              {preview}
            </div>
          </div>
          <aside className={st.side}>
            {!b && <p className={st.hint}>Einen Baustein in der Vorschau anklicken.</p>}
            {b && (
              <>
                <b className={st.sideHead}>{KIND_LABEL[b.kind]}</b>
                <label className={st.field}>
                  <span>Überschrift</span>
                  <input value={b.title ?? ''} onChange={(e) => setB({ title: e.target.value || undefined })} placeholder="ohne" />
                </label>
                {b.kind === 'mindmap' && (
                  <>
                    <label className={st.field}>
                      <span>Thema in der Mitte</span>
                      <input value={b.sub ?? ''} onChange={(e) => setB({ sub: e.target.value || undefined })} />
                    </label>
                    {projectId !== undefined && Number.isFinite(projectId) && (
                      <div className={st.row}>
                        <button
                          type="button"
                          disabled={mm?.busy}
                          onClick={() => {
                            setMm({ busy: true });
                            void takeMap().then(
                              (r) => setMm(r.scopes.length > 1 ? { scopes: r.scopes } : null),
                              (e: Error & { scopes?: { scope: string; title: string }[] }) => setMm({ error: e.message, scopes: e.scopes && e.scopes.length > 1 ? e.scopes : undefined }),
                            );
                          }}
                        >
                          {mm?.busy ? 'Einen Moment …' : 'Aus der Mindmap übernehmen'}
                        </button>
                      </div>
                    )}
                    {mm?.scopes && (
                      <div className={st.variants}>
                        {mm.scopes.map((x) => (
                          <button key={x.scope} type="button" className={st.variant} onClick={() => void takeMap(x.scope).then(() => setMm((m) => (m ? { ...m, error: undefined } : m)), (e: Error) => setMm((m) => ({ ...m, error: e.message })))}>
                            {x.title}
                          </button>
                        ))}
                      </div>
                    )}
                    {mm?.error && <p className={st.hint}>{mm.error}</p>}
                  </>
                )}
                {(b.kind === 'head' || b.kind === 'text') && (
                  <label className={st.field}>
                    <span>{b.kind === 'head' ? 'Untertitel' : b.variant === 'list' ? 'Punkte (je Zeile einer)' : 'Text'}</span>
                    <textarea rows={b.kind === 'head' ? 2 : 5} value={b.sub ?? ''} onChange={(e) => setB({ sub: e.target.value || undefined })} />
                  </label>
                )}
                {b.kind === 'head' && (
                  <div className={st.row}>
                    <button type="button" onClick={() => img((u) => setB({ img: u, variant: b.variant === 'band' ? 'left' : b.variant }))}>
                      {b.img ? 'Bild ersetzen' : 'Bild einsetzen'}
                    </button>
                    {b.img && (
                      <button type="button" onClick={() => setB({ img: undefined })}>
                        Bild weg
                      </button>
                    )}
                  </div>
                )}
                {b.kind === 'chart' && b.chart && <ChartPanel c={b.chart} set={(q) => setB({ chart: { ...b.chart!, ...q } })} />}
                {b.kind === 'steps' && ['pills', 'bands', 'arrows'].includes(b.variant ?? 'pills') && (
                  <>
                    {(b.variant ?? 'pills') !== 'arrows' && (
                      <label className={st.check}>
                        <input type="checkbox" checked={b.variant === 'bands' ? b.alt !== false : !!b.alt} onChange={(e) => setB({ alt: e.target.checked })} /> Abwechselnd links und rechts
                      </label>
                    )}
                    <label className={st.check}>
                      <input type="checkbox" checked={!!b.plain} onChange={(e) => setB({ plain: e.target.checked || undefined })} /> Ohne Rahmen
                    </label>
                  </>
                )}
                {b.kind === 'steps' && b.variant === 'snake' && (
                  <div className={st.row}>
                    {[0, 1, 2, 3].map((t) => (
                      <button key={t} type="button" className={(b.tone ?? 0) === t ? st.variantOn : ''} onClick={() => setB({ tone: t || undefined })} style={{ background: t ? [th.accent, th.accent2, th.accent3][t - 1] : th.accent, color: '#fff' }} title={t ? `Farbe ${t}` : 'Stilfarbe'}>
                        {t ? t : 'Stil'}
                      </button>
                    ))}
                  </div>
                )}
                {b.kind === 'map' && (
                  <>
                    <label className={st.check}>
                      <input type="checkbox" checked={!!b.zoom} onChange={(e) => setB({ zoom: e.target.checked || undefined })} /> Ausschnitt: nur die genannten Gebiete
                    </label>
                    <label className={st.check}>
                      <input type="checkbox" checked={b.labels !== false} onChange={(e) => setB({ labels: e.target.checked ? undefined : false })} /> Namen und Werte auf der Karte
                    </label>
                    <p className={st.hint}>Gebiete mit Zahlen werden nach Wert abgestuft, Gebiete ohne Zahl in den Stilfarben markiert. Eine Tabelle (Gebiet, Wert) lässt sich in ein Feld einfügen.</p>
                    <datalist id="ig-areas">
                      {areaNames(b.variant ?? 'deutschland').map((n) => (
                        <option key={n} value={n} />
                      ))}
                    </datalist>
                  </>
                )}
                {fields && (
                  <div
                    className={st.items}
                    onPaste={(e) => {
                      const t = e.clipboardData.getData('text/plain');
                      if (!/[\t\n]/.test(t.trim())) return;
                      e.preventDefault();
                      const rows = parseTable(t);
                      setB({ items: rows.map((r) => (b.kind === 'map' ? { t: r[0] ?? '', v: r[1], d: r[2] } : fields.v ? { v: r[0], t: r[1] ?? '', d: r[2] } : { t: r[0] ?? '', d: r[1] })) });
                    }}
                  >
                    {items.map((it, i) => (
                      <div key={i} className={st.item}>
                        <div className={st.itemHead}>
                          <em>{i + 1}</em>
                          {fields.v && <input className={st.v} value={it.v ?? ''} onChange={(e) => setItem(i, { v: e.target.value })} placeholder={fields.v} />}
                          {b.kind === 'mindmap' && (it.lv ?? 1) >= 2 && <span className={st.indent} aria-hidden />}
                          <input value={it.t} onChange={(e) => setItem(i, { t: e.target.value })} placeholder={b.kind === 'mindmap' ? ((it.lv ?? 1) >= 2 ? 'Zweig' : 'Ast') : fields.t} list={b.kind === 'map' ? 'ig-areas' : undefined} />
                          {b.kind === 'mindmap' && (
                            <button type="button" title={(it.lv ?? 1) >= 2 ? 'Zum Ast machen' : 'Als Zweig an den Ast darüber'} disabled={!i && (it.lv ?? 1) < 2} onClick={() => setItem(i, { lv: (it.lv ?? 1) >= 2 ? 1 : 2 })}>
                              {(it.lv ?? 1) >= 2 ? '←' : '→'}
                            </button>
                          )}
                          <button type="button" title="Nach oben" disabled={!i} onClick={() => setB({ items: items.map((x, j) => (j === i - 1 ? items[i] : j === i ? items[i - 1] : x)) })}>
                            ↑
                          </button>
                          <button type="button" title="Löschen" onClick={() => setB({ items: items.filter((_, j) => j !== i) })}>
                            ×
                          </button>
                        </div>
                        {b.kind === 'steps' && ['snake', 'pills'].includes(b.variant ?? 'pills') && (
                          <div className={st.row}>
                            <button type="button" onClick={() => img((u) => setItem(i, { img: u }))}>
                              {it.img ? 'Bild ersetzen' : 'Bild dazu'}
                            </button>
                            {it.img && (
                              <button type="button" onClick={() => setItem(i, { img: undefined })}>
                                Bild weg
                              </button>
                            )}
                          </div>
                        )}
                        {b.kind === 'mindmap' && b.variant === 'cards' && (it.lv ?? 1) < 2 && <textarea rows={2} value={it.d ?? ''} onChange={(e) => setItem(i, { d: e.target.value || undefined })} placeholder="Kurzer Text auf der Karte" />}
                        {fields.d && <textarea rows={b.kind === 'compare' ? 3 : 2} value={it.d ?? ''} onChange={(e) => setItem(i, { d: e.target.value || undefined })} placeholder={fields.d} />}
                      </div>
                    ))}
                    <div className={st.row}>
                      <button type="button" onClick={() => setB({ items: [...items, { t: '', v: fields.v ? '' : undefined, lv: b.kind === 'mindmap' ? 2 : undefined }] })}>
                        + Eintrag
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
