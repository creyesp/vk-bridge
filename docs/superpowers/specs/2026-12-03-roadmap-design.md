# Roadmap en vk: una sola fuente de verdad

## Por qué

César quiere ver, por producto, qué se hizo, qué está en curso y qué sigue, conectado con las tareas y con las sesiones de Claude que trabajaron en cada cosa. Hoy eso vive en dos maquetas HTML que se arman a mano: Wild Fi sale de Notion más las sesiones de vk, y Plauz de los `roadmap.json` que mantienen sus dos coordinadores en ramas del Linux. Cada una tiene su formato y se desactualiza apenas se genera.

Y quiere usarlo para **decidir qué sigue**. Para eso, además de mirar atrás, el roadmap tiene que mostrar qué está trabado, quién lo destraba, qué fechas vienen y si el producto está despegando.

**Lo que se decidió con César (2026-12-03):**
- El roadmap es **único** y vive **en vk**, en el almacén del centro, no en archivos sueltos ni en Notion.
- vk es la fuente de verdad, y se **nutre de varias partes** (sesiones de vk, PRs de GitHub, Notion en Wild Fi, personas y coordinadores) por **un solo camino**.
- Se **edita desde el tablero** y también desde las sesiones.
- El MCP remoto (para ChatGPT por voz) queda **en pausa**; cuando vuelva, usa la misma API.
- Orden: centro y tablero editable → comando y skill → importar Plauz → fuente GitHub → fuente Notion.

**Feedback de los coordinadores de Plauz (desarrollo y lanzamiento, 2026-12-03), sumado con el OK de César:**
- «Espera a» por tarea e iniciativa, y una vista de lo que espera a César arriba de todo. Los dos lo marcaron como lo más útil.
- Hitos con fecha y «bloqueada por» (sin grafo completo). El ejemplo que manda: el cobro tiene que estar antes de que termine la prueba gratis de las primeras cuentas.
- El % de avance engaña: iniciativas continuas sin %, y las próximas tareas en la tarjeta.
- Una métrica por iniciativa, para medir si el producto despega y no solo PRs cerrados.
- Plauz es **un solo producto con dos frentes**, no dos productos.
- Los PRs entran en la iniciativa de la sesión que los abrió.
- «En main, apagado» como estado propio: mergeado pero sin que ningún usuario lo vea.
- Los ids `local_…` se resuelven aunque el comando corra en el Linux.
- El comando falla a la vista, y la transición deja los `roadmap.json` en paralelo hasta verificar la importación.

**Comentarios de César sobre la maqueta (2026-12-03):**
- **Objetivos** por encima de las iniciativas: agrupan iniciativas y tienen fecha objetivo o son siempre activos. Desde el objetivo se arma el plan: primero ideas, y de una idea salen iniciativas y tareas.
- Los frentes no son fijos: hoy Plauz tiene dos coordinadores, pero puede tener más.
- Lo que espera a César tiene que seguir entrando en la pantalla aunque sean muchas cosas.

## Objetivos

- Ver el roadmap de cada producto dentro del tablero: línea de tiempo por iniciativa, con hitos y lo que viene, y vista Ahora · Próximo · Después.
- Ver primero **lo que espera a César** y **lo que está listo para prender**.
- Editarlo desde el tablero: productos, frentes, iniciativas, tareas, hitos, métricas y qué sesiones van con cada iniciativa.
- Que una sesión de Claude lo lea y lo escriba con un comando, y sepa que existe por una skill.
- Que GitHub y Notion lo alimenten solos, sin duplicar tareas.

## No-objetivos

- El MCP (local o remoto). Se diseña la API para que después lo sume sin cambios.
- Escribir de vuelta a Notion o a GitHub. La sincronización es de entrada.
- Un grafo de dependencias con camino crítico calculado, y estimaciones de esfuerzo. Alcanza con «bloqueada por» y fechas objetivo.
- Traer métricas solas de otros sistemas (Search Console, la base de Plauz). Las carga una persona o una sesión.

## Anti-objetivos

