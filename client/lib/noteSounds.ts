/** Tonaufnahmen aus „Notizen und Quellen“ für den Tonschnitt (Wunsch Jo, 9. Dezember 2026) */
import type { NoteSound } from '@/components/AudioEditor';
import { get } from './api';
import { noteFileUrl } from './imageDrop';

export async function noteSounds(projectId: number): Promise<NoteSound[]> {
  const r = await get<{ sounds: { id: number; title: string; scopeTitle: string; author: string; updatedAt: number }[] }>(`/api/projects/${projectId}/notizen/ton`);
  return r.sounds.map((x) => ({
    id: x.id,
    title: x.title,
    info: [x.author, x.scopeTitle, new Date(x.updatedAt).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · '),
    src: noteFileUrl(projectId, x.id, x.updatedAt),
  }));
}
