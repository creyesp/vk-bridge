# Roadmap en vk, parte 1: centro y tablero editable — plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: superpowers:subagent-driven-development (recomendada) o superpowers:executing-plans para ejecutar tarea por tarea. Los pasos usan checkbox (`- [ ]`).

**Objetivo:** que el centro guarde el roadmap (productos, frentes, objetivos con ideas, iniciativas, tareas, hitos) en un archivo propio, lo exponga por una sola capa de operaciones a las dos puertas (`/api/roadmap` del tablero y `/agent/roadmap` de las máquinas), y que el tablero tenga la pestaña «Roadmap» con las vistas y la edición del spec.

**Arquitectura:** un `RoadmapStore` nuevo en `src/hub/roadmap-store.ts` guarda `hub-roadmap.json` al lado de `hub-state.json`, con la misma escritura atómica y permisos 600. `src/hub/roadmap-ops.ts` es la única puerta de escritura: `applyOp(store, req, actor, now)` valida y despacha cada `op`. El servidor del centro suma cuatro rutas que llaman a esa función. En el front, lo que decide qué mostrar vive en `src/web/roadmap.js` (puro, con tests) y `src/board.html` solo dibuja, tomando la maqueta v3 como molde visual.

**Stack:** Node 24 con TypeScript nativo, `node:http`, `node:test`, sin dependencias npm.

**Spec:** [`docs/superpowers/specs/2026-12-03-roadmap-design.md`](../specs/2026-12-03-roadmap-design.md)

**Alcance.** El spec fija el orden: centro y tablero editable → comando y skill → importar Plauz → fuente GitHub → fuente Notion. Este plan es **solo la primera parte**. Quedan para planes siguientes: el comando `vk-bridge roadmap`, la skill, `POST /agent/session-index` y la resolución de ids `local_…`, la importación y las dos fuentes. Lo que esta parte deja listo para ellas: `task.upsert` e `initiative.upsert` por ref (los usan el comando, la importación y las fuentes) y `/agent/roadmap` con token de máquina.

## Restricciones globales

- Sin dependencias npm. Node ≥ 24. `npm test` (= `node --test "test/**/*.test.ts"`). TDD.
- Nombres de código en inglés; texto que ve la persona en español rioplatense.
- Ids generados por el centro: `randomUUID().replace(/-/g,"").slice(0,12)`, igual que carpetas y workspaces. Toda ruta que reciba un id lo valida con `[A-Za-z0-9]{1,40}`.
- Fechas: timestamps ISO completos para `createdAt`, `updatedAt`, `closedAt`, `since`, `at`. Día `YYYY-MM-DD` para `targetDate` e hitos; un día inválido (`2026-02-30`) se rechaza.
- El store no lee el reloj: toda operación recibe `now: Date`, como `HubStore`.
- Errores de validación: la operación tira `Error` con el motivo en español; la ruta responde `400 {ok:false, reason}`. Lo que no existe: `404 {ok:false, reason}`.
- Cada escritura deja `updatedBy`: `board:<login de Tailscale>` o `machine:<nombre>`.
- Ningún secreto en el roadmap ni en los logs.
- Textos cortados como el resto del centro: nombres a 60 caracteres (`.trim().slice(0,60)`), `desc` a 2.000, `note` a 200, texto de idea a 200.

## Foco de revisión

1. **Upsert que pisa lo editado a mano.** Una tarea con `locked: ["status","initiativeId"]` recibe un upsert con otro estado y otra iniciativa: no cambian, sí cambia el título si no está bloqueado. Si el upsert trae `cancelled`, el estado se desbloquea y pasa a `cancelled`. Test en Task 6.
2. **Una sesión en dos iniciativas.** Enlazar `mac/abc` a B cuando ya estaba en A la saca de A. Test en Task 5.
3. **Ref duplicado.** Dos tareas con el mismo `source.ref` en el mismo producto no pueden existir: `task.create` con un ref usado da error; en otro producto está permitido. Test en Task 6.
4. **Archivo corrupto o ausente.** `hub-roadmap.json` roto o inexistente arranca vacío y no rompe el centro; un campo nuevo que falta en un archivo viejo toma su default. Test en Task 2.
5. **Borrar un frente en uso.** Archivar un frente con iniciativas o tareas lo saca de la lista de frentes pero no les borra el `front`; el tablero lo muestra como «otro». Test en Task 3 (store) y Task 8 (`frontLabel`).