- Dos fuentes de verdad: si una tarea vino de Notion o de GitHub, vk guarda su copia y su referencia, y la sincronización la actualiza; no hay un segundo roadmap en un archivo.
- Que una fuente pise lo que una persona decidió: la iniciativa de una tarea, el horizonte de una iniciativa, «espera a», fechas, notas y los textos editados a mano no los cambia ninguna sincronización.
- Que el % de avance diga «casi terminado» de algo que nadie ve o que no termina nunca.

## Enfoques considerados

- **A. En el almacén del centro (elegido).** Un archivo más del centro (`hub-roadmap.json`), con la misma escritura atómica y permisos 600 que `hub-state.json`. Mismo backup y despliegue que el resto; el volumen (cientos de iniciativas, miles de tareas) entra holgado.
- **B. SQLite (`node:sqlite`).** Base de verdad con índices, pero dejaría dos formas de guardar en el centro. Tiene sentido solo si todo vk migra.
- Para el acceso de las sesiones se eligió **comando + skill** ahora y MCP después sobre la misma API; un MCP local ahora sumaba un proceso más sin ganancia para lo que piden los coordinadores.
- Para Plauz se consideró mantener dos productos (uno por coordinador) y repartir los PRs por regla. Se descartó: comparten repo y salida al mercado, y César necesita verlos juntos para decidir. Queda **un producto con frentes**.

## Modelo

Todo con ids estables generados por el centro (`[A-Za-z0-9]{1,40}`, como carpetas y workspaces). Fechas ISO (día `YYYY-MM-DD` para fechas objetivo e hitos).

- **Objetivo** `{ id, productId, name, desc, targetDate|null, archived, ideas: {id, text, createdAt}[] }`. Sin `targetDate` es «siempre activo». Agrupa iniciativas (cada iniciativa en a lo sumo un objetivo). Una idea se convierte en iniciativa con `objective.promoteIdea`, que la saca de la lista y crea la iniciativa en `later` dentro del objetivo.
- **Producto** `{ id, name, workspace, projects: string[], fronts: string[], color, archived, sources: Source[] }`. Pertenece a un workspace de vk; un workspace puede tener varios (Wild Fi: WF OS, GEO, Data Lake…). `projects` son los nombres de proyecto de vk (los mismos de las tarjetas) cuyas sesiones son del producto; se editan en el tablero. `fronts` son los frentes del producto (Plauz: `desarrollo`, `lanzamiento`), editables: se suman o archivan cuando cambia quién coordina; vacío si no hay.
- **Iniciativa** `{ id, productId, objectiveId|null, front|null, name, desc, horizon: "now"|"next"|"later"|"done", kind: "project"|"continuous", order, metric|null, waitingOn|null, blockedBy: string[], targetDate|null, sessions: {machine, sessionId}[], archived, createdAt, updatedAt }`.
  - Una sesión va en **una sola** iniciativa: linkearla a otra la saca de la anterior.
  - `continuous`: contenido, vigilancia, informe semanal. No muestra %; muestra lo último hecho y lo próximo.
  - `metric`: `{ name, value, at, note? }` (ej. «salas con 3+ participantes por semana: 14, 2026-12-03»). Se guarda el historial de valores (`metricHistory`, los últimos 50) para ver la tendencia.
  - `ref|null`: clave externa para reimportar sin duplicar (`manual:<frente>/<slug>`), única por producto, como el `source.ref` de las tareas. *(Decisión del implementador, por la revisión.)*
  - La barra de la línea de tiempo va de la tarea más vieja (`createdAt`) a la última cerrada, o a hoy si sigue abierta; si hay `targetDate`, se extiende punteada hasta ahí.
  - Una iniciativa sin tareas abiertas no puede quedar en `now`/`next`/`later` sin aviso: el tablero sugiere pasarla a `done` y mover lo suelto a otra.
