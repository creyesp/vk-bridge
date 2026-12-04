// Almacén del roadmap: un archivo propio del centro (hub-roadmap.json), con la
// misma escritura atómica y permisos 600 que hub-state.json.
import { readJson, writeJson } from "./store.ts";
import { emptyRoadmap, type RoadmapData, type Product, type Objective, type Initiative, type Task, type Milestone } from "./roadmap-model.ts";

export class RoadmapStore {
  readonly path: string;
  readonly data: RoadmapData;
  private constructor(path: string, data: RoadmapData) { this.path = path; this.data = data; }

  static load(path: string): RoadmapStore {
    const def = emptyRoadmap();
    const raw = readJson<RoadmapData>(path, def);
    const data = { ...def } as RoadmapData;
    for (const k of ["products", "objectives", "initiatives", "tasks", "milestones"] as const) data[k] = Array.isArray(raw[k]) ? raw[k] as any : [];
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