---

### Task 1: Modelo y validación

**Files:**
- Create: `src/hub/roadmap-model.ts`
- Test: `test/hub/roadmap-model.test.ts`

**Interfaces:**
- Produces (todo exportado):
  - Constantes: `HORIZONS = ["now","next","later","done"]`, `KINDS = ["project","continuous"]`, `TASK_STATUSES = ["todo","doing","review","hold","dark","done","cancelled"]`, `TASK_TYPES = ["feature","improvement","fix","refactor","chore","docs"]`, `MILESTONE_STATUSES = ["planned","done","missed"]`, `LOCKABLE = ["title","status","type","initiativeId","front","waitingOn","blockedBy","targetDate","note"]`.
  - Tipos `Product`, `Objective`, `Idea`, `Initiative`, `Metric`, `Task`, `Milestone`, `WaitingOn`, `SessionRef`, `Source`, `RoadmapData`, con los campos exactos del spec (sección Modelo), más `updatedBy` en lo que se escribe y `ref: string|null` en `Initiative`.
  - `RoadmapData = { version: 1, products: Product[], objectives: Objective[], initiatives: Initiative[], tasks: Task[], milestones: Milestone[] }`.
  - `isDay(s: unknown): s is string` — `YYYY-MM-DD` y fecha real.
  - `parseWho(s: unknown): string` — acepta `person:<x>`, `external:<x>`, `front:<x>` con `<x>` de 1 a 60 caracteres; si no, tira `"«espera a» inválido"`.
  - `oneOf<T>(list: readonly T[], v: unknown, what: string): T` — tira `"<what> inválido"`.
  - `cleanName(v: unknown, max = 60): string` — tira `"falta el nombre"` si queda vacío.
  - `newId(): string`.

