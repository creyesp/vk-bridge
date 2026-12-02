import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Una tarea programada local de la app de Claude: lo que se muestra, sin el prompt ni las carpetas. */
export type LocalSchedule = { id: string; name: string; description: string; cron: string; enabled: boolean; lastRunAt?: string; profile: string };

/** La descripción del frontmatter del SKILL.md de la tarea (solo esa línea). */
function descriptionOf(path: unknown): string {
  if (typeof path !== "string" || !existsSync(path)) return "";
  try {
    const m = /^---\n([\s\S]*?)\n---/.exec(readFileSync(path, "utf8"));
    return (m && /^description:\s*(.+)$/m.exec(m[1])?.[1]?.trim().slice(0, 300)) || "";
  } catch { return ""; }
}

/**
 * Las tareas programadas de la app de escritorio, de cada perfil (`~/Library/Application Support/Claude*`):
 * `claude-code-sessions/<cuenta>/<org>/scheduled-tasks.json`. En una máquina sin la app no hay nada.
 */
export function readLocalSchedules(home: string): LocalSchedule[] {
  const app = join(home, "Library", "Application Support");
  if (!existsSync(app)) return [];
  const out: LocalSchedule[] = [];
  for (const profile of readdirSync(app).filter((d) => /^Claude[\w-]*$/.test(d)).sort()) {
    const base = join(app, profile, "claude-code-sessions");
    if (!existsSync(base)) continue;
    for (const a of readdirSync(base)) for (const o of (() => { try { return readdirSync(join(base, a)); } catch { return []; } })()) {
      const f = join(base, a, o, "scheduled-tasks.json");
      if (!existsSync(f)) continue;
      let d: any;
      try { d = JSON.parse(readFileSync(f, "utf8")); } catch { continue; }
      for (const t of Array.isArray(d?.scheduledTasks) ? d.scheduledTasks : []) {
        if (typeof t?.id !== "string" || !/^[\w.-]{1,100}$/.test(t.id)) continue;
        out.push({
          id: t.id, name: String(t.displayName ?? t.id).slice(0, 200), description: descriptionOf(t.filePath),
          cron: String(t.cronExpression ?? "").slice(0, 100), enabled: t.enabled === true,
          ...(typeof t.lastRunAt === "string" ? { lastRunAt: t.lastRunAt } : {}), profile,
        });
      }
    }
  }
  return out;
}
