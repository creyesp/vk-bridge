// Actividad en el tiempo: qué se trabajó cada día, a partir de las sesiones y de sus conversaciones.
import { costOf, uncachedCostOf, type UsageRow } from "./usage.ts";

/** Un hueco mayor que esto entre dos pasos del turno es espera (un permiso, una pregunta), no trabajo. */
const IDLE_MS = 10 * 60e3;

export type Summary = { first?: string; last?: string; userCount: number; turns: { start: string; activeMs: number }[]; hours: string[]; recaps: { at: string; text: string }[]; asks: boolean };
const RECAPS_MAX = 200;
export type ActivitySession = { project: string; machine: string; createdAt: string; finishedAt?: string; summary?: Summary; usage?: UsageRow[] };
export type Day = { date: string; started: number; worked: number; finished: number; activeMs: number; byProject: Record<string, number>; tokens: number; cost: number; costByProject: Record<string, number> };
type ModelTotal = { model: string; input: number; output: number; write5m: number; write1h: number; read: number; tokens: number; cost: number | null; uncachedCost: number | null };

/** Resume una conversación: turnos (desde cada mensaje tuyo) con su tiempo activo, y una marca por hora con actividad. */
export function summarize(entries: { kind?: string; at?: string; name?: string; input?: string }[]): Summary {
  const xs = entries.filter((x) => typeof x.at === "string" && !Number.isNaN(Date.parse(x.at))).sort((a, b) => a.at!.localeCompare(b.at!));
  const turns: Summary["turns"] = [];
  const hours = new Set<string>();
  let userCount = 0, prev = 0;
  const recaps: Summary["recaps"] = [];
  let asks = false; // el último cierre dejó una pregunta y todavía no le contestaste
  for (const x of xs) {
    // Lo que la sesión dejó dicho al cerrar cada tarea (wrap_up de la app): es lo que cuenta el historial.
    if (x.kind === "tool" && /(^|__)wrap_up$/.test(String(x.name ?? ""))) {
      try {
        const o = JSON.parse(String(x.input ?? ""));
        if (typeof o?.recap === "string" && o.recap.trim()) recaps.push({ at: x.at!, text: o.recap.trim().slice(0, 1000) });
        asks = typeof o?.ask === "string" && !!o.ask.trim();
      } catch { /* recortado o roto */ }
    }
    const t = Date.parse(x.at!);
    hours.add(`${new Date(t).toISOString().slice(0, 13)}:00:00Z`);
    if (x.kind === "user") { userCount++; asks = false; turns.push({ start: x.at!, activeMs: 0 }); }
    else if (turns.length && t - prev <= IDLE_MS) turns[turns.length - 1].activeMs += t - prev;
    prev = t;
  }
  return { first: xs[0]?.at, last: xs.at(-1)?.at, userCount, turns, hours: [...hours], recaps: recaps.slice(-RECAPS_MAX), asks };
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
/** Un filtro de proyecto o máquina: un valor, varios, o ninguno (todos). */
export type Pick1 = string | string[] | undefined;
export const passes = (f: Pick1, v: string) => { const xs = Array.isArray(f) ? f : f ? [f] : []; return !xs.length || xs.includes(v); };

export function activity(sessions: ActivitySession[], o: { days: number; tz: string; now: Date; project?: Pick1; machine?: Pick1 }) {
  const dates: string[] = [];
  for (let i = o.days - 1; i >= 0; i--) {
    const d = dayKey(new Date(o.now.getTime() - i * 86400e3).toISOString(), o.tz);
    if (!dates.includes(d)) dates.push(d);
  }
  const byDate = new Map(dates.map((date) => [date, { date, started: 0, worked: 0, finished: 0, activeMs: 0, byProject: {} as Record<string, number>, tokens: 0, cost: 0, costByProject: {} as Record<string, number> }]));
  const active: { activeMs: number; userMessages: number; spanMs: number; cost: number }[] = [];
  const models = new Map<string, ModelTotal>();
  let unpricedTokens = 0, uncachedCost = 0;
  for (const s of sessions) {
    if (!passes(o.project, s.project) || !passes(o.machine, s.machine)) continue;
    let touched = false;
    const at = (iso: string | undefined) => (iso ? byDate.get(dayKey(iso, o.tz)) : undefined);
    const st = at(s.createdAt); if (st) { st.started++; touched = true; }
    const fi = at(s.finishedAt); if (fi) { fi.finished++; touched = true; }
    // Tokens: cada fila cuenta en el día de su hora, con el costo a precio de la API si se conoce el modelo.
    let spent = 0;
    for (const u of s.usage ?? []) {
      const d = at(u.hour);
      if (!d) continue;
      touched = true;
      const tokens = u.input + u.output + u.write5m + u.write1h + u.read, c = costOf(u);
      d.tokens += tokens;
      const mt = models.get(u.model) ?? { model: u.model, input: 0, output: 0, write5m: 0, write1h: 0, read: 0, tokens: 0, cost: c === undefined ? null : 0, uncachedCost: c === undefined ? null : 0 };
      mt.input += u.input; mt.output += u.output; mt.write5m += u.write5m; mt.write1h += u.write1h; mt.read += u.read; mt.tokens += tokens;
      models.set(u.model, mt);
      if (c === undefined) { unpricedTokens += tokens; continue; }
      d.cost += c; d.costByProject[s.project] = (d.costByProject[s.project] ?? 0) + c; spent += c;
      const uc = uncachedCostOf(u)!; uncachedCost += uc;
      if (mt.cost !== null) { mt.cost += c; mt.uncachedCost! += uc; }
    }
    const sm = s.summary;
    if (!sm) { if (touched) active.push({ activeMs: 0, userMessages: 0, spanMs: 0, cost: spent }); continue; }
    const worked = new Set<string>();
    for (const h of sm.hours) { const d = at(h); if (d) worked.add(d.date); }
    for (const date of worked) byDate.get(date)!.worked++;
    let ms = 0;
    for (const t of sm.turns) {
      const d = at(t.start);
      if (!d || !t.activeMs) continue;
      d.activeMs += t.activeMs; d.byProject[s.project] = (d.byProject[s.project] ?? 0) + t.activeMs; ms += t.activeMs;
    }
    if (touched || worked.size) active.push({ activeMs: ms, userMessages: sm.userCount, spanMs: sm.first && sm.last ? Date.parse(sm.last) - Date.parse(sm.first) : 0, cost: spent });
  }
  const days = [...byDate.values()];
  return {
    days,
    totals: { sessions: active.length, started: days.reduce((n, d) => n + d.started, 0), finished: days.reduce((n, d) => n + d.finished, 0), activeMs: days.reduce((n, d) => n + d.activeMs, 0),
      tokens: days.reduce((n, d) => n + d.tokens, 0), cost: days.reduce((n, d) => n + d.cost, 0), uncachedCost, unpricedTokens },
    median: { activeMs: median(active.map((a) => a.activeMs)), userMessages: median(active.map((a) => a.userMessages)), spanMs: median(active.map((a) => a.spanMs)), cost: median(active.map((a) => a.cost)) },
    byModel: [...models.values()].sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || b.tokens - a.tokens),
  };
}
