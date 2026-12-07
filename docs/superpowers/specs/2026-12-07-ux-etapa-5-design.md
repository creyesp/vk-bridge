# UX etapa 5: la conversación (el panel de la sesión)

Etapa 5 del plan de rediseño (Plan.txt). Sale de las maquetas `Laptop-Sesion-Claro`, `Monitor-Oscuro` y `Movil-Sesion-Claro`, y del «Permiso acoplado y composer» de `Sistema`.

## Qué cambia

**Cabecera de dos líneas.**
- Línea 1 (48 px): cerrar, el título en una línea con elipsis, el estado como chip con su ícono y las acciones como íconos: prioridad, esperando a otros, marcar terminada, ⋯ y pantalla completa.
- Línea 2: los datos en una línea. Proyecto con su cuadradito, máquina («desconectada» en rojo si no está), agente, origen, «sin hooks», programada, loop, rama, la nota de espera, la madre («↑ título») y «Lanzó N» (un menú con las hijas). A la derecha, hace cuánto.
- Las filas de botones de texto de antes (Marcar:, Prioridad:, Es coordinadora) salen. Iniciativa deja de ser un `<select>` nativo y pasa a un submenú.
- El ⋯ del panel tiene todo: primero lo de la sesión (prioridad, esperando, terminada, coordinadora, idea e iniciativa) y después el menú de siempre (fijar, renombrar, mover, archivar…).
- En un panel de menos de 520 px (celular, tablet) los íconos de acción se esconden y el chip queda solo con su ícono. Todo sigue en ⋯. Prioridad abre su propio menú en lugar de un submenú, que en el celular no tendría lugar al costado. Es una container query sobre `.drawer`.
- «Esperando a otros» pide la nota en un formulario chico del menú (`menuForm` con `kind: "waiting"`), ya no en una fila debajo del título.

**Lo que pide una decisión se acopla arriba del composer.**
- El permiso y la pregunta salen del final de la conversación y van en `.dock`, fuera del scroll, entre la conversación y el composer. El dock tiene `max-height: 45%` y su propio scroll, así una pregunta larga no empuja al composer fuera de la pantalla.
- Permiso: «Pide permiso para ejecutar» (o editar, escribir, usar X), «1 de N», la descripción, el comando y Aprobar (Y) / Rechazar (N). Aprobar usa el color de Decidir con la letra en `--bg`, que también se lee en oscuro.
- Pregunta: las opciones y «Responder».
- Si no se puede contestar desde acá (máquina desconectada o modo Presente), se acopla igual y dice por qué.
- En el celular, los botones miden 44 px, se reparten el ancho y no muestran las teclas.
- **Y y N** aprueban o rechazan el permiso de la sesión abierta. No se disparan:
  - con el foco en un campo, o con `typing`;
  - con un menú o un diálogo abiertos;
  - con ⌘, Ctrl o Alt;
  - con la tecla repetida;
  - si el pedido que se ve no es el actual;
  - con una respuesta en camino;
  - con un pedido que lleva menos de 600 ms a la vista (`DOCK_KEY_DELAY_MS`): con «1 de 3», una segunda Y no aprueba el pedido siguiente, que aparece bajo el dedo.

  La pregunta no tiene atajos.

**Barra en vivo.** Mientras la sesión trabaja, arriba del composer dice el paso en curso y cuánto lleva el turno. El paso en curso es la última acción sin resultado, por ejemplo «Ejecutando pnpm test · 3 min 10 s». Si no hay acción abierta dice «Pensando». Con la máquina desconectada no hay barra: no se sabe qué hace, y la línea de datos dice «desconectada».

**Detener: pendiente.** El centro no tiene cómo interrumpir una sesión. Las rutas son message, decide, answer, archive, etc., y el agente solo entiende message, list-dirs, create-session, decision y set-mode. Por eso no hay botón de detener: `liveStatus` devuelve `stop: false`. Agregarlo pide un comando nuevo en el agente (por ejemplo mandar Esc a tmux) y una ruta en el centro: queda para otra etapa.

**Lo acoplado se actualiza aunque estés escribiendo.**
- Antes, con el foco en el composer, el panel no se redibujaba, y un permiso nuevo no aparecía hasta salir del campo.
- Ahora `refresh` actualiza los datos igual. Lo que no redibuja mientras escribís es la vista: la deja pendiente y la redibuja apenas salís del campo.
- `updateDock` rearma el dock en su lugar, en cada sondeo y en cada refresco. El pedido se rearma solo si cambió (por la firma de `dockFor`), así no se pierden el foco ni las opciones marcadas. El tiempo de la barra en vivo corre aunque estés escribiendo.
- Con un menú abierto desde el panel, el panel no se redibuja: si no, el menú perdería su botón.

**Ventana de 60 mensajes.**
- Al abrir una sesión se leen todas las entradas y recién después se dibujan los últimos 60 mensajes (tuyos y del agente). Arriba va «Cargar anteriores · N mensajes más», que suma otros 60 sin mover lo que estabas leyendo.
- El corte cae justo después del último mensaje oculto, así el primero que se ve llega con sus pasos. Si un mensaje tuyo está a 10 mensajes o menos, arranca ahí para ver el turno entero; un turno largo (un pedido y 200 respuestas, lo común en una sesión de agente) se corta igual. Nunca separa una acción de su resultado: si un resultado de la ventana apunta a una acción de arriba, el corte sube hasta esa acción.
- La lista de tareas y el cuadro de cierre se calculan sobre toda la conversación, también sobre lo que no se dibuja.
- Lo que llega en vivo se agrega siempre.
- Los bloques de pasos llevan `content-visibility: auto` con `contain-intrinsic-size: auto 34px`: fuera de la vista no se dibujan.

**De paso.**
- A pantalla completa, los bloques de la conversación se encogían al ancho de su contenido (un `margin: auto` en una columna flex). Ahora ocupan el ancho y se centran a 1100 px, igual que el dock y el composer.
- Copiar el comando para retomar muestra el comando si el navegador no deja usar el portapapeles.

## Lógica pura (web/conversation.js, con test en test/web-conversation.test.ts)

- `messageWindow(entries, shown)` → `{ start, hidden }`, con `MESSAGE_WINDOW = 60`.
- `dockFor(c)`: qué se acopla, con título, conteo, detalle, comando, si se puede contestar, si tiene atajos y el motivo si no.
- `liveStatus(c, entries, now)`: el paso en curso, cuánto lleva y si se puede detener.
- `dockKey(e, ctx)`: si una tecla aprueba, rechaza o no hace nada.
- `sessionHeader(c, { archived })`: estado, título, datos, íconos y menú. Cada ícono también está en el menú.

Los chequeos de estructura (cabecera de `sessionHeader`, dock fuera del scroll, Y/N, ventana, `content-visibility` y el color de Aprobar) están en `test/board-html.test.ts`.

## No se hizo

- «Siempre en esta sesión» (la maqueta): `decide` solo acepta allow o deny.
- El selector de modo («Normal») en el composer: no hay forma de cambiar el modo de una sesión.
- El modelo en la línea de datos: la tarjeta no lo trae.
- Detener: ver arriba.
- La cabecera del celular con «‹ Bandeja» y el título grande, la barra inferior y la pila (etapa 6). ⌘K y la tabla de atajos (etapa 7): Y/N queda en su propio manejador, con la decisión en `dockKey`, para sumarlo al manejador único.
