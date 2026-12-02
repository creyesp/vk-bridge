import { readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { headTail, transcriptInfo } from "./detect.ts";
import type { State, SessionRecord } from "../state.ts";

const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Los archivos ya revisados que no eran una sesión interactiva: no se vuelven a abrir mientras no cambien. */
const skipped = new Map<string, number>();

/**
 * Las sesiones que ya estaban en la máquina antes de vk-bridge (o que se cerraron sin avisar): las conversaciones
 * de cada `~/.claude*` que el agente no conoce. Entran como terminadas, con su título, carpeta y fechas; después
 * suben su conversación y sus tokens como las demás. Solo las interactivas (terminal o app, con un mensaje tuyo).
 * Devuelve las que sumó.
 */
export function importPast(d: { state: State; roots: string[]; resolveProjectName: (cwd: string) => string }): string[] {
  const added: string[] = [];
  const projectOf = new Map<string, string>();
  for (const root of d.roots) {
    const base = join(root, "projects");
    if (!existsSync(base)) continue;
    for (const dir of readdirSync(base)) {
      let files: string[];
      try { files = readdirSync(join(base, dir)); } catch { continue; }
      for (const f of files) {
        if (!f.endsWith(".jsonl")) continue;
        const sid = f.slice(0, -6);
        if (!SID.test(sid) || d.state.get(sid)) continue;
        const path = join(base, dir, f);
        let mtime: Date;
        try { mtime = statSync(path).mtime; } catch { continue; }
        if (skipped.get(path) === mtime.getTime()) continue;
        const info = transcriptInfo(headTail(path));
        if (!info.engaged || !info.origin || !info.cwd) { skipped.set(path, mtime.getTime()); continue; }
        if (!projectOf.has(info.cwd)) projectOf.set(info.cwd, d.resolveProjectName(info.cwd));
        const at = mtime.toISOString();
        const rec: SessionRecord = {
          sessionId: sid, agent: "claude", cwd: info.cwd, project: projectOf.get(info.cwd)!,
          title: info.title ?? `[Claude] Sesión ${sid.slice(0, 8)}`, titleGeneric: !info.title, ...(info.title ? { appTitle: info.title } : {}),
          status: "Done", origin: info.origin, ended: true, endedAt: at, updatedAt: at, createdAt: info.firstAt ?? at,
          archived: false, engaged: true, messages: [], transcriptPath: path, ...(info.scheduled ? { scheduled: info.scheduled } : {}),
        };
        d.state.set(sid, rec);
        added.push(sid);
      }
    }
  }
  return added;
}

/** Las sesiones que ya se revisaron para ver si eran programadas (en memoria: se repasa una vez por arranque). */
const checkedScheduled = new Set<string>();
/** Completa la marca de «programada» en las sesiones conocidas que todavía no la tienen. Devuelve las que cambió. */
export function markScheduled(state: State): string[] {
  const changed: string[] = [];
  for (const r of state.all()) {
    if (r.scheduled || !r.transcriptPath || checkedScheduled.has(r.sessionId) || !existsSync(r.transcriptPath)) continue;
    checkedScheduled.add(r.sessionId);
    const s = transcriptInfo(headTail(r.transcriptPath)).scheduled;
    if (s) { r.scheduled = s; changed.push(r.sessionId); }
  }
  return changed;
}

/**
 * Las sesiones que quedaron con el nombre de un worktree ya borrado o de una carpeta temporal como proyecto (se
 * cargaron antes de que el nombre se resolviera bien): se les vuelve a resolver. Solo si el proyecto sigue siendo
 * el nombre de la carpeta. Devuelve las que cambió.
 */
export function fixProjects(state: State, resolveProjectName: (cwd: string) => string): string[] {
  const changed: string[] = [];
  for (const r of state.all()) {
    if (!/\/\.claude\/worktrees\/|\/scratch-workspaces\//.test(r.cwd)) continue;
    if (r.project !== r.cwd.split("/").filter(Boolean).pop()) continue;
    const p = resolveProjectName(r.cwd);
    if (p && p !== r.project) { r.project = p; changed.push(r.sessionId); }
  }
  return changed;
}
