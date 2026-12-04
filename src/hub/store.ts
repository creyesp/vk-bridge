import { existsSync, readFileSync, writeFileSync, renameSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { newToken, hashToken, type Machine } from "./machines.ts";
import type { PublicSession } from "../public-session.ts";
import type { MachineMode, Pending } from "../types.ts";

/** Estado que pone la persona a mano: la sesión espera a otro, o la tarea está resuelta aunque la sesión siga. */
export const MANUAL_STATES = ["waiting", "done"] as const;
export type ManualState = (typeof MANUAL_STATES)[number];
export type Manual = { state: ManualState; note: string; at: string };
export const PRIORITIES = ["high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
/**
 * Lo que solo sabe el centro (lo pone la persona en el tablero). `customTitle`, `projectOverride` y `parentOverride`
 * le ganan a lo que dice la máquina; `parentOverride: ""` es «sin madre».
 */
type Extra = { manual?: Manual; finishedAt?: string; coordinator?: boolean; priority?: Priority; pinned?: boolean; unread?: boolean; customTitle?: string; projectOverride?: string; parentOverride?: string; folder?: string };
const CENTER_KEYS = ["manual", "finishedAt", "coordinator", "priority", "pinned", "unread", "customTitle", "projectOverride", "parentOverride", "folder"] as const;
export type MetaPatch = { pinned?: boolean; unread?: boolean; title?: string; project?: string; parent?: string | null; folder?: string | null };
/** Una carpeta de la barra lateral: agrupa sesiones a mano, dentro de un workspace. */
export type Folder = { id: string; name: string; workspace: string };
export type HubSession = PublicSession & Extra & { machine: string; archived: boolean; workspace: string; asks?: boolean };
/** Un nivel arriba de los proyectos: cada sesión va al workspace de su proyecto, si no al de su cuenta de Claude, si no al principal. */
export type Workspace = { id: string; name: string };
export const MAIN_WORKSPACE = "main";
type Stored = PublicSession & Extra & { machine: string; archivedAt?: string };
type MachineRow = { name: string; tokenHash: string; revoked: boolean };
/** Una idea anotada sin arrancar la sesión; cuando está lista se manda como sesión nueva o a su coordinadora. */
export type Draft = {
  id: string; title: string; prompt: string; machine: string; cwd: string; project: string; model: string; permissionMode: string;
  parent?: { machine: string; sessionId: string }; createdAt: string; updatedAt: string;
  sentAt?: string; sentTo?: { machine: string; sessionId: string; via: "new" | "coordinator" }; workspace?: string;
};
export type DraftInput = { id?: string; title?: string; prompt: string; machine: string; cwd: string; model?: string; permissionMode?: string; parent?: { machine: string; sessionId: string }; workspace?: string };
type Data = { modes: Record<string, MachineMode>; lastSeen: Record<string, string>; sessions: Record<string, Stored>; projectColors: Record<string, string>; drafts: Record<string, Draft>; deleted: Record<string, string>;
  workspaces: Workspace[]; accountWorkspace: Record<string, string>; projectWorkspace: Record<string, string>; folders: Folder[]; schedules: Record<string, Schedule[]>; scheduleWorkspace: Record<string, string> };
/** Una tarea programada local de una máquina (lo que manda el agente, sin prompt ni carpetas). */
export type Schedule = { id: string; name: string; description: string; cron: string; enabled: boolean; lastRunAt?: string; profile: string };
/** La tarea con su máquina, su workspace (el de su última ejecución) y sus ejecuciones, de la más nueva a la más vieja. */
export type ScheduleView = Schedule & { machine: string; workspace: string; runs: HubSession[]; missing?: boolean };
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

const key = (machine: string, sessionId: string) => `${machine}/${sessionId}`;

export function readJson<T>(path: string, def: T): T {
  if (!existsSync(path)) return def;
  try { return { ...def, ...JSON.parse(readFileSync(path, "utf8")) }; } catch { return def; }
}
export function writeJson(path: string, data: unknown): void {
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
    this.data = readJson<Data>(path, { modes: {}, lastSeen: {}, sessions: {}, projectColors: {}, drafts: {}, deleted: {}, workspaces: [{ id: MAIN_WORKSPACE, name: "Principal" }], accountWorkspace: {}, projectWorkspace: {}, folders: [], schedules: {}, scheduleWorkspace: {} });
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
      if (this.data.deleted[key(machine, s.sessionId)]) continue; // eliminada desde el tablero
      kept[key(machine, s.sessionId)] = this.merge(machine, s);
    }
    this.data.sessions = kept;
    this.data.modes[machine] = mode;
    this.touch(machine, now);
    this.save();
  }
  upsert(machine: string, s: PublicSession, now: Date): void {
    if (this.data.deleted[key(machine, s.sessionId)]) return;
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
  drafts(): Draft[] { return Object.values(this.data.drafts).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }

  /** Crea o edita un borrador. El proyecto sale de la coordinadora, o de la sesión más cercana en esa carpeta. */
  saveDraft(i: DraftInput, now: Date): Draft {
    const prompt = String(i.prompt ?? "").trim();
    if (!prompt) throw new Error("falta el pedido");
    if (prompt.length > 20_000) throw new Error("el pedido es demasiado largo");
    const machine = String(i.machine ?? ""), cwd = String(i.cwd ?? "").trim();
    if (!/^[A-Za-z0-9._-]{1,40}$/.test(machine)) throw new Error("máquina inválida");
    if (!cwd.startsWith("/") || cwd.length > 4096) throw new Error("carpeta inválida");
    const prev = i.id ? this.data.drafts[i.id] : undefined;
    if (i.id && !prev) throw new Error("ese borrador no existe");
    if (prev?.sentAt) throw new Error("ese borrador ya se mandó");
    let parent: Draft["parent"];
    if (i.parent) {
      const m = this.data.sessions[key(String(i.parent.machine), String(i.parent.sessionId))];
      if (!m) throw new Error("la coordinadora no existe");
      parent = { machine: m.machine, sessionId: m.sessionId };
    }
    const mom = parent && this.data.sessions[key(parent.machine, parent.sessionId)];
    const near = Object.values(this.data.sessions).filter((x) => x.machine === machine && x.cwd && (cwd === x.cwd || cwd.startsWith(`${x.cwd}/`)))
      .sort((a, b) => b.cwd.length - a.cwd.length || b.updatedAt.localeCompare(a.updatedAt))[0];
    const d: Draft = {
      id: prev?.id ?? randomUUID().replace(/-/g, "").slice(0, 16),
      title: String(i.title ?? "").trim().slice(0, 100), prompt, machine, cwd,
      project: mom?.project ?? near?.project ?? (cwd.split("/").filter(Boolean).pop() || "Sin repo"),
      model: String(i.model ?? "").slice(0, 80), permissionMode: String(i.permissionMode ?? "").slice(0, 40),
      ...(parent ? { parent } : {}), createdAt: prev?.createdAt ?? now.toISOString(), updatedAt: now.toISOString(),
      workspace: prev?.workspace ?? (i.workspace && this.hasWorkspace(i.workspace) ? i.workspace : MAIN_WORKSPACE),
    };
    this.data.drafts[d.id] = d;
    this.save();
    return d;
  }
  /* ---------- Carpetas ---------- */
  folders(): Folder[] { return this.data.folders.map((f) => ({ ...f })); }
  createFolder(workspace: string, name: string): Folder {
    if (!this.hasWorkspace(workspace)) throw new Error("ese workspace no existe");
    const n = String(name ?? "").trim().slice(0, 60);
    if (!n) throw new Error("falta el nombre");
    const f = { id: randomUUID().replace(/-/g, "").slice(0, 12), name: n, workspace };
    this.data.folders.push(f); this.save();
    return { ...f };
  }
  renameFolder(id: string, name: string): boolean {
    const f = this.data.folders.find((x) => x.id === id); const n = String(name ?? "").trim().slice(0, 60);
    if (!f || !n) return false;
    f.name = n; this.save(); return true;
  }
  /** Borra la carpeta; sus sesiones quedan sueltas (no se borra ninguna). */
  deleteFolder(id: string): boolean {
    if (!this.data.folders.some((f) => f.id === id)) return false;
    this.data.folders = this.data.folders.filter((f) => f.id !== id);
    for (const s of Object.values(this.data.sessions)) if (s.folder === id) delete s.folder;
    this.save(); return true;
  }

  /* ---------- Workspaces ---------- */
  workspaces(): Workspace[] { return this.data.workspaces.map((w) => ({ ...w })); }
  hasWorkspace(id: string): boolean { return this.data.workspaces.some((w) => w.id === id); }
  createWorkspace(name: string): Workspace {
    const n = String(name ?? "").trim().slice(0, 60);
    if (!n) throw new Error("falta el nombre");
    const w = { id: randomUUID().replace(/-/g, "").slice(0, 12), name: n };
    this.data.workspaces.push(w); this.save();
    return { ...w };
  }
  renameWorkspace(id: string, name: string): boolean {
    const w = this.data.workspaces.find((x) => x.id === id); const n = String(name ?? "").trim().slice(0, 60);
    if (!w || !n) return false;
    w.name = n; this.save(); return true;
  }
  /** La cuenta de Claude de una máquina va a un workspace (se pregunta la primera vez que aparece). */
  setAccountWorkspace(machine: string, account: string, ws: string): void {
    if (!this.hasWorkspace(ws)) throw new Error("ese workspace no existe");
    this.data.accountWorkspace[`${machine}/${account}`] = ws; this.save();
  }
  /** Un proyecto entero a otro workspace; null vuelve a lo que diga la cuenta. */
  setProjectWorkspace(project: string, ws: string | null): void {
    if (ws === null) delete this.data.projectWorkspace[project];
    else { if (!this.hasWorkspace(ws)) throw new Error("ese workspace no existe"); this.data.projectWorkspace[project] = ws; }
    this.save();
  }
  /** Las cuentas de Claude que mandaron sesiones, con su workspace si ya se eligió. */
  accounts(): { machine: string; account: string; workspace?: string }[] {
    const seen = new Map<string, { machine: string; account: string; workspace?: string }>();
    for (const s of Object.values(this.data.sessions)) if (s.account) {
      const k = `${s.machine}/${s.account}`;
      if (!seen.has(k)) seen.set(k, { machine: s.machine, account: s.account, ...(this.data.accountWorkspace[k] ? { workspace: this.data.accountWorkspace[k] } : {}) });
    }
    return [...seen.values()].sort((a, b) => `${a.machine}/${a.account}`.localeCompare(`${b.machine}/${b.account}`));
  }
  /**
   * Una huella de todo lo que decide el workspace de una sesión (proyecto, cuenta y proyecto puesto a mano).
   * El tablero la manda y la pantalla la suma a la clave de la actividad y el historial: si cambia, los vuelve a pedir.
   */
  assignmentVersion(): string {
    const overrides = Object.entries(this.data.sessions).filter(([, s]) => s.projectOverride).map(([k, s]) => [k, s.projectOverride]).sort();
    const sorted = (o: Record<string, string>) => Object.entries(o).sort();
    return createHash("sha1").update(JSON.stringify([sorted(this.data.projectWorkspace), sorted(this.data.accountWorkspace), overrides])).digest("hex").slice(0, 12);
  }
  private wsFor(project: string, machine?: string, account?: string): string {
    const byProject = this.data.projectWorkspace[project];
    if (byProject && this.hasWorkspace(byProject)) return byProject;
    const byAccount = account && this.data.accountWorkspace[`${machine}/${account}`];
    return byAccount && this.hasWorkspace(byAccount) ? byAccount : MAIN_WORKSPACE;
  }
  draftWorkspace(d: Draft): string {
    const byProject = this.data.projectWorkspace[d.project];
    return byProject && this.hasWorkspace(byProject) ? byProject : d.workspace && this.hasWorkspace(d.workspace) ? d.workspace : MAIN_WORKSPACE;
  }

  /** Queda en el historial como mandado, con la sesión que lo recibió. */
  markDraftSent(id: string, to: NonNullable<Draft["sentTo"]>, now: Date): boolean {
    const d = this.data.drafts[id];
    if (!d || d.sentAt) return false;
    d.sentAt = now.toISOString(); d.sentTo = { machine: to.machine, sessionId: to.sessionId, via: to.via };
    this.save();
    return true;
  }
  deleteDraft(id: string): boolean {
    if (!this.data.drafts[id]) return false;
    delete this.data.drafts[id];
    this.save();
    return true;
  }
  /** Lo del menú «⋯»: fijar, no leído, nombre, proyecto y madre. Un texto vacío vuelve a lo de la máquina. */
  setMeta(machine: string, sessionId: string, p: MetaPatch): boolean {
    const s = this.data.sessions[key(machine, sessionId)];
    if (!s) return false;
    if (p.folder && !this.data.folders.some((f) => f.id === p.folder)) throw new Error("esa carpeta no existe");
    if (p.parent !== undefined && p.parent !== null && p.parent !== "") {
      if (p.parent === sessionId) throw new Error("una sesión no puede ir debajo de sí misma");
      if (!this.data.sessions[key(machine, p.parent)]) throw new Error("esa sesión no existe en esta máquina");
    }
    if (p.pinned !== undefined) { if (p.pinned) s.pinned = true; else delete s.pinned; }
    if (p.unread !== undefined) { if (p.unread) s.unread = true; else delete s.unread; }
    if (p.title !== undefined) { const t = String(p.title).trim().slice(0, 200); if (t) s.customTitle = t; else delete s.customTitle; }
    if (p.project !== undefined) { const t = String(p.project).trim().slice(0, 100); if (t) s.projectOverride = t; else delete s.projectOverride; }
    if (p.parent !== undefined) { if (p.parent === null) delete s.parentOverride; else s.parentOverride = String(p.parent); }
    if (p.folder !== undefined) { if (p.folder) s.folder = p.folder; else delete s.folder; }
    this.save();
    return true;
  }
  /** La saca del centro para siempre: ni una foto nueva de la máquina la trae de vuelta. */
  deleteSession(machine: string, sessionId: string, now: Date): boolean {
    const k = key(machine, sessionId);
    if (!this.data.sessions[k]) return false;
    delete this.data.sessions[k];
    this.data.deleted[k] = now.toISOString();
    this.save();
    return true;
  }
  isDeleted(machine: string, sessionId: string): boolean { return !!this.data.deleted[key(machine, sessionId)]; }
  unarchive(machine: string, sessionId: string): boolean {
    const s = this.data.sessions[key(machine, sessionId)];
    if (!s) return false;
    delete s.archivedAt;
    this.save();
    return true;
  }
  /** Reemplaza las tareas programadas de la máquina; descarta lo que no tiene forma de tarea. Devuelve cuántas quedaron. */
  setSchedules(machine: string, list: unknown[]): number {
    const out: Schedule[] = [];
    for (const t of list.slice(0, 200) as any[]) {
      if (typeof t?.id !== "string" || !/^[\w.-]{1,100}$/.test(t.id)) continue;
      out.push({ id: t.id, name: str(t.name, 200) || t.id, description: str(t.description, 300), cron: str(t.cron, 100), enabled: t.enabled === true,
        ...(typeof t.lastRunAt === "string" ? { lastRunAt: t.lastRunAt.slice(0, 40) } : {}), profile: str(t.profile, 60) });
    }
    if (out.length) this.data.schedules[machine] = out; else delete this.data.schedules[machine];
    this.save();
    return out.length;
  }
  /** El workspace de una tarea programada, puesto a mano; `null` vuelve al de su última ejecución. */
  setScheduleWorkspace(machine: string, id: string, ws: string | null): void {
    const k = `${machine}/${id}`;
    if (ws === null) delete this.data.scheduleWorkspace[k];
    else { if (!this.hasWorkspace(ws)) throw new Error("ese workspace no existe"); this.data.scheduleWorkspace[k] = ws; }
    this.save();
  }
  schedules(): ScheduleView[] {
    const all = this.sessions();
    const lists = Object.entries(this.data.schedules).map(([machine, list]) => [machine, list.map((t) => ({ ...t, missing: false }))] as const);
    // Las ejecuciones de una tarea que la máquina no manda (se borró, o el agente no lee tareas): una entrada «sin datos».
    const known = new Set(lists.flatMap(([m, l]) => l.map((t) => `${m}/${t.id}`)));
    const extra = new Map<string, Schedule[]>();
    for (const s of all) {
      if (!s.scheduled || known.has(`${s.machine}/${s.scheduled}`)) continue;
      known.add(`${s.machine}/${s.scheduled}`);
      extra.set(s.machine, [...(extra.get(s.machine) ?? []), { id: s.scheduled, name: s.scheduled, description: "", cron: "", enabled: false, profile: "" }]);
    }
    return [...lists, ...[...extra].map(([m, l]) => [m, l.map((t) => ({ ...t, missing: true }))] as const)].flatMap(([machine, list]) => list.map(({ missing, ...t }) => {
      const runs = all.filter((s) => s.machine === machine && s.scheduled === t.id).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
      return { machine, ...t, workspace: this.scheduleWs(machine, t.id) ?? runs[0]?.workspace ?? MAIN_WORKSPACE, runs, ...(missing ? { missing: true } : {}) };
    }));
  }
  private scheduleWs(machine: string, id: string): string | undefined {
    const w = this.data.scheduleWorkspace[`${machine}/${id}`];
    return w && this.hasWorkspace(w) ? w : undefined;
  }
  sessions(): HubSession[] { return Object.values(this.data.sessions).map((s) => this.view(s)); }

  /** La foto nueva conserva lo que solo sabe el centro; el estado manual se va si la sesión volvió a trabajar después. */
  private merge(machine: string, s: PublicSession): Stored {
    const prev = this.data.sessions[key(machine, s.sessionId)];
    const back = prev?.manual && s.status === "In progress" && s.updatedAt > prev.manual.at;
    const fromMachine: any = { ...s };
    for (const k of CENTER_KEYS) delete fromMachine[k]; // solo el centro los escribe
    const out: Stored = { ...fromMachine, machine, archivedAt: prev?.archivedAt };
    for (const k of CENTER_KEYS) if (prev?.[k] !== undefined && !(k === "manual" && back)) (out as any)[k] = prev[k];
    return out;
  }
  private view(s: Stored): HubSession {
    const { archivedAt, ...rest } = s;
    const v = { ...rest, archived: !!archivedAt && archivedAt >= s.updatedAt } as HubSession;
    if (s.customTitle) { v.title = s.customTitle; v.appTitle = s.customTitle; }
    if (s.projectOverride) v.project = s.projectOverride;
    if (s.parentOverride !== undefined) v.parentSessionId = s.parentOverride || undefined;
    v.workspace = this.wsFor(v.project, s.machine, s.account);
    return v;
  }
  private save(): void { writeJson(this.path, this.data); }
}
