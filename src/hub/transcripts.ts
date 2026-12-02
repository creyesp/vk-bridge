import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, readdirSync, renameSync, chmodSync, statSync, truncateSync, rmSync } from "node:fs";
import { join } from "node:path";
import { IMAGE_TYPES } from "../transcript.ts";
import { summarize, type Summary } from "../activity.ts";
import type { UsageRow } from "../usage.ts";

const HOUR = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/;
const MODEL = /^[A-Za-z0-9._:<>\[\]-]{1,80}$/;
export const USAGE_MAX_ROWS = 50_000;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
/** Una fila de uso con la forma esperada, o undefined. */
function cleanUsage(r: any): UsageRow | undefined {
  if (!r || typeof r !== "object" || typeof r.hour !== "string" || !HOUR.test(r.hour) || typeof r.model !== "string" || !MODEL.test(r.model)) return undefined;
  return { hour: r.hour, model: r.model, input: num(r.input), output: num(r.output), write5m: num(r.write5m), write1h: num(r.write1h), read: num(r.read) };
}

const ID = /^[A-Za-z0-9_-]{1,100}$/;
/** Nombre de máquina: el mismo formato que acepta el store (con puntos), pero nunca «.» ni «..». */
export const MACHINE = /^(?!\.+$)[A-Za-z0-9._-]{1,40}$/;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
type Batch = { fromBytes: number; toBytes: number; entries: unknown[]; images: { id: string; mime: string; data: string }[]; reset?: boolean };
type Meta = { bytes: number; total: number; size?: number };

function check(machine: string, ...ids: string[]): void {
  if (!MACHINE.test(machine)) throw new Error("máquina inválida");
  for (const id of ids) if (!ID.test(id)) throw new Error("id inválido");
}
function write600(path: string, data: string | Buffer): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, data, { mode: 0o600 }); chmodSync(tmp, 0o600); renameSync(tmp, path);
}

/**
 * La conversación de cada sesión, guardada en el centro para auditarla aunque la máquina no esté.
 * `hub-transcripts/<máquina>/<sesión>.jsonl` (una entrada por línea) + `.meta.json` (bytes leídos del
 * transcript original y total de entradas), e imágenes en `hub-media/<máquina>/<sesión>/<id>.<ext>`.
 */
export class TranscriptStore {
  private dir: string;
  private sums = new Map<string, { total: number; s: Summary }>(); // el resumen de cada conversación, mientras no cambie
  constructor(dir: string) { this.dir = dir; }

  /** El resumen para la vista de actividad; undefined si el centro no tiene la conversación. */
  summary(machine: string, sessionId: string): Summary | undefined {
    if (!MACHINE.test(machine) || !ID.test(sessionId)) return undefined;
    const { total } = this.meta(machine, sessionId);
    if (!total) return undefined;
    const k = `${machine}/${sessionId}`, hit = this.sums.get(k);
    if (hit && hit.total === total) return hit.s;
    const s = summarize(this.read(machine, sessionId, 0, Number.MAX_SAFE_INTEGER).entries as { kind?: string; at?: string }[]);
    this.sums.set(k, { total, s });
    return s;
  }

  /** Reemplaza el uso de la sesión (la máquina manda siempre el total). Devuelve cuántas filas quedaron. */
  setUsage(machine: string, sessionId: string, rows: unknown[]): number {
    check(machine, sessionId);
    const clean = rows.slice(0, USAGE_MAX_ROWS).map(cleanUsage).filter((r): r is UsageRow => !!r);
    mkdirSync(this.tdir(machine), { recursive: true, mode: 0o700 });
    write600(join(this.tdir(machine), `${sessionId}.usage.json`), JSON.stringify(clean));
    return clean.length;
  }

  usage(machine: string, sessionId: string): UsageRow[] {
    if (!MACHINE.test(machine) || !ID.test(sessionId)) return [];
    const p = join(this.tdir(machine), `${sessionId}.usage.json`);
    if (!existsSync(p)) return [];
    try { const j = JSON.parse(readFileSync(p, "utf8")); return Array.isArray(j) ? j.map(cleanUsage).filter((r): r is UsageRow => !!r) : []; } catch { return []; }
  }

  /** Borra todo lo que el centro guardaba de la sesión: conversación (también las anteriores), uso e imágenes. */
  remove(machine: string, sessionId: string): void {
    check(machine, sessionId);
    const td = this.tdir(machine);
    if (existsSync(td)) for (const f of readdirSync(td)) if (f.startsWith(`${sessionId}.`)) rmSync(join(td, f), { force: true });
    rmSync(join(this.dir, "hub-media", machine, sessionId), { recursive: true, force: true });
    this.sums.delete(`${machine}/${sessionId}`);
  }

