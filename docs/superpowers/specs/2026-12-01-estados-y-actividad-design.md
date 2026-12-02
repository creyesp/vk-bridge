# Estados manuales y vista de actividad — diseño corto

Fecha: 2026-12-01. Pedido de César: distinguir lo que espera su atención de lo que espera a otra persona, y marcar una tarea como terminada aunque la sesión siga abierta («puede estar cerrado el PR pero no terminada la tarea»). Después, una vista en el tiempo para tener una idea del rendimiento del trabajo.

## Estados manuales

- **Dos estados, en una lista fija:**
  - **«Esperando a otros»:** la sesión espera a otra persona, por ejemplo el feedback de alguien. Tiene columna propia entre «Te toca» y «Terminadas».
  - **«Terminada por mí»:** la tarea está resuelta, se haya cerrado o no la sesión. Va a «Terminadas».
- **Se pone a mano** desde el panel de la sesión, con una nota opcional de hasta 200 caracteres. La tarjeta muestra el estado y la nota.
- **Lo guarda el centro** en `hub-state.json`, por máquina y sesión. Se cambia con `POST /api/sessions/:m/:s/manual {state, note}`; `state: null` lo saca.
- **Se saca solo** cuando la sesión vuelve a trabajar después de marcarlo: llega una foto con estado «In progress» y actividad posterior a la marca. Mandarle un mensaje desde el tablero hace eso mismo.
- **Un pedido de permiso pendiente** gana: la tarjeta vuelve a «Te toca».
- **«Terminadas» muestra 24 h**, igual que hoy: para «Terminada por mí» cuenta desde la marca.
- **El momento de «Terminada por mí» queda registrado aparte** (`finishedAt`) y no se borra aunque la sesión vuelva a trabajar: es lo que cuenta la vista de actividad.

## Vista «Actividad»

- **Botón «Actividad»** al lado de Tablero y Lista. Muestra los últimos 30 días, en la zona horaria del navegador.
- **Por día:**
  - **arrancadas:** sesiones creadas ese día;
  - **trabajadas:** sesiones con algún mensaje o acción ese día;
  - **terminadas:** sesiones marcadas «Terminada por mí» ese día;
  - **horas activas:** la suma de los turnos de Claude, desde un mensaje tuyo hasta la última acción antes del siguiente. Cada turno cuenta en el día en que arrancó, con el color de su proyecto.
- **Totales del período** (sesiones con actividad en el rango):
  - duración típica (mediana), de punta a punta y en tiempo activo;
  - mensajes tuyos por sesión (mediana);
  - totales de arrancadas, terminadas y horas activas.
- **Filtros:** los mismos de proyecto y máquina del tablero.
- **Cálculo:** lo hace el centro con `GET /api/activity?days=30&tz=<IANA>&project=&machine=`, a partir de las sesiones (archivadas incluidas) y de las conversaciones que ya guarda. El resumen de cada conversación se guarda en memoria mientras no cambie su total de entradas.

## Límites

- **Los permisos pedidos no se cuentan:** la conversación no los registra.
- **Las sesiones sin conversación en el centro** (Codex, o viejas) solo cuentan como arrancadas o terminadas.
- **Las horas activas son tiempo del agente,** no tiempo tuyo.

## Sumado después, en la misma tanda

Pedidos de César mientras se construía lo de arriba:

- **Coordinadora:** una marca que pone la persona (`coordinator` en el centro). La tarjeta lo dice y cuenta sus hijas por estado. El panel se abre ancho, con las descendientes de la misma máquina al lado de la conversación.
- **Archivadas:** `GET /api/board?archived=1` devuelve solo lo archivado, sin límite de fecha. `POST …/unarchive` lo devuelve al tablero.
- **Explorar carpetas** al crear una sesión: el centro le manda a la máquina `list-dirs`. La máquina responde solo dentro de su home (con `realpath`, sin ocultas ni atajos que salgan del home) y marca los repos. El resultado de un comando ahora puede traer `data`.
- **El detalle de la app en la conversación:** los bloques dicen «Ejecutó 3 comandos, leyó un archivo». La lista de tareas (`update_plan` o `TodoWrite`, más `wrap_up` que la cierra) se arma con el último estado y se muestra debajo del último mensaje.

