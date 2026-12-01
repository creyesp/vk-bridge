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