- **Tarea** `{ id, productId, initiativeId|null, front|null, title, status, type|null, note|null, waitingOn|null, blockedBy: string[], targetDate|null, createdAt, closedAt|null, source: {kind: "manual"|"github"|"notion", ref?, url?}, locked: string[], archived, updatedAt }`.
  - `status`: `todo` · `doing` · `review` · `hold` · `dark` · `done` · `cancelled`. `dark` = «En main, apagado»: el trabajo está hecho y mergeado pero ningún usuario lo ve (bandera apagada, falta publicar). No cuenta como hecha en el %; aparece en «Listo para prender».
  - `type`: `feature` · `improvement` · `fix` · `refactor` · `chore` · `docs`.
  - `note`: una línea de contexto (≤ 200 caracteres), ej. «En revisión de OpenAI desde el 3-dic».
  - `source.ref` es la clave de la sincronización y del upsert: `github:owner/repo#123`, `notion:<page-id>`, o `manual:<id-propio>` para lo que carga una sesión con sus propios ids (`manual:p-guia-conectores`). Única por producto.
  - `locked`: los campos que una persona editó a mano (`title`, `status`, `type`, `initiativeId`, `front`, `waitingOn`, `targetDate`, `note`…); una sincronización no los toca. El estado también: un `dark` o un `hold` puesto a mano no lo pisa el PR. Se desbloquea cuando la fuente llega a un estado final distinto (`cancelled`), o a mano. *(Decisión del implementador.)*
  - `createdAt` y `closedAt` los puede mandar la fuente o el upsert (fecha de origen); si faltan, los pone el centro.
- **«Espera a»** `waitingOn = { who, since }`, con `who` uno de `person:<nombre>` (ej. `person:cesar`), `external:<quién>` (OpenAI, Microsoft Partner Center…) o `front:<frente>`. Lo que espera a otra tarea va en `blockedBy` (ids de tarea o de iniciativa), no en `waitingOn`.
- **Hito** `{ id, productId, initiativeId|null, name, date, status: "planned"|"done"|"missed", waitingOn|null, note|null }`. Se dibuja como línea vertical en la línea de tiempo. Un hito `planned` con fecha pasada se ve como vencido.
- **Fuente** `{ kind: "github", repo, machine, frontRules? }` o `{ kind: "notion", product: "<nombre en Notion>" }`, configurada por producto. `frontRules`: lista ordenada de `{ match: "branch"|"title"|"label", pattern, front }` para decidir el frente de un PR que no sale de una sesión enlazada.

Sin iniciativa = bandeja «sin asignar» del producto. Entran las tareas sin iniciativa y las sesiones sin iniciativa, no archivadas y con actividad en las últimas 4 semanas. *(Decisión del implementador.)* Una sesión sin iniciativa se ve en la bandeja del producto cuyo `projects` incluye su proyecto; si ninguno la incluye, en la bandeja del primer producto de su workspace.

**Una fuente automática por producto.** Un producto se alimenta de GitHub **o** de Notion, no de las dos, para que el mismo trabajo no entre dos veces (un PR y su card tienen refs distintos). Wild Fi va con Notion; Plauz con GitHub. Unir un PR con su card queda para después.

## Ids de sesión

Las sesiones de la app de escritorio tienen un id `local_…`, y el índice que lo traduce al id de Claude Code (`cliSessionId`) vive en la Mac, en `~/Library/Application Support/Claude*/claude-code-sessions/*/*/local_*.json`, aunque la sesión corra en el Linux. Por eso:

- El agente de la Mac lee ese índice y le manda al centro solo el mapa `local_… → {machine, cliSessionId}` (sin títulos ni contenido) cuando cambia.
- El centro resuelve los `local_…` en toda operación que reciba una sesión, venga de donde venga. Un comando en el Linux puede decir `link-session <iniciativa> local_7048e582…` y funciona.
- También acepta el id de Claude Code directo, y `--session actual` (ver Comando).
- Un `local_…` que el centro no conoce devuelve error con el id, nunca se guarda a ciegas.
- La máquina de vk no sale del índice de la Mac (que solo dice el host SSH): el centro busca el `cliSessionId` entre las sesiones que cada agente ya le reporta y toma esa máquina. Si ninguna la tiene todavía, el `local_…` queda resuelto a medias y se completa cuando aparece. *(Decisión del implementador.)*