## Sumado el 2026-12-02

- **Tokens y costo en la actividad.** La máquina cuenta el uso de cada respuesta del modelo (una vez por id de mensaje, porque Claude Code repite el uso en cada bloque) desde el JSONL de la sesión y de `subagents/*.jsonl`, por hora y modelo, y manda el total con `POST /agent/usage`. El centro lo guarda en `<sesión>.usage.json` y la actividad suma tokens y costo por día, proyecto y modelo. El costo es a precio de lista de la API (escritura de caché a 1,25× la entrada en 5 min y 2× en 1 h; la lectura con el precio de cada modelo); con la suscripción no se paga.
- **Vista «Coordinadoras».** Cada coordinadora con sus descendientes de la misma máquina, repartidas por columna.
- **Prioridad y orden.** Alta, Media o Baja, la pone la persona (`POST /api/sessions/:m/:s/priority`) y la guarda el centro como el estado manual. El orden dentro de cada columna se elige en el tablero: prioridad, más reciente, más vieja o proyecto. No hay orden a mano por arrastre: arrastrar sigue moviendo entre columnas.
- **Una respuesta cuenta una sola vez por máquina.** Las sesiones hijas arrancan con el historial de la madre y repiten sus respuestas (en la Mac, 4.233 respuestas aparecían en más de una sesión). La máquina lee las sesiones de la más vieja a la más nueva y cada respuesta queda en la primera que la tuvo.
- **El cuadro de cierre de la app** (`wrap_up`) se muestra en el panel con su resumen, su pregunta y botones que le mandan la respuesta a la sesión.
- **Límites del costo:** no modela el modo rápido (2×) ni el precio de Haiku 5.5 pasados los 100K tokens de entrada.

## Sumado el 2026-12-02, segunda tanda

- **«+» por proyecto** en la barra lateral, con máquina y carpeta de la sesión más reciente del proyecto (`newSessionDefaults`).
- **Borradores** (`drafts` en `hub-state.json`): título, pedido, máquina, carpeta, modelo, permisos y, si es de una coordinadora, `parent`. El proyecto sale de la coordinadora o de la sesión más cercana en esa carpeta. `POST /api/drafts` crea o edita, `POST /api/drafts/:id/delete` descarta, `POST /api/drafts/:id/send {via: "new" | "coordinator"}` lo manda y lo deja registrado con la sesión que lo recibió.
- **Historial** (`GET /api/history`): los `recap` de cada `wrap_up` que guarda el centro, las sesiones marcadas «Terminada por mí» y los borradores mandados, por día. Lo pendiente se arma en el navegador con el tablero (`pendingGroups`).
- **Sesiones sin hooks:** el agente mira los procesos de Claude Code cada 15 s y suma las sesiones que no conoce, con la etiqueta «sin hooks».

## Workspaces (2026-12-03)

- `workspaces` (con «Principal», id `main`), `accountWorkspace` (`<máquina>/<cuenta>` → workspace) y `projectWorkspace` (proyecto → workspace) en `hub-state.json`. Cada sesión va al workspace de su proyecto, si no al de su cuenta, si no al principal; la cuenta la manda la máquina (`account`: el nombre de la carpeta de configuración, sacado de la ruta del transcript, que no viaja).
- Rutas: `POST /api/workspaces` crea, `POST /api/workspaces/:id` renombra, `POST /api/accounts/workspace` asigna una cuenta, `POST /api/projects/:p/workspace` mueve un proyecto (null lo devuelve a su cuenta). Actividad e historial aceptan `workspace`.
- El tablero filtra todo por el workspace elegido y, con más de un workspace, pregunta por las cuentas sin asignar.
