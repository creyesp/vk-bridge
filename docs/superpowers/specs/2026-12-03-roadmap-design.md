# Roadmap en vk: una sola fuente de verdad

## Por qué

César quiere ver, por producto, qué se hizo, qué está en curso y qué sigue, conectado con las tareas y con las sesiones de Claude que trabajaron en cada cosa. Hoy eso vive en dos maquetas HTML que se arman a mano: Wild Fi sale de Notion más las sesiones de vk, y Plauz de los `roadmap.json` que mantienen sus dos coordinadores en ramas del Linux. Cada una tiene su formato y se desactualiza apenas se genera.

**Lo que se decidió con César (2026-12-03):**
- El roadmap es **único** y vive **en vk**, en el almacén del centro, no en archivos sueltos ni en Notion.
- vk es la fuente de verdad, y se **nutre de varias partes** (sesiones de vk, PRs de GitHub, Notion en Wild Fi, personas y coordinadores) por **un solo camino**.
- Se **edita desde el tablero** y también desde las sesiones.
- El MCP remoto (para ChatGPT por voz) queda **en pausa**; cuando vuelva, usa la misma API.
- Orden: centro y tablero editable → comando y skill → importar Plauz → fuente GitHub → fuente Notion.

## Objetivos

- Ver el roadmap de cada producto dentro del tablero: línea de tiempo por iniciativa y vista Ahora · Próximo · Después, con filtro por tipo, como la maqueta v3.
- Editarlo desde el tablero: productos, iniciativas, tareas y qué sesiones van con cada iniciativa.
- Que una sesión de Claude lo lea y lo escriba con un comando, y sepa que existe por una skill.
- Que GitHub y Notion lo alimenten solos, sin duplicar tareas.

## No-objetivos

- El MCP (local o remoto). Se diseña la API para que después lo sume sin cambios.
- Escribir de vuelta a Notion o a GitHub. La sincronización es de entrada.
- Dependencias entre iniciativas, estimaciones, fechas objetivo.

## Anti-objetivos

- Dos fuentes de verdad: si una tarea vino de Notion o de GitHub, vk guarda su copia y su referencia, y la sincronización la actualiza; no hay un segundo roadmap en un archivo.
- Que una fuente pise lo que una persona decidió: la iniciativa de una tarea, el horizonte de una iniciativa y los textos editados a mano no los cambia ninguna sincronización.

## Enfoques considerados

- **A. En el almacén del centro (elegido).** Un archivo más del centro (`hub-roadmap.json`), con la misma escritura atómica y permisos 600 que `hub-state.json`. Mismo backup y despliegue que el resto; el volumen (cientos de iniciativas, miles de tareas) entra holgado.
- **B. SQLite (`node:sqlite`).** Base de verdad con índices, pero dejaría dos formas de guardar en el centro. Tiene sentido solo si todo vk migra.
- Para el acceso de las sesiones se eligió **comando + skill** ahora y MCP después sobre la misma API; un MCP local ahora sumaba un proceso más sin ganancia para lo que piden los coordinadores.

## Modelo

Todo con ids estables generados por el centro (`[A-Za-z0-9]{1,40}`, como carpetas y workspaces). Fechas ISO.

- **Producto** `{ id, name, workspace, projects: string[], color, archived, sources: Source[] }`. Pertenece a un workspace de vk; un workspace puede tener varios (Wild Fi: WF OS, GEO, Data Lake…). `projects` son los nombres de proyecto de vk (los mismos de las tarjetas) cuyas sesiones son del producto; se editan en el tablero. *(Decisión del implementador, por la revisión: sin esto la bandeja no sabe a qué producto va una sesión.)*
- **Iniciativa** `{ id, productId, name, desc, horizon: "now"|"next"|"later"|"done", order, sessions: {machine, sessionId}[], archived, createdAt, updatedAt }`. Una sesión va en **una sola** iniciativa: linkearla a otra la saca de la anterior. *(Decisión del implementador.)*
- **Tarea** `{ id, productId, initiativeId|null, title, status, type|null, createdAt, closedAt|null, source: {kind: "manual"|"github"|"notion", ref?, url?}, locked: string[], archived, updatedAt }`.
  - `status`: `todo` · `doing` · `review` · `hold` · `done` · `cancelled`.
  - `type`: `feature` · `improvement` · `fix` · `refactor` · `chore` · `docs`.
  - `source.ref` es la clave de la sincronización: `github:owner/repo#123`, `notion:<page-id>`. Única por producto.
  - `locked`: los campos que una persona editó a mano (`title`, `type`, `initiativeId`…); una sincronización no los toca.
- **Fuente** `{ kind: "github", repo, machine }` o `{ kind: "notion", product: "<nombre en Notion>" }`, configurada por producto.

Sin iniciativa = bandeja «sin asignar» del producto. Una sesión sin iniciativa se ve en la bandeja del producto cuyo `projects` incluye su proyecto; si ninguno la incluye, en la bandeja del primer producto de su workspace.

**Una fuente automática por producto.** Un producto se alimenta de GitHub **o** de Notion, no de las dos, para que el mismo trabajo no entre dos veces (un PR y su card tienen refs distintos). Wild Fi va con Notion; Plauz con GitHub. Unir un PR con su card queda para después. *(Decisión del implementador.)*

## API

Una sola capa de operaciones (`roadmapOps`) con validación, usada por las dos puertas:

- **Tablero** (usuario de Tailscale de la lista, como el resto de `/api`): `GET /api/roadmap?workspace=` devuelve productos, iniciativas, tareas y la bandeja; `POST /api/roadmap` con `{ op, ...args }`.
- **Máquinas** (token de máquina, como `/agent/*`): `GET /agent/roadmap`, `POST /agent/roadmap` con la misma forma.

