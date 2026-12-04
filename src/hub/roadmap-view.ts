// Lo que el centro devuelve del roadmap para un workspace, con la bandeja de sesiones sin iniciativa.
import type { RoadmapStore } from "./roadmap-store.ts";
import type { HubSession } from "./store.ts";

const TRAY_MS = 28 * 24 * 3600_000;
export type TraySession = { machine: string; sessionId: string; title: string; project: string; updatedAt: string; productId: string };

export function roadmapFor(rs: RoadmapStore, sessions: HubSession[], workspace: string, now: Date, archived = false) {
  const live = <T extends { archived: boolean }>(x: T) => archived || !x.archived;
  const products = rs.data.products.filter((p) => p.workspace === workspace && live(p));
  const ids = new Set(products.map((p) => p.id));
  const of = <T extends { productId: string; archived: boolean }>(list: T[]) => list.filter((x) => ids.has(x.productId) && live(x));
  const linked = new Set(rs.data.initiatives.flatMap((i) => i.sessions.map((s) => `${s.machine}/${s.sessionId}`)));
  const open = rs.data.products.filter((p) => p.workspace === workspace && !p.archived);
  const tray: TraySession[] = [];
  for (const s of sessions) {
    if (s.workspace !== workspace || s.archived || linked.has(`${s.machine}/${s.sessionId}`)) continue;
    if (now.getTime() - new Date(s.updatedAt).getTime() > TRAY_MS) continue;
    // Va a la bandeja del producto que lista su proyecto; si ninguno, a la del primero del workspace.
    const p = open.find((x) => x.projects.includes(s.project)) ?? open[0];
    if (!p) continue;
    tray.push({ machine: s.machine, sessionId: s.sessionId, title: s.title, project: s.project, updatedAt: s.updatedAt, productId: p.id });
  }
  return { products, objectives: of(rs.data.objectives), initiatives: of(rs.data.initiatives), tasks: of(rs.data.tasks), milestones: of(rs.data.milestones), tray };
}
