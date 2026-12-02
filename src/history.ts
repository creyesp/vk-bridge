// Historial: lo que se fue haciendo, por día. Sale de los cierres que deja cada sesión (wrap_up), de las
// sesiones marcadas «Terminada por mí» y de los borradores que se mandaron.
import { dayKey, type Summary } from "./activity.ts";

export type HistorySession = { machine: string; sessionId: string; project: string; title: string; finishedAt?: string; summary?: Pick<Summary, "recaps"> };
export type HistoryDraft = { id: string; title: string; prompt: string; project: string; machine: string; sentAt?: string; sentTo?: { machine: string; sessionId: string; via: string } };
export type HistoryItem = {
  kind: "recap" | "finished" | "sent"; at: string; project: string; machine: string; title: string; text?: string;
  session?: { machine: string; sessionId: string }; via?: string;
};

const firstLine = (d: HistoryDraft) => d.title.trim() || d.prompt.split("\n")[0].trim().slice(0, 120);

export function history(sessions: HistorySession[], drafts: HistoryDraft[], o: { days: number; tz: string; now: Date; project?: string; machine?: string }) {
  const from = o.now.getTime() - o.days * 86400e3;
  const keep = (at: string | undefined, project: string, machine: string) =>
    !!at && Date.parse(at) >= from && Date.parse(at) <= o.now.getTime() && (!o.project || project === o.project) && (!o.machine || machine === o.machine);
  const items: HistoryItem[] = [];
  for (const s of sessions) {
    const session = { machine: s.machine, sessionId: s.sessionId };
    for (const r of s.summary?.recaps ?? []) if (keep(r.at, s.project, s.machine)) items.push({ kind: "recap", at: r.at, project: s.project, machine: s.machine, title: s.title, text: r.text, session });
    if (keep(s.finishedAt, s.project, s.machine)) items.push({ kind: "finished", at: s.finishedAt!, project: s.project, machine: s.machine, title: s.title, session });
  }
  for (const d of drafts) {
    if (keep(d.sentAt, d.project, d.machine)) items.push({ kind: "sent", at: d.sentAt!, project: d.project, machine: d.machine, title: firstLine(d), session: d.sentTo && { machine: d.sentTo.machine, sessionId: d.sentTo.sessionId }, via: d.sentTo?.via });
  }
  items.sort((a, b) => b.at.localeCompare(a.at));
  const byDay = new Map<string, HistoryItem[]>();
  for (const i of items) { const k = dayKey(i.at, o.tz); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k)!.push(i); }
  return { days: [...byDay].map(([date, items]) => ({ date, items })) };
}
