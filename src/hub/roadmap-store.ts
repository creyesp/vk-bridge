// Almacén del roadmap: un archivo propio del centro (hub-roadmap.json), con la
// misma escritura atómica y permisos 600 que hub-state.json.
import { existsSync, readFileSync, renameSync } from "node:fs";
import { writeJson } from "./store.ts";
import { emptyRoadmap, type RoadmapData, type Product, type Objective, type Initiative, type Task, type Milestone } from "./roadmap-model.ts";

// Lo que toma una entidad de un archivo viejo que no traía un campo nuevo.
const DEFAULTS = {
  products: () => ({ projects: [], fronts: [], color: null, archived: false, sources: [] }),
  objectives: () => ({ desc: "", targetDate: null, archived: false, ideas: [] }),
  initiatives: () => ({ objectiveId: null, front: null, desc: "", horizon: "later", kind: "project", order: 0, metric: null, metricHistory: [], waitingOn: null,
    blockedBy: [], targetDate: null, sessions: [], ref: null, locked: [], archived: false }),
  tasks: () => ({ initiativeId: null, front: null, status: "todo", type: null, note: null, waitingOn: null, blockedBy: [], targetDate: null, closedAt: null,
    source: { kind: "manual" }, locked: [], archived: false }),
  milestones: () => ({ initiativeId: null, status: "planned", waitingOn: null, note: null, archived: false }),
};

export class RoadmapStore {
  readonly path: string;
  readonly data: RoadmapData;
  private constructor(path: string, data: RoadmapData) { this.path = path; this.data = data; }

  static load(path: string, log: (m: string) => void = () => {}): RoadmapStore {
    const def = emptyRoadmap();
    let raw: Partial<RoadmapData> = def;
    if (existsSync(path)) {
      try { raw = JSON.parse(readFileSync(path, "utf8")); }
      catch {
        // Roto: se aparta con otro nombre, así la primera escritura no pisa lo que se pueda rescatar a mano.
        const kept = `${path}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
        renameSync(path, kept);
        log(`roadmap: ${path} no se pudo leer; quedó como ${kept} y el roadmap arranca vacío`);
      }
    }
    const data = { ...def } as RoadmapData;
    for (const k of ["products", "objectives", "initiatives", "tasks", "milestones"] as const) {
      const list = Array.isArray(raw?.[k]) ? (raw[k] as any[]) : [];
      data[k] = list.map((x) => ({ ...DEFAULTS[k](), ...x })) as any;
    }
    return new RoadmapStore(path, data);
  }

  save(): void { writeJson(this.path, this.data); }

  // Devuelven el objeto aunque esté archivado: filtrar es del que lee.
  product(id: string): Product | undefined { return this.data.products.find((x) => x.id === id); }
  objective(id: string): Objective | undefined { return this.data.objectives.find((x) => x.id === id); }
  initiative(id: string): Initiative | undefined { return this.data.initiatives.find((x) => x.id === id); }
  task(id: string): Task | undefined { return this.data.tasks.find((x) => x.id === id); }
  milestone(id: string): Milestone | undefined { return this.data.milestones.find((x) => x.id === id); }
}