## API

Una sola capa de operaciones (`roadmapOps`) con validación, usada por las dos puertas:

- **Tablero** (usuario de Tailscale de la lista, como el resto de `/api`): `GET /api/roadmap?workspace=` devuelve productos, iniciativas, tareas, hitos y la bandeja; `POST /api/roadmap` con `{ op, ...args }`.
- **Máquinas** (token de máquina, como `/agent/*`): `GET /agent/roadmap`, `POST /agent/roadmap` con la misma forma, y `POST /agent/session-index` para el mapa de ids de la Mac.

Operaciones: `product.create|update|archive`, `initiative.create|update|move|archive|setMetric`, `task.create|update|archive`, `task.upsert` (lote, por `source.ref`; respeta `locked`), `initiative.upsert` (lote, por `ref`; respeta lo editado a mano), `milestone.create|update|archive`, `objective.create|update|archive|addIdea|promoteIdea`, `session.link|unlink`. Cada escritura deja `updatedBy` (`board:<usuario>` o `machine:<nombre>`).

## Comando y skill

- **La sesión actual** (`--session actual`): el comando sube por sus procesos padre hasta el proceso de Claude Code, y el agente, que ya relaciona cada proceso de Claude con su sesión (`detect.ts`), devuelve el id. Si no lo encuentra, el comando pide `--session <id>`.
- `vk-bridge roadmap <subcomando>`:
  - Lectura: `list [--workspace]`, `show <producto|iniciativa> [--status …] [--initiative …] [--front …] [--waiting-on …] [--json]`, `waiting [--who person:cesar]` (lo que espera a alguien, de todos los productos).
  - Iniciativas: `add-initiative [--front] [--continuous]`, `move <iniciativa> now|next|later|done`, `set-metric <iniciativa> <nombre> <valor> [--note]`.
  - Tareas: `add-task`, `set-task <tarea> [--status] [--type] [--note] [--waiting-on <who>|none] [--blocked-by <id…>] [--target-date YYYY-MM-DD|none] [--front]`, `assign <tarea…> <iniciativa>`.
  - Hitos: `add-milestone <producto> <nombre> <fecha> [--initiative] [--waiting-on]`, `set-milestone`.
  - Sesiones: `link-session <iniciativa> <local_…|id|--session actual>…` (varias a la vez).
  - Lote: `upsert --json` (stdin), idempotente: iniciativas por `ref` y tareas por `source.ref`, incluidos los `manual:<id>`. Acepta fechas de origen. `upsert --from notion` recibe las filas de Notion tal como las da el MCP y hace el mapeo de estado, tipo y producto en código con tests.
- Habla con el agente local (`POST /roadmap` en 127.0.0.1, sin Origin, como los hooks), que reenvía al centro con el token de la máquina. Salida legible por defecto, `--json` para agentes.
- **Falla a la vista:** si el agente local o el centro no responden, o la operación es rechazada, sale con código distinto de 0 y un mensaje en stderr. Nunca da por escrita una operación que no llegó.
- Skill `roadmap` en el plugin `vk-bridge-hooks`: qué es el roadmap, consultarlo antes de arrancar un frente, anotar la sesión en su iniciativa, cargar lo planeado, marcar «espera a» cuando algo queda trabado y actualizar la métrica en cada ronda.

## Tablero

Pestaña «Roadmap» en la barra lateral, por workspace (lo sigue al cambiarlo), con pestañas por producto. Reutiliza la maqueta v3 (la plantilla, sin datos, en [`2026-12-03-roadmap-maqueta/maqueta-v3.tpl.html`](2026-12-03-roadmap-maqueta/maqueta-v3.tpl.html)).

