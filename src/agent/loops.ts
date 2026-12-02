import { statSync } from "node:fs";
import { readNew } from "./transcript-feed.ts";

/** Si una sesión tiene un loop o un cron prendido: crons creados menos borrados, y si el /loop dinámico sigue pidiendo despertarse. */
export type LoopState = { crons: number; wake: boolean };

const NAMES = /"name":"(ScheduleWakeup|CronCreate|CronDelete)"/;

/** Suma una línea del JSONL: solo cuentan las herramientas que usó el modelo, no el texto que las nombra. */
export function foldLoop(s: LoopState, line: string): LoopState {
  if (!NAMES.test(line)) return s;
  let o: any;
  try { o = JSON.parse(line); } catch { return s; }
  if (o?.type !== "assistant" || !Array.isArray(o.message?.content)) return s;
  let { crons, wake } = s;
  for (const b of o.message.content) {
    if (b?.type !== "tool_use") continue;
    if (b.name === "ScheduleWakeup") wake = b.input?.stop !== true;
    else if (b.name === "CronCreate") crons++;
    else if (b.name === "CronDelete") crons = Math.max(0, crons - 1);
  }
  return { crons, wake };
}

/** Lleva el estado de loop de cada sesión leyendo su JSONL una vez y después solo lo que se agrega. */
export class LoopTracker {
  private t = new Map<string, { path: string; offset: number; s: LoopState }>();

  /** true si la sesión tiene un loop o un cron prendido. */
  update(sessionId: string, path: string): boolean {
    let e = this.t.get(sessionId);
    if (!e || e.path !== path) { e = { path, offset: 0, s: { crons: 0, wake: false } }; this.t.set(sessionId, e); }
    try { if (statSync(path).size < e.offset) { e.offset = 0; e.s = { crons: 0, wake: false }; } } catch { return false; }
    for (let i = 0; i < 1000; i++) {
      const { lines, to } = readNew(path, e.offset, 4 * 1024 * 1024);
      if (to === e.offset) break;
      for (const l of lines) e.s = foldLoop(e.s, l);
      e.offset = to;
    }
    return e.s.crons > 0 || e.s.wake;
  }
}
