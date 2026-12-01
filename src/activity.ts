// Actividad en el tiempo: qué se trabajó cada día, a partir de las sesiones y de sus conversaciones.

/** Un hueco mayor que esto entre dos pasos del turno es espera (un permiso, una pregunta), no trabajo. */
const IDLE_MS = 10 * 60e3;

export type Summary = { first?: string; last?: string; userCount: number; turns: { start: string; activeMs: number }[]; hours: string[] };
export type ActivitySession = { project: string; machine: string; createdAt: string; finishedAt?: string; summary?: Summary };
export type Day = { date: string; started: number; worked: number; finished: number; activeMs: number; byProject: Record<string, number> };

/** Resume una conversación: turnos (desde cada mensaje tuyo) con su tiempo activo, y una marca por hora con actividad. */
export function summarize(entries: { kind?: string; at?: string }[]): Summary {
  const xs = entries.filter((x) => typeof x.at === "string" && !Number.isNaN(Date.parse(x.at))).sort((a, b) => a.at!.localeCompare(b.at!));
  const turns: Summary["turns"] = [];
  const hours = new Set<string>();
  let userCount = 0, prev = 0;
  for (const x of xs) {
    const t = Date.parse(x.at!);
    hours.add(`${new Date(t).toISOString().slice(0, 13)}:00:00Z`);
    if (x.kind === "user") { userCount++; turns.push({ start: x.at!, activeMs: 0 }); }
    else if (turns.length && t - prev <= IDLE_MS) turns[turns.length - 1].activeMs += t - prev;
    prev = t;
  }
  return { first: xs[0]?.at, last: xs.at(-1)?.at, userCount, turns, hours: [...hours] };
}

/** La fecha local (AAAA-MM-DD) de un instante en una zona horaria IANA. */
export function dayKey(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

const median = (v: number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Los últimos `days` días (hoy incluido) en la zona `tz`, con totales y medianas de las sesiones que tuvieron actividad. */
export function activity(sessions: ActivitySession[], o: { days: number; tz: string; now: Date; project?: string; machine?: string }) {
  const dates: string[] = [];
  for (let i = o.days - 1; i >= 0; i--) {
    const d = dayKey(new Date(o.now.getTime() - i * 86400e3).toISOString(), o.tz);
    if (!dates.includes(d)) dates.push(d);
  }
  const byDate = new Map(dates.map((date) => [date, { date, started: 0, worked: 0, finished: 0, activeMs: 0, byProject: {} as Record<string, number> }]));
  const active: { activeMs: number; userMessages: number; spanMs: number }[] = [];
  for (const s of sessions) {
    if ((o.project && s.project !== o.project) || (o.machine && s.machine !== o.machine)) continue;
    let touched = false;
    const at = (iso: string | undefined) => (iso ? byDate.get(dayKey(iso, o.tz)) : undefined);
    const st = at(s.createdAt); if (st) { st.started++; touched = true; }
    const fi = at(s.finishedAt); if (fi) { fi.finished++; touched = true; }
    const sm = s.summary;
    if (!sm) { if (touched) active.push({ activeMs: 0, userMessages: 0, spanMs: 0 }); continue; }
    const worked = new Set<string>();
    for (const h of sm.hours) { const d = at(h); if (d) worked.add(d.date); }
    for (const date of worked) byDate.get(date)!.worked++;
    let ms = 0;
    for (const t of sm.turns) {
      const d = at(t.start);
      if (!d || !t.activeMs) continue;
      d.activeMs += t.activeMs; d.byProject[s.project] = (d.byProject[s.project] ?? 0) + t.activeMs; ms += t.activeMs;
    }
    if (touched || worked.size) active.push({ activeMs: ms, userMessages: sm.userCount, spanMs: sm.first && sm.last ? Date.parse(sm.last) - Date.parse(sm.first) : 0 });
  }
  const days = [...byDate.values()];
  return {
    days,
    totals: { sessions: active.length, started: days.reduce((n, d) => n + d.started, 0), finished: days.reduce((n, d) => n + d.finished, 0), activeMs: days.reduce((n, d) => n + d.activeMs, 0) },
    median: { activeMs: median(active.map((a) => a.activeMs)), userMessages: median(active.map((a) => a.userMessages)), spanMs: median(active.map((a) => a.spanMs)) },
  };
}