Operaciones: `product.create|update|archive`, `initiative.create|update|move|archive`, `task.create|update|archive`, `task.upsert` (lote, por `source.ref`; respeta `locked`), `session.link|unlink`. Cada escritura deja `updatedBy` (`board:<usuario>` o `machine:<nombre>`).

## Comando y skill

- **La sesión actual** (`--session actual`): el comando sube por sus procesos padre hasta el proceso de Claude Code, y el agente, que ya relaciona cada proceso de Claude con su sesión (`detect.ts`), devuelve el id. Si no lo encuentra, el comando pide `--session <id>`. *(Decisión del implementador.)*
- `vk-bridge roadmap <subcomando>`: `list [--workspace]`, `show <producto|iniciativa>`, `add-initiative`, `move <iniciativa> now|next|later|done`, `add-task`, `set-task`, `assign <tarea…> <iniciativa>`, `link-session <iniciativa> [--session actual]`, `upsert --json` (stdin). Habla con el agente local (`POST /roadmap` en 127.0.0.1, sin Origin, como los hooks), que reenvía al centro con el token de la máquina. Salida legible por defecto, `--json` para agentes.
- Skill `roadmap` en el plugin `vk-bridge-hooks`: qué es el roadmap, consultarlo antes de arrancar un frente, anotar la sesión en su iniciativa y cargar lo planeado. Los coordinadores dejan de usar `roadmap.json`.

## Tablero

Pestaña «Roadmap» en la barra lateral, por workspace (lo sigue al cambiarlo), con pestañas por producto. Reutiliza la maqueta v3 (la plantilla, sin datos, en [`2026-12-03-roadmap-maqueta/maqueta-v3.tpl.html`](2026-12-03-roadmap-maqueta/maqueta-v3.tpl.html); su `DATA` es `{today, zoom?, products:[{key, name, color, closeByIdle?, initiatives:[{id, name, desc, hz, tasks, sessions, live}], unassigned}]}`): línea de tiempo con zoom (Semanas · Meses · Trimestres), vista Ahora · Próximo · Después, filtro por tipo, sección plegada de cerradas, marcas de sesiones y panel lateral de la iniciativa.

Edición en el tablero:
- Crear producto (en el workspace actual) e iniciativa; renombrar y editar descripción en el panel.
- Mover una iniciativa de horizonte (menú en el panel y arrastre en la vista Ahora · Próximo · Después).
- Crear tarea manual; cambiar estado, tipo e iniciativa de una tarea; archivar.
- Asignar sesiones a una iniciativa (en el panel de la iniciativa, y un selector «Iniciativa» en el panel de la sesión).
- Desde la bandeja «sin asignar», asignar tareas y sesiones de a varias.

Lo que decide qué mostrar (agrupar, filtrar por tipo, cerrar por inactividad, rango de la barra, bandeja) va en `src/web/roadmap.js` con tests; `board.html` solo dibuja.

## Fuentes

- **GitHub:** el agente de la máquina indicada en la fuente corre `gh pr list --state all` del repo cada 10 minutos y hace `task.upsert`: abierto → `doing`, mergeado → `done` (`closedAt` = merge), cerrado sin merge → `cancelled`. Tipo inferido del título (prefijo convencional si existe); queda sin iniciativa hasta que alguien lo asigne.
- **Notion (Wild Fi):** una tarea programada de la app en la Mac lee la base «Tarea» con el MCP de Notion y escribe con `vk-bridge roadmap upsert`. Mapea Status (`Done`, `Done-AI` → `done`; `In progress` → `doing`; `Validation` → `review`; `On hold` → `hold`; `Not started` → `todo`) y Tipo. Producto por la propiedad Producto de Notion.

## Importación inicial

El repo es público: los datos de la importación (nombres de tareas y de clientes) **no se commitean**. El importador es un comando (`vk-bridge roadmap upsert --json`) y los JSON se arman fuera del repo.

- Plauz: los dos `roadmap.json` de los coordinadores (desarrollo y lanzamiento), en el Linux del usuario de Plauz: `~/repos/creyesp/pulso-wt/coordinacion/docs/coordinacion/roadmap.json` y `~/repos/creyesp/pulso-wt/crecimiento/docs/crecimiento/roadmap.json`. Forma: `{product, owner, updated, initiatives:[{name, desc, hz, tasks:[{id, n, s, t, c, e}], sessions:["local_…"]}]}`, con los valores de estado y tipo de Notion (`Done`, `In progress`, `Validation`, `On hold`, `Not started`; `Feature`, `Mejora`, `Fix`…). Los `local_…` son ids de la app de escritorio; el índice para traducirlos son los `local_*.json` de `~/Library/Application Support/Claude*/claude-code-sessions/` en la Mac (campo `cliSessionId`). Se importan como productos «PULSO · desarrollo» y «PULSO · lanzamiento» del workspace Plauz. Después se les pide a los coordinadores usar el comando y se borran los archivos.
- Wild Fi: las iniciativas de la maqueta v3 (12 de WF OS, más GEO, Data Lake, ONE, Optimizer, WFO) con sus tareas de Notion como `source.ref` `notion:<id>`, para que la fuente Notion las encuentre y no las duplique.

## Restricciones

- Sin dependencias nuevas en el centro. TypeScript con Node 24, `node --test`, TDD.
- Ningún secreto en el roadmap ni en los logs. El comando local solo acepta 127.0.0.1 sin Origin.
- Textos de la interfaz en español rioplatense, como el resto del tablero.

## Lo que queda al implementador

Nombres internos, la forma exacta de las respuestas, cómo se ordena dentro de cada horizonte, el diseño fino del panel y el formato de salida del comando.