Lo que se ve, de arriba abajo:
- **Panel de atención**, uno solo, con pestañas y contador: «Espera a César» (`waitingOn = person:cesar`), «Listo para prender» (tareas `dark`) y «Espera a terceros» (`external:`). Muestra 3 filas de una línea, lo más viejo primero; «Ver todas» abre el resto en el panel lateral, agrupado por iniciativa; se pliega a una línea con los contadores. Ocupa lo mismo con 3 o con 30.
- **Vista Objetivos**: cada objetivo con su fecha o «siempre activo», su avance, sus iniciativas y sus ideas, con «Pasar a iniciativa».
- Filtro por frente (si el producto tiene) y, plegado, por tipo.
- **Línea de tiempo** con escala (Semanas · Meses · Trimestres, y «Hoy») y zoom continuo con ⌘/Ctrl + rueda o pellizco, anclado a la fecha bajo el cursor, que llega hacia adelante hasta el hito o la fecha objetivo más lejanos. Hitos como líneas verticales con nombre; fechas objetivo como marca al final de la barra. Las sesiones van en el panel, no bajo cada barra.
- **La línea de tiempo agrupa por objetivo.** Cada grupo abre con una franja plegable con el nombre, la meta (o «siempre activo»), los días que faltan y cuántas iniciativas e ideas tiene. Si el objetivo tiene fecha, se marca en la línea de tiempo con una línea vertical a lo alto del grupo. Debajo van sus iniciativas y al final sus ideas. Lo que no cuelga de ningún objetivo va en «Sin objetivo», al final. El color de la barra sigue siendo el frente.
- **Lo planeado y lo que todavía es idea** también se dibuja:
  - en la línea de tiempo, una tarea `todo` con `targetDate` es un círculo vacío en esa fecha, y las `todo` sin fecha se cuentan al final de la barra («+N planeadas sin fecha»);
  - una iniciativa sin ninguna tarea empezada (todas `todo`, o sin tareas, como la que sale de una idea) es una barra punteada que va de hoy a su última fecha objetivo, o 4 semanas si no tiene;
  - al final de cada objetivo van sus ideas, con una fila rayada por idea desde hoy hasta la fecha de su objetivo (desvanecida si es siempre activo) y «Pasar a iniciativa»;
  - en Ahora · Próximo · Después, cada tarjeta dice cuántas tareas siguen sin arrancar, y al final de Después va una tarjeta con las ideas.
- **Vista Ahora · Próximo · Después**: cada tarjeta muestra las próximas 1 a 3 tareas abiertas (con «espera a» si tienen), la métrica con su último valor y el % solo en iniciativas `project`. El % es hechas / todas menos las canceladas: `doing`, `review`, `hold`, `todo` y `dark` cuentan en el total pero no suman. Por eso depende de cargar lo planeado, y la tarjeta pone las próximas tareas y las sin arrancar por encima del %. Una `continuous` muestra lo último hecho en lugar del %.
- Sección plegada de cerradas y panel lateral de la iniciativa (tareas, sesiones, hitos, historial de la métrica).

Edición en el tablero:
- Crear producto (en el workspace actual), frentes e iniciativa; renombrar y editar descripción en el panel.
- Mover una iniciativa de horizonte (menú en el panel y arrastre en la vista Ahora · Próximo · Después).
- Crear tarea manual; cambiar estado, tipo, iniciativa, frente, nota, «espera a», «bloqueada por» y fecha objetivo; archivar.
- Crear y editar hitos; cargar el valor de la métrica.
- Asignar sesiones a una iniciativa (en el panel de la iniciativa, y un selector «Iniciativa» en el panel de la sesión).
- Desde la bandeja «sin asignar», asignar tareas y sesiones de a varias.

Lo que decide qué mostrar (agrupar, filtrar, «esperando a», «listo para prender», %, próximas tareas, rango de la línea de tiempo, bandeja) va en `src/web/roadmap.js` con tests; `board.html` solo dibuja.

## Fuentes

