import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { newToken, hashToken, type Machine } from "./machines.ts";
import type { PublicSession } from "../public-session.ts";
import type { MachineMode, Pending } from "../types.ts";

/** Estado que pone la persona a mano: la sesión espera a otro, o la tarea está resuelta aunque la sesión siga. */
export const MANUAL_STATES = ["waiting", "done"] as const;
export type ManualState = (typeof MANUAL_STATES)[number];
export type Manual = { state: ManualState; note: string; at: string };
export const PRIORITIES = ["high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
type Extra = { manual?: Manual; finishedAt?: string; coordinator?: boolean; priority?: Priority };
export type HubSession = PublicSession & Extra & { machine: string; archived: boolean };
type Stored = PublicSession & Extra & { machine: string; archivedAt?: string };
type MachineRow = { name: string; tokenHash: string; revoked: boolean };
type Data = { modes: Record<string, MachineMode>; lastSeen: Record<string, string>; sessions: Record<string, Stored>; projectColors: Record<string, string> };

const key = (machine: string, sessionId: string) => `${machine}/${sessionId}`;

function readJson<T>(path: string, def: T): T {
  if (!existsSync(path)) return def;
  try { return { ...def, ...JSON.parse(readFileSync(path, "utf8")) }; } catch { return def; }
}
function writeJson(path: string, data: unknown): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

/**
 * Lo que sabe el centro. Dos archivos: `hub-machines.json` (nombre y hash del token; lo escribe
 * quien agrega o revoca, también el CLI en otro proceso) y `hub-state.json` (modos y la foto de
 * las sesiones, sin secretos; lo escribe solo el centro).
 */
export class HubStore {
  private path: string;
  private machinesPath: string;
  private rows: MachineRow[];
  private data: Data;
  private constructor(path: string) {
    this.path = path;
    this.machinesPath = join(dirname(path), "hub-machines.json");
    this.data = readJson<Data>(path, { modes: {}, lastSeen: {}, sessions: {}, projectColors: {} });
    this.rows = readJson<{ machines: MachineRow[] }>(this.machinesPath, { machines: [] }).machines;
  }
  static load(path: string): HubStore { return new HubStore(path); }

  reloadMachines(): void { this.rows = readJson<{ machines: MachineRow[] }>(this.machinesPath, { machines: [] }).machines; }
  machines(): Machine[] {
    return this.rows.map((r) => ({ ...r, mode: this.data.modes[r.name] ?? "present", lastSeen: this.data.lastSeen[r.name] }));
  }
  machine(name: string): Machine | undefined { return this.machines().find((m) => m.name === name && !m.revoked); }

  addMachine(name: string): string {
    if (!/^[A-Za-z0-9._-]{1,40}$/.test(name)) throw new Error("nombre de máquina inválido");
    this.reloadMachines();
    if (this.machine(name)) throw new Error(`la máquina ${name} ya existe`);
    const token = newToken();
    this.rows = [...this.rows.filter((m) => m.name !== name), { name, tokenHash: hashToken(token), revoked: false }];
    writeJson(this.machinesPath, { machines: this.rows });
    return token;
  }
  revokeMachine(name: string): boolean {
    this.reloadMachines();
    const r = this.rows.find((m) => m.name === name && !m.revoked);
    if (!r) return false;
    r.revoked = true;
    writeJson(this.machinesPath, { machines: this.rows });
    return true;
  }
  setMode(name: string, mode: MachineMode): void { this.data.modes[name] = mode; this.save(); }
  projectColors(): Record<string, string> { return { ...this.data.projectColors }; }
  setProjectColor(project: string, color: string): void { this.data.projectColors[project] = color; this.save(); }
  touch(name: string, now: Date): void { this.data.lastSeen[name] = now.toISOString(); }

  applySnapshot(machine: string, mode: MachineMode, sessions: PublicSession[], now: Date): void {
    const kept: Record<string, Stored> = {};
    for (const [k, s] of Object.entries(this.data.sessions)) if (s.machine !== machine) kept[k] = s;
    for (const s of sessions) {
      kept[key(machine, s.sessionId)] = this.merge(machine, s);
    }
    this.data.sessions = kept;
    this.data.modes[machine] = mode;
    this.touch(machine, now);
    this.save();
  }
  upsert(machine: string, s: PublicSession, now: Date): void {
    this.data.sessions[key(machine, s.sessionId)] = this.merge(machine, s);
    this.touch(machine, now);
    this.save();
  }
  get(machine: string, sessionId: string): HubSession | undefined {
    const s = this.data.sessions[key(machine, sessionId)];
    return s ? this.view(s) : undefined;
  }
  clearPending(machine: string, sessionId: string): void {
    const s = this.data.sessions[key(machine, sessionId)];
    if (s) { delete s.pending; this.save(); }
  }
  setPending(machine: string, sessionId: string, pending: Pending): void {
    const s = this.data.sessions[key(machine, sessionId)];
    if (s) { s.pending = pending; this.save(); }
  }
  archive(machine: string, sessionId: string, now: Date): boolean {
    const s = this.data.sessions[key(machine, sessionId)];
    if (!s) return false;
    s.archivedAt = now.toISOString();
    this.save();
    return true;
  }
  setManual(machine: string, sessionId: string, state: ManualState | null, note: string, now: Date): boolean {
    const s = this.data.sessions[key(machine, sessionId)];
    if (!s) return false;
    if (!state) delete s.manual;
    else {
      s.manual = { state, note: note.trim().slice(0, 200), at: now.toISOString() };
      if (state === "done") s.finishedAt = s.manual.at;
    }
    this.save();
    return true;
  }
  /** Una sesión que coordina a otras: el tablero la muestra al lado de sus hijas. */
  setCoordinator(machine: string, sessionId: string, on: boolean): boolean {
    const s = this.data.sessions[key(machine, sessionId)];
    if (!s) return false;
    if (on) s.coordinator = true; else delete s.coordinator;
    this.save();
    return true;
  }
  /** Prioridad que pone la persona para ordenar el tablero; null la saca. */
  setPriority(machine: string, sessionId: string, p: Priority | null): boolean {
    const s = this.data.sessions[key(machine, sessionId)];
    if (!s) return false;
    if (p) s.priority = p; else delete s.priority;
    this.save();
    return true;
  }
  unarchive(machine: string, sessionId: string): boolean {
    const s = this.data.sessions[key(machine, sessionId)];
    if (!s) return false;
    delete s.archivedAt;
    this.save();
    return true;
  }
  sessions(): HubSession[] { return Object.values(this.data.sessions).map((s) => this.view(s)); }

  /** La foto nueva conserva lo que solo sabe el centro; el estado manual se va si la sesión volvió a trabajar después. */
  private merge(machine: string, s: PublicSession): Stored {
    const prev = this.data.sessions[key(machine, s.sessionId)];
    const back = prev?.manual && s.status === "In progress" && s.updatedAt > prev.manual.at;
    const { manual: _m, finishedAt: _f, coordinator: _c, priority: _p, ...fromMachine } = s as Stored; // solo el centro los escribe
    const out: Stored = { ...fromMachine, machine, archivedAt: prev?.archivedAt };
    if (prev?.manual && !back) out.manual = prev.manual;
    if (prev?.finishedAt) out.finishedAt = prev.finishedAt;
    if (prev?.coordinator) out.coordinator = true;
    if (prev?.priority) out.priority = prev.priority;
    return out;
  }
  private view(s: Stored): HubSession {
    const { archivedAt, ...rest } = s;
    return { ...rest, archived: !!archivedAt && archivedAt >= s.updatedAt };
  }
  private save(): void { writeJson(this.path, this.data); }
}