  private tdir(m: string) { return join(this.dir, "hub-transcripts", m); }
  private meta(m: string, s: string): Meta {
    const p = join(this.tdir(m), `${s}.meta.json`);
    if (!existsSync(p)) return { bytes: 0, total: 0, size: 0 };
    try {
      const j = JSON.parse(readFileSync(p, "utf8"));
      return { bytes: Number(j.bytes) || 0, total: Number(j.total) || 0, size: Number.isInteger(j.size) ? j.size : undefined };
    } catch { return { bytes: 0, total: 0, size: 0 }; } // meta ilegible: se empieza de cero sin duplicar (se trunca)
  }

  cursors(machine: string): Record<string, number> {
    check(machine);
    const d = this.tdir(machine);
    if (!existsSync(d)) return {};
    const out: Record<string, number> = {};
    for (const f of readdirSync(d)) if (f.endsWith(".meta.json")) { const s = f.slice(0, -10); out[s] = this.meta(machine, s).bytes; }
    return out;
  }

  /**
   * Solo acepta el lote que sigue exactamente al último byte guardado: así no se duplica ni se saltea nada.
   * Con `reset` (el transcript de la máquina se achicó o cambió de archivo) guarda lo anterior aparte y empieza de cero.
   * El meta se escribe al final: si algo falla a mitad, el reintento trunca lo escrito de más.
   */
  append(machine: string, sessionId: string, b: Batch): { ok: boolean; bytes: number } {
    check(machine, sessionId);
    const td = this.tdir(machine);
    const file = join(td, `${sessionId}.jsonl`);
    if (b.reset && b.fromBytes === 0 && existsSync(file)) {
      renameSync(file, join(td, `${sessionId}.${Date.now()}.jsonl`));
      write600(join(td, `${sessionId}.meta.json`), JSON.stringify({ bytes: 0, total: 0, size: 0 }));
    }
    const m = this.meta(machine, sessionId);
    if (b.fromBytes !== m.bytes || b.toBytes < b.fromBytes) return { ok: false, bytes: m.bytes };
    mkdirSync(td, { recursive: true, mode: 0o700 });
    if (existsSync(file) && m.size !== undefined && statSync(file).size > m.size) truncateSync(file, m.size);
    const md = join(this.dir, "hub-media", machine, sessionId);
    for (const img of b.images ?? []) {
      if (!ID.test(img.id) || !IMAGE_TYPES.has(img.mime)) continue;
      mkdirSync(md, { recursive: true, mode: 0o700 });
      write600(join(md, `${img.id}.${EXT[img.mime]}`), Buffer.from(img.data, "base64"));
    }
    if (b.entries.length) {
      appendFileSync(file, b.entries.map((e) => JSON.stringify(e)).join("\n") + "\n", { mode: 0o600 });
      chmodSync(file, 0o600);
    }
    const size = existsSync(file) ? statSync(file).size : 0;
    write600(join(td, `${sessionId}.meta.json`), JSON.stringify({ bytes: b.toBytes, total: m.total + b.entries.length, size }));
    return { ok: true, bytes: b.toBytes };
  }

  read(machine: string, sessionId: string, after: number, limit: number): { entries: unknown[]; total: number } {
    check(machine, sessionId);
    const file = join(this.tdir(machine), `${sessionId}.jsonl`);
    if (!existsSync(file)) return { entries: [], total: 0 };
    const entries: unknown[] = [];
    for (const l of readFileSync(file, "utf8").split("\n")) { if (!l) continue; try { entries.push(JSON.parse(l)); } catch { /* línea rota: se saltea */ } }
    return { entries: entries.slice(Math.max(0, after), Math.max(0, after) + limit), total: entries.length };
  }

  media(machine: string, sessionId: string, id: string): { mime: string; data: Buffer } | undefined {
    if (!MACHINE.test(machine) || ![sessionId, id].every((x) => ID.test(x))) return undefined;
    const d = join(this.dir, "hub-media", machine, sessionId);
    for (const [ext, mime] of Object.entries(MIME)) {
      const p = join(d, `${id}.${ext}`);
      if (existsSync(p)) return { mime, data: readFileSync(p) };
    }
    return undefined;
  }
}