- [ ] **Step 1: Tests en rojo** — `isDay` acepta `"2027-02-23"`, rechaza `"2026-02-30"`, `"2027-2-3"` y `123`. `parseWho("person:cesar")` devuelve igual; `parseWho("cesar")` tira `/espera a/`. `oneOf(TASK_STATUSES,"dark","estado")` devuelve `"dark"`; `"Done"` tira `"estado inválido"`. `cleanName("  ab  ")` → `"ab"`; `cleanName(" ")` tira. `newId()` matchea `/^[a-f0-9]{12}$/`.
- [ ] **Step 2:** `npm test -- test/hub/roadmap-model.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3:** Implementar en `src/hub/roadmap-model.ts`.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit `Roadmap: modelo y validación`.

### Task 2: RoadmapStore y su archivo

**Files:**
- Modify: `src/hub/store.ts` (exportar `readJson` y `writeJson`, sin cambiarlos)
- Create: `src/hub/roadmap-store.ts`
- Test: `test/hub/roadmap-store.test.ts`

**Interfaces:**
- Consumes: `RoadmapData` (Task 1), `readJson`/`writeJson` de `store.ts`.
- Produces: `class RoadmapStore { static load(path: string): RoadmapStore; readonly data: RoadmapData; save(): void; product(id): Product|undefined; initiative(id); task(id); objective(id); milestone(id) }`. Los getters devuelven el objeto aunque esté archivado; filtrar es del que lee.
- El centro lo carga en `src/hub/main.ts` con `RoadmapStore.load(join(dir, "hub-roadmap.json"))` y lo pasa a `startHubServer` como `roadmap` (opción nueva en `HubServerOpts`, Task 7).

- [ ] **Step 1: Tests en rojo** (temp dir con `mkdtempSync`, como `fresh()` en `store.test.ts`): archivo ausente → `data` vacío con `version: 1`; `save()` y `load()` devuelven lo mismo; el archivo queda con modo `0o600` (`statSync(p).mode & 0o777`); un archivo con `"{roto"` carga vacío; un archivo sin `milestones` carga con `milestones: []`.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. `load` usa `readJson(path, EMPTY)` y además completa cada lista que falte (el merge de `readJson` es de primer nivel, alcanza).
- [ ] **Step 4:** Correr → PASS. Correr también `test/hub/store.test.ts` → PASS (el export no cambia nada).
- [ ] **Step 5:** Commit `Roadmap: almacén en hub-roadmap.json`.

### Task 3: Operaciones de producto y frentes

**Files:**
- Create: `src/hub/roadmap-ops.ts`
- Test: `test/hub/roadmap-ops.test.ts`

**Interfaces:**
- Consumes: `RoadmapStore`, modelo.
- Produces:
  - `type OpRequest = { op: string; [k: string]: unknown }`
  - `type OpResult = { ok: true; [k: string]: unknown }`
  - `class NotFound extends Error {}` (la ruta lo traduce a 404).
  - `applyOp(store: RoadmapStore, req: OpRequest, actor: string, now: Date, ctx?: OpContext): OpResult` — despacha por `req.op`; una `op` desconocida tira `"operación desconocida"`. Guarda (`store.save()`) solo si la operación no tiró.
  - `type OpContext = { hasWorkspace(id: string): boolean }` (lo arma el servidor con `HubStore.hasWorkspace`).
- Ops de esta tarea:
  - `product.create {workspace, name, fronts?, projects?, color?}` → `{product}`. Workspace inexistente tira `"ese workspace no existe"`.
  - `product.update {id, name?, fronts?, projects?, color?}` → `{product}`. `fronts` reemplaza la lista: un frente que sale de la lista no se borra de iniciativas ni tareas.
  - `product.archive {id, archived?: boolean}` (default `true`; `false` restaura).

- [ ] **Step 1: Tests en rojo:** crear con `fronts: ["desarrollo","lanzamiento"]` y leerlo; workspace inexistente tira; `update` con `fronts: ["desarrollo"]` deja intacto el `front: "lanzamiento"` de una iniciativa existente (crearla con la Task 5 no existe todavía: armar el dato a mano en `store.data`); `op` desconocida tira; una op que tira no guarda (el archivo no cambia).
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr → PASS.
- [ ] **Step 5:** Commit `Roadmap: operaciones de producto y frentes`.

### Task 4: Objetivos e ideas

**Files:**
- Modify: `src/hub/roadmap-ops.ts`
- Test: `test/hub/roadmap-ops.test.ts`

**Interfaces:**
- `objective.create {productId, name, desc?, targetDate?: day|null}` → `{objective}`.
- `objective.update {id, name?, desc?, targetDate?: day|null}`; `objective.archive {id, archived?}`.
- `objective.addIdea {id, text}` → `{idea}` (`{id, text, createdAt}`).
- Archivar un objetivo deja sus iniciativas con `objectiveId` intacto; el tablero las muestra en «Sin objetivo» mientras el objetivo esté archivado (lo decide `timelineGroups`, Task 8).

- [ ] **Step 1: Tests en rojo:** crear con `targetDate: "2027-02-23"` y con `null` (siempre activo); `targetDate: "23/02"` tira; `addIdea` con texto vacío tira; `addIdea` con 300 caracteres guarda 200.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `Roadmap: objetivos e ideas`.

### Task 5: Iniciativas, métrica y sesiones

**Files:**
- Modify: `src/hub/roadmap-ops.ts`
- Test: `test/hub/roadmap-ops.test.ts`

**Interfaces:**
- `initiative.create {productId, name, desc?, objectiveId?, front?, horizon?="later", kind?="project", targetDate?, waitingOn?, blockedBy?, ref?}` → `{initiative}`. `order` = el siguiente dentro de su horizonte.
- `initiative.update {id, …mismos campos opcionales}`. `waitingOn` llega como `{who}` o `null`; el servidor pone `since = now` cuando cambia el `who`, y lo conserva si no cambia.
- `initiative.move {id, horizon, order?}`. `initiative.archive {id, archived?}`.
- `initiative.setMetric {id, name, value, note?}` → guarda `metric = {name, value, at: now, note}` y empuja el anterior a `metricHistory`, con tope de 50 (descarta los más viejos). `value` es texto (≤ 60), porque el spec lo carga a mano («566 · 2 clics»).
- `session.link {initiativeId, sessions: {machine, sessionId}[]}`: cada sesión queda solo en esa iniciativa: se saca de cualquier otra, de cualquier producto. `session.unlink {initiativeId, sessions}`.
- `objective.promoteIdea {id, ideaId}` → `{initiative}`: saca la idea y crea con el mismo creador interno una iniciativa `{name: texto cortado a 60, horizon: "later", kind: "project", objectiveId: id}`. Va en esta tarea porque necesita el creador de iniciativas.
- `objectiveId` y `blockedBy` se validan contra lo que existe en el mismo producto (`blockedBy` acepta ids de tarea o de iniciativa).

- [ ] **Step 1: Tests en rojo:** crear y leer con defaults; `horizon: "soon"` tira; `objectiveId` de otro producto tira; `setMetric` tres veces → `metric` es el último y `metricHistory` tiene los dos anteriores; 51 cargas dejan `metricHistory.length === 50`; `waitingOn` mantiene `since` si el `who` no cambia y lo renueva si cambia; `promoteIdea` saca la idea y deja una iniciativa en `later` con ese `objectiveId`, y con un `ideaId` que no existe tira `NotFound`; **foco 2:** enlazar `mac/abc` a B cuando estaba en A lo saca de A.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `Roadmap: iniciativas, métrica y sesiones`.

### Task 6: Tareas, `locked` y `task.upsert`

**Files:**
- Modify: `src/hub/roadmap-ops.ts`
- Test: `test/hub/roadmap-ops.test.ts`

**Interfaces:**
- `task.create {productId, title, initiativeId?, front?, status?="todo", type?, note?, waitingOn?, blockedBy?, targetDate?, createdAt?, closedAt?, source?}` → `{task}`. `source` default `{kind:"manual"}`. Un `source.ref` repetido en el producto tira `"ya hay una tarea con esa referencia"`.
- `task.update {id, …campos}`: **cada campo de `LOCKABLE` que cambia por esta vía se suma a `locked`** (es la edición a mano). `unlock: string[]` opcional los saca.
- `closedAt`: si el estado pasa a `done` o `cancelled` y no viene `closedAt`, `now`; si vuelve a uno abierto, `null`. `dark` no cierra.
- `task.archive {id, archived?}`.
- `task.upsert {productId, tasks: TaskInput[]}` → `{created: n, updated: n, tasks: Task[]}`. Cada `TaskInput` trae `source.ref` obligatorio. Si existe la tarea con ese ref: actualiza solo los campos que no están en `locked`; excepción: si llega `status: "cancelled"` y `status` está bloqueado, lo desbloquea y aplica. Si no existe: la crea (sin `locked`). El upsert nunca suma a `locked`. Tope de 500 por llamada.

- [ ] **Step 1: Tests en rojo:** crear y leer; ref repetido en el mismo producto tira y en otro producto no; `update` de `status` suma `"status"` a `locked`; **foco 1:** con `locked: ["status","initiativeId"]`, un upsert con otro estado, otra iniciativa y otro título cambia solo el título; un upsert con `cancelled` desbloquea y cancela; `done` pone `closedAt = now` y volver a `doing` lo pone en `null`; 501 tareas tiran.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `Roadmap: tareas, bloqueo de lo editado a mano y upsert`.

### Task 7: Hitos, `initiative.upsert` y rutas del centro

**Files:**
- Modify: `src/hub/roadmap-ops.ts`, `src/hub/server.ts`, `src/hub/main.ts`
- Test: `test/hub/roadmap-ops.test.ts`, `test/hub/server.test.ts`

**Interfaces:**
- `milestone.create {productId, name, date: day, initiativeId?, status?="planned", waitingOn?, note?}`; `milestone.update {id, …}`; `milestone.archive {id, archived?}`.
- `initiative.upsert {productId, initiatives: InitiativeInput[]}` → `{created, updated}`: por `ref` obligatorio; al actualizar, no toca `horizon`, `objectiveId`, `waitingOn`, `targetDate`, `name` ni `desc` si alguno fue editado a mano. Para eso `Initiative` suma `locked: string[]` con la misma regla que las tareas (lo editado por `initiative.update`/`move` se bloquea). Tope 200.
- `HubServerOpts` suma `roadmap: RoadmapStore`.
- Rutas:
  - `GET /api/roadmap?workspace=<id>` → `{ok, products, objectives, initiatives, tasks, milestones, tray}` del workspace, sin archivados salvo `&archived=1`. `tray` = sesiones del centro (`store.sessions()` con su workspace calculado) que no están en ninguna iniciativa, no archivadas y con `updatedAt` de las últimas 4 semanas, cada una con el `productId` de la bandeja: el producto cuyo `projects` incluye su `project`; si ninguno, el primero no archivado de su workspace; si el workspace no tiene productos, se omite.
  - `POST /api/roadmap` con `{op, ...}` → `applyOp(..., "board:"+user, now)`. Misma guarda de content-type, Origin y límite que el resto de los POST.
  - `GET /agent/roadmap` y `POST /agent/roadmap` con token de máquina → mismo resultado, actor `"machine:"+m.name`. El GET de `/agent` hoy da 404 para todo no-POST: abrir solo este.
  - `Error` → 400 `{ok:false, reason}`; `NotFound` → 404.

- [ ] **Step 1: Tests en rojo (ops):** hito con `date: "2027-02-23"` ok y `"mañana"` tira; `initiative.upsert` dos veces con el mismo `ref` deja una sola; con `horizon` editado a mano, el segundo upsert no lo cambia.
- [ ] **Step 2: Tests en rojo (servidor)**, con `boot()`, `board()` y `agentPost()` de `server.test.ts`: `POST /api/roadmap {op:"product.create"}` crea y el `GET` del mismo workspace lo trae, y el de otro workspace no; usuario no listado → 403; `op` inválida → 400 con `reason`; id inexistente → 404; `POST /agent/roadmap` con token crea y deja `updatedBy: "machine:mac"`; sin token → 401; la bandeja trae una sesión reciente sin iniciativa y deja de traerla al enlazarla.
- [ ] **Step 3:** Correr los dos archivos → FAIL.
- [ ] **Step 4:** Implementar; cargar el store en `main.ts`.
- [ ] **Step 5:** Correr → PASS, y `npm test` entero → PASS.
- [ ] **Step 6:** Commit `Roadmap: hitos, upsert de iniciativas y API del centro`.

### Task 8: Lo que decide qué mostrar (`src/web/roadmap.js`)

**Files:**
- Create: `src/web/roadmap.js`
- Modify: `src/hub/server.ts` (sumar `roadmap` a la regex que sirve `/web/*.js`)
- Test: `test/web-roadmap.test.ts`

**Interfaces** (ESM puro, sin DOM; `today` siempre es un parámetro `YYYY-MM-DD`):
- `pct(initiative, tasks): number|null` — `null` si `kind === "continuous"`; si no, `round(100 * done / (todas no archivadas menos cancelled))`, 0 sin tareas. `dark`, `todo`, `doing`, `review`, `hold` cuentan en el total y no suman.
- `attention(tasks, initiatives, who = "person:cesar"): {waiting: Row[], ready: Row[], external: Row[]}` — `waiting` = abiertas con `waitingOn.who === who`; `ready` = `status === "dark"`; `external` = abiertas con `who` que empieza con `external:`. Cada lista ordenada por `since` (o `closedAt` para `ready`) de más viejo a más nuevo. Las iniciativas con `waitingOn` también entran en `waiting`/`external` como filas de iniciativa.
- `nextTasks(initiative, tasks, n = 3): Task[]` — abiertas (no `done`/`cancelled`), primero las que tienen `waitingOn`, después por `targetDate` (sin fecha al final).
- `notStarted(initiative, tasks): boolean` — todas `todo`, o ninguna.
- `barRange(initiative, tasks, today): {start, end, target|null, ghost: boolean}` — regla del spec: de la tarea más vieja (`createdAt`) a la última cerrada, o a hoy si hay abiertas; `target` = mayor `targetDate` si es posterior a `end`. Si `notStarted`: `start = today`, `end` = su mayor `targetDate` o `today + 28 días`, `ghost: true`.
- `plannedMarks(initiative, tasks): {dated: {taskId, date}[], undated: number}` — tareas `todo`.
- `timelineGroups(objectives, initiatives, filter): {objective|null, initiatives, ideas}[]` — un grupo por objetivo no archivado en el orden en que se crearon, con sus iniciativas visibles (no `done`, del frente filtrado si hay filtro) y sus ideas (solo sin filtro de frente); al final «Sin objetivo» con el resto. Grupos vacíos se omiten.
- `horizonColumns(initiatives): {now, next, later}` ordenadas por `order`.
- `trayFor(product, tasks, tray): {tasks, sessions}` — tareas del producto sin `initiativeId` y no archivadas; sesiones con `productId === product.id`.
- `frontLabel(product, front): {name, known: boolean}` — `known: false` si el frente no está en `product.fronts` (foco 5).
- `daysLeft(day, today): number`.
- `milestoneState(milestone, today): "planned"|"done"|"missed"|"overdue"` — `overdue` si está `planned` con fecha pasada.
- `suggestClose(initiative, tasks): boolean` — `project` en `now`/`next`/`later` sin tareas abiertas, o con ≥ 90 % y fuera de `now` (como la maqueta): la tarjeta sugiere pasarla a `done`.

- [ ] **Step 1: Tests en rojo**, uno por función, con los casos del spec: `pct` de una `continuous` es `null`; 2 done + 1 dark + 1 cancelled → 67; `attention` ordena por `since`; `nextTasks` pone primero la que espera; `barRange` de una sin tareas va de hoy a hoy + 28 con `ghost`; una con `targetDate` posterior trae `target`; `timelineGroups` deja una iniciativa de objetivo archivado en «Sin objetivo» y omite las ideas con filtro de frente; `frontLabel` de un frente fuera de la lista da `known: false`; un hito `planned` de ayer da `overdue`; `suggestClose` de un proyecto en `later` sin tareas abiertas da `true` y de una `continuous` da `false`.
- [ ] **Step 2:** `npm test -- test/web-roadmap.test.ts` → FAIL.
- [ ] **Step 3:** Implementar, y sumar `roadmap` a la regex de `/web/(…)\.js` en `server.ts`.
- [ ] **Step 4:** Correr → PASS.
- [ ] **Step 5:** Commit `Roadmap: lo que decide qué mostrar en el tablero`.

### Task 9: Pestaña «Roadmap» del tablero (lectura)

**Files:**
- Modify: `src/board.html`, `src/web/board.js` (`SIDE_BY_VIEW` y lo que haga falta para la vista nueva)
- Test: `test/board-html.test.ts` (ya chequea la sintaxis del módulo), `test/web-board.test.ts` si cambia `SIDE_BY_VIEW`

**Interfaces:** consume `/api/roadmap` y `src/web/roadmap.js`. Toma el estilo de la maqueta v3 (`docs/superpowers/specs/2026-12-03-roadmap-maqueta/maqueta-v3.tpl.html`) y de la guía (las reglas visuales que aprobó César: panel de atención con pestañas y 3 filas, línea de tiempo con escala y zoom, grupos por objetivo plegables, círculos vacíos, «+N planeadas sin fecha», barras punteadas, ideas rayadas, tarjetas con próximas tareas y «sin arrancar»).

- Botón `data-v="roadmap"` en `#viewSeg` con su ícono y `VIEW_TITLES.roadmap = "Roadmap"`.
- Cargador perezoso como `loadSchedules`: `const rm = {data, key, at, loading}`, `loadRoadmap(force)` pide `/api/roadmap?workspace=${state.ws}` con caché de 30 s por workspace y vuelve a dibujar si la vista sigue activa. Toda escritura (Task 10) llama `loadRoadmap(true)`.
- Pestañas por producto del workspace (la elegida en `localStorage "vkb:rm-product"`); sin productos, un estado vacío con «Crear producto».
- De arriba abajo: panel de atención, selector de vista (Objetivos · Línea de tiempo · Ahora/Próximo/Después, guardado en `localStorage "vkb:rm-view"`), filtro por frente (si el producto tiene) y, plegado, por tipo, la vista, sección plegada de cerradas, y el panel lateral de la iniciativa en `#drawer` (tareas, sesiones, hitos, historial de la métrica).
- Escala de la línea de tiempo: Semanas 14 px/día, Meses 6,4, Trimestres 2,6; ⌘/Ctrl + rueda con `passive: false`, anclado a la fecha bajo el cursor; «Hoy» centra hoy. Rango: desde la tarea más vieja visible hasta el hito, fecha objetivo o meta de objetivo más lejanos, más 14 días.

- [ ] **Step 1:** Implementar la vista leyendo de un producto cargado por la API (en local: levantar el centro con un `VK_BRIDGE_HUB_DIR` temporal y crear un producto, un objetivo, tres iniciativas, tareas en cada estado, un hito y una idea con `curl` a `/api/roadmap` desde 127.0.0.1 con el header `tailscale-user-login`).
- [ ] **Step 2:** `npm test` → PASS (incluye `board-html.test.ts`).
- [ ] **Step 3:** Verificación en navegador: captura de las tres vistas en claro y oscuro, con el panel de atención en las tres pestañas, un grupo plegado y zoom en Semanas. Mirar superposiciones de etiquetas de hitos y metas.
- [ ] **Step 4:** Commit `Roadmap: pestaña del tablero (lectura)`.

### Task 10: Edición desde el tablero

**Files:**
- Modify: `src/board.html`
- Test: `test/web-roadmap.test.ts` (solo si una decisión nueva sale del `.html`)

**Interfaces:** cada acción es un `post("/api/roadmap", {op, …})` y después `loadRoadmap(true)`; un `{ok:false, reason}` se muestra en un aviso con el `reason`.

- Crear producto en el workspace actual; editar sus frentes (sumar con «+ Frente», archivar desde el menú del filtro) y sus proyectos de vk (los nombres de proyecto de las tarjetas, que deciden a qué bandeja va cada sesión).
- Crear y editar objetivo; sumar idea; «Pasar a iniciativa».
- Crear iniciativa; en el panel: renombrar, descripción, frente, objetivo, tipo (proyecto/continua), fecha objetivo, «espera a», «bloqueada por», cargar valor de la métrica; mover de horizonte con menú y arrastrando entre columnas de Ahora · Próximo · Después (arrastre nativo de HTML, sin librería); archivar.
- Tarea: crear manual; cambiar estado (incluido «En main, apagado»), tipo, iniciativa, frente, nota, «espera a», «bloqueada por», fecha objetivo; archivar. Un candado chico al lado de lo bloqueado, con «Desbloquear».
- Hitos: crear y editar desde el panel de la iniciativa y desde la cabecera de la línea de tiempo.
- Sesiones: enlazar y desenlazar en el panel de la iniciativa; selector «Iniciativa» en el panel de la sesión (el `#drawer` de las tarjetas), que lista las iniciativas del producto de su proyecto.
- Bandeja «sin asignar»: elegir varias tareas o sesiones con casillas y asignarlas a una iniciativa de una vez (`task.update` por tarea y un solo `session.link`).

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** `npm test` → PASS.
- [ ] **Step 3:** Verificación en navegador, como usuario: crear un producto con dos frentes, un objetivo con fecha y una idea, pasarla a iniciativa, cargarle tres tareas (una `todo` con fecha, una `dark`, una que espera a César), ver que aparecen en el panel de atención, en el círculo vacío y en «Listo para prender», arrastrar la iniciativa a «Ahora», enlazar una sesión desde su tarjeta y ver que sale de la bandeja. Recargar el centro y comprobar que todo sigue (persistencia). Capturas.
- [ ] **Step 4:** Commit `Roadmap: edición desde el tablero`.

### Task 11: Documentación

**Files:**
- Modify: `README.md` (sección del roadmap: qué es, dónde se guarda `hub-roadmap.json`, las rutas y que el comando llega en la parte 2)

- [ ] **Step 1:** Escribir.
- [ ] **Step 2:** `npm test` → PASS.
- [ ] **Step 3:** Commit `Roadmap: documentación de la parte 1`.