- **GitHub:** el agente de la máquina indicada en la fuente corre `gh pr list --state all` del repo cada 10 minutos y hace `task.upsert`.
  - Estado: borrador → `doing`; abierto y listo para revisión → `review`; mergeado → `done` (`closedAt` = merge); cerrado sin merge → `cancelled`. Pasar de `done` a `dark` es manual.
  - Tipo inferido del título (prefijo convencional si existe).
  - **Iniciativa:** si la rama del PR (`headRefName`) es la rama de la carpeta de una sesión de esa máquina que está enlazada a una iniciativa, el PR entra en esa iniciativa y su frente. Si no, el frente sale de `frontRules` y el PR queda en la bandeja.
- **Notion (Wild Fi):** una tarea programada de la app en la Mac lee la base «Tarea» con el MCP de Notion y se las pasa a `vk-bridge roadmap upsert --from notion`, que mapea Status (`Done`, `Done-AI` → `done`; `In progress` → `doing`; `Validation` → `review`; `On hold` → `hold`; `Not started` → `todo`) y Tipo. Producto por la propiedad Producto de Notion. Una card nueva va a la bandeja de su producto. El entregable incluye el prompt de la tarea programada (en `docs/`), que solo lee y pasa las filas; la lógica está en el comando. *(Decisión del implementador.)*

## Importación inicial

El repo es público: los datos de la importación (nombres de tareas y de clientes) **no se commitean**. El importador es un comando (`vk-bridge roadmap upsert --json`) y los JSON se arman fuera del repo.

- **Plauz:** un producto «Plauz» del workspace Plauz, con frentes `desarrollo` y `lanzamiento`, armado con los dos `roadmap.json` de los coordinadores, en el Linux del usuario de Plauz: `~/repos/creyesp/pulso-wt/coordinacion/docs/coordinacion/roadmap.json` (desarrollo) y `~/repos/creyesp/pulso-wt/crecimiento/docs/crecimiento/roadmap.json` (lanzamiento). Forma: `{product, owner, updated, initiatives:[{name, desc, hz, tasks:[{id, n, s, t, c, e}], sessions:["local_…"]}]}`, con los valores de estado y tipo de Notion (`Done`, `In progress`, `Validation`, `On hold`, `Not started`; `Feature`, `Mejora`, `Fix`…).
  - Se puede importar varias veces mientras dura la transición: cada iniciativa lleva `ref` `manual:<frente>/<slug del nombre>` y cada tarea su `source.ref`, así reimportar actualiza en lugar de duplicar.
  - De cada tarea del `roadmap.json`: `n` es el título, `s` el estado, `t` el tipo, `c` la fecha de creación y `e` la de cierre (vacía si sigue abierta); van como fechas de origen.
  - Las tareas que tienen PR entran con `github:creyesp/pulso#N`, así la fuente GitHub las encuentra; las demás con `manual:<id del coordinador>`.
  - Si las dos iniciativas cubren lo mismo (ej. los conectores de desarrollo y la distribución de lanzamiento), se importan separadas y se proponen para unir en el tablero; no se unen solas.
- **Transición:** los coordinadores siguen escribiendo su `roadmap.json` hasta que la importación se verifica en el tablero (mismas cantidades de tareas por frente e iniciativa, y las sesiones de cada una). Recién ahí se les pide pasar al comando y se borran los archivos.
- **Wild Fi:** las iniciativas de la maqueta v3 (12 de WF OS, más GEO, Data Lake, ONE, Optimizer, WFO) con sus tareas de Notion como `source.ref` `notion:<id>`, para que la fuente Notion las encuentre y no las duplique. Sin frentes. Los datos se rearman desde Notion y las sesiones de vk con los scripts de la maqueta, fuera del repo; no hay un archivo listo.

## Restricciones

- Sin dependencias nuevas en el centro. TypeScript con Node 24, `node --test`, TDD.
- Ningún secreto en el roadmap ni en los logs. El comando local solo acepta 127.0.0.1 sin Origin. El mapa de ids de la Mac lleva solo ids.
- Textos de la interfaz en español rioplatense, como el resto del tablero.

## Lo que queda al implementador

Nombres internos, la forma exacta de las respuestas, cómo se ordena dentro de cada horizonte, el diseño fino del panel, de los hitos y de las vistas de arriba, y el formato de salida del comando.
