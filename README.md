# vk-bridge

Un tablero en vivo con las sesiones interactivas de **Claude Code** (terminal y app de escritorio) y de **Codex** (terminal) de **todas tus máquinas**. Cada sesión de Claude se abre con su **conversación completa**, como en la app: tus mensajes, las respuestas en markdown, cada acción con su resultado, lo que pensó y cuánto tardó, y las imágenes y capturas. Desde ahí se le escribe, se le adjuntan archivos, se aprueban o rechazan sus permisos, se contestan sus preguntas y se archiva. El tablero gestiona; las sesiones corren en su máquina, independientes, y siguen igual si el tablero se cae.

> **Origen del nombre.** Arrancó como puente hacia [Vibe Kanban](https://github.com/BloopAI/vibe-kanban), que retiró su vista de tablero en la v0.1.44. El tablero pasó a ser propio y el nombre quedó.

## Cómo funciona

```
          hooks                        conexión saliente (HTTP + SSE)
sesión ─────────▶ agente (127.0.0.1:13302) ═══════════════════════▶ centro (127.0.0.1:13303) ◀── navegador
   ▲                 │ guarda socket y token                         │ detrás de «tailscale serve»
   └── socket local ─┘ entrega mensajes y decisiones                 │ foto de las sesiones, sin secretos
```

- **Agente**, uno por máquina. Recibe los hooks, guarda los sockets y tokens de mensajería (que nunca salen de la máquina) y abre la conexión con el centro. Entrega los mensajes y devuelve a la sesión las decisiones del tablero. Además lee el transcript de cada sesión de Claude y manda la conversación al centro por tramos, retomando donde el centro quedó si estuvo desconectado.
- **Centro**, uno solo. Junta las sesiones de todas las máquinas, sirve el tablero y reparte los pedidos. Hoy corre en una máquina de la red de Tailscale; como los agentes son los que se conectan, mudarlo a la nube es cambiar una URL y sumar un login.

| Columna | Cuándo |
|---|---|
| Trabajando | la sesión arrancó o le escribiste |
| Te toca | terminó el turno, falló, o pide un permiso o hizo una pregunta que se puede contestar desde acá |
| Terminadas | la sesión se cerró; se ve 24 h |

- **Qué entra:** Claude Code en la terminal (`cli`) o en la app (`claude-desktop`) y Codex en la terminal, cuando la sesión tuvo al menos un prompt o una respuesta.
- **Qué queda afuera:** `claude -p`, el Agent SDK, las tareas programadas, el Codex que lanza Claude, `codex exec` y cualquier sesión con `VK_BRIDGE_IGNORE=1`.
- **Proyecto:** el repo de la carpeta, relativo a `~/Projects` o a `VK_BRIDGE_PROJECTS_ROOT`. Una worktree cae en su repo principal.

### Conversación y adjuntos

- **La conversación queda en el centro**, así se audita aunque la máquina esté apagada. Incluye las sesiones que ya existían: el agente busca su transcript en `~/.claude*/projects` y manda la historia entera.
- Las acciones se agrupan en bloques plegables que dicen qué hizo, como la app («Ejecutó 3 comandos, leyó un archivo · 24 s»). Las imágenes que lee Claude, como capturas o archivos, se ven sin desplegar nada.
- **Lista de tareas:** si la sesión lleva una (`update_plan` de la app o `TodoWrite`), el panel la muestra debajo del último mensaje, con cada paso hecho, en curso o pendiente.
- Las URLs sueltas que escribe Claude se pueden clickear.
- **Adjuntos:** se suben con el botón, arrastrando o pegando. Se aceptan hasta 5 por mensaje y 10 MB cada uno.
  - El agente los guarda en `~/.vk-bridge/inbox/<sesión>/`, con permisos 600, y el mensaje le llega a la sesión con la ruta de cada uno: Claude los abre con Read.
  - Como esa carpeta está fuera del proyecto, leerlos puede pedir permiso, y se aprueba desde el tablero.
- Codex: el tablero muestra solo su última respuesta.

- **Pantalla completa:** el botón al lado de la cruz (o ⇧F) agranda el panel de la sesión a toda la ventana; se recuerda para la próxima.
- **Cerrar el panel:** con la cruz, con Esc o con un click afuera. Un click en otra sesión (tarjeta, fila o barra lateral) la abre en su lugar. El borrador del mensaje queda guardado.
- **El cuadro de cierre de la app** (lo que quedó hecho, la pregunta y sus botones) aparece debajo de la lista de tareas. Cada botón le manda su respuesta a la sesión; los de la app, como «Hacer commit», le mandan el pedido escrito. Desaparece cuando le escribís a la sesión.

### Crear sesiones

- **«Nueva sesión»**, arriba a la derecha, crea una sesión de Claude Code en una de las máquinas conectadas. Se elige:
  - la carpeta: las que esa máquina ya usó con Claude, una ruta escrita a mano, o una elegida con **«Explorar…»**, que recorre las carpetas de la máquina dentro de su home y marca los repos;
  - el modelo;
  - el modo de permisos: Normal, Aceptar ediciones, Plan o Auto;
  - un nombre;
  - el primer mensaje.
- **Corre en tmux en esa máquina:** `tmux attach -t vkb-<id>` la toma desde la terminal, también por SSH, y el panel muestra ese comando en «Retomar».
- El centro le asigna el id de antemano (`claude --session-id`), así que el panel se abre en la sesión apenas arranca.
- **Requisitos:** tmux en la máquina. En macOS: `brew install tmux`.
- Una carpeta que Claude nunca abrió puede quedar frenada en el diálogo de «confiar en esta carpeta». En ese caso se resuelve con `tmux attach`.

### Sesiones anidadas y colores

- **Sesiones anidadas:** una sesión lanzada desde otra va debajo de su madre en la barra lateral, como en la app de Claude. El dato sale de la línea `derived-from` de su transcript.
  - Su tarjeta dice «↳ <madre>», y el panel enlaza la madre y las hijas.
  - El título es el que le pone la app (`agent-name`), cuando lo hay.
- **Color por proyecto:** el punto al lado del nombre del proyecto abre una paleta de 10 colores. El color queda en el centro y marca las tarjetas, las filas de la lista y el panel. Sin elegir, cada proyecto tiene uno fijo según su nombre.

### Inicio del workspace

- **El primer ícono del riel** abre el inicio del workspace elegido: un cuadro grande («¿Qué querés hacer en …?») para arrancar una sesión, con la máquina arriba (las conectadas, primero las que tienen algo en el workspace), modelo y permisos al pie, y las carpetas recientes de esa máquina como chips («Otra carpeta…» abre el explorador). ⌘↩ crea la sesión; «Guardar como idea» la deja como borrador del workspace.
- **Debajo:** lo que necesita tu acción, lo que te toca, las coordinadoras, las ideas sin arrancar y lo reciente, sin repetir.
- Lo elegido en el cuadro (máquina, carpeta, modelo, permisos) se recuerda por workspace.

### Diseño de la pantalla

- **Riel de íconos a la izquierda:** arriba, el workspace (su inicial; un click lo cambia) y las vistas Tablero, Lista, Coordinadoras, Historial y Actividad; abajo, las máquinas (con un punto rojo si alguna está sin conexión; un click abre el panel para cambiar Presente o Fuera) y el modo claro u oscuro.
- **Compacto:** el botón de líneas al lado del título del panel deja una línea por sesión (solo el título); se recuerda.
- **Panel de sesiones:** el nombre del workspace, «+ Nueva sesión» y las sesiones por proyecto. Se ve en Tablero, Lista y Coordinadoras, y no en Historial ni Actividad; el botón del riel lo muestra u oculta en la vista donde estás, y se recuerda. Oculto, el riel suma un «+» para crear una sesión.
- **Claro u oscuro:** arranca con el del sistema y recuerda lo que elijas.

### Workspaces

- **Un nivel arriba de los proyectos.** El selector de arriba de la barra lateral cambia de workspace: el tablero, la barra lateral, las vistas, el historial y la actividad muestran solo lo de ese workspace. Se crean y se renombran desde el mismo selector; arranca con uno, «Principal», que tiene todo lo de antes.
- **A cuál va cada sesión**, la primera regla que aplique:
  1. **Su proyecto**, si se movió a un workspace (el «⋯» del proyecto en la barra lateral → «Mover al workspace»).
  2. **Su cuenta de Claude** en esa máquina (la carpeta de configuración: `~/.claude`, `~/.claude-personal`). Con más de un workspace, la primera vez que aparece una cuenta el tablero pregunta a cuál va, y queda así.
  3. Si no, el principal.
- **Los borradores** quedan en el workspace donde se anotan, salvo que su proyecto tenga otro.
- **Punto de aviso:** si en otro workspace hay una sesión que te toca o que tiene un permiso o una pregunta pendiente, el botón del workspace lleva un punto azul y el selector marca cuál.
- **Atajo:** ⌥⌘1 … ⌥⌘9 (Alt+Ctrl en Linux y Windows) salta al workspace en esa posición del selector.
- **Cambiar la cuenta de workspace:** selector de workspace → «Cuentas de Claude» → la cuenta → el workspace.

### Filtros

Arriba del tablero, en una sola fila: Proyecto y Máquina (y Agente o Tipo si hacen falta) como chips, «Archivadas» y, a la derecha, «Ordenar». Proyecto muestra solo los que tienen sesiones abiertas (trabajando, te toca o esperando) más los elegidos, hasta 6; el resto va a «+N más». El estado no es un filtro: ya lo dicen las columnas. Un click prende o apaga cada chip (con ✓); dentro de un filtro valen varios a la vez («datalake» o «vk-bridge») y entre filtros se cumplen todos. Lista, Coordinadoras, Historial y Actividad respetan la misma selección.

### Barra lateral: acciones rápidas y carpetas

- **Al pasar el mouse por una sesión:** ✓ la marca terminada por vos (o se lo saca), ○ la marca leída o no leída, + abre una **sesión hija** (nueva, en la misma máquina y carpeta, que nace colgada de esta), ✎ le cambia el nombre, y ⋯ abre el menú completo.
- **Carpetas:** el ícono de carpeta al lado del título crea una, dentro del workspace. Las carpetas van arriba de los proyectos; una sesión entra con su «⋯» → «Mover a la carpeta» o arrastrándola a la carpeta, y sus hijas la siguen. Soltarla sobre un proyecto la saca de la carpeta. Borrar una carpeta no borra sesiones.
- **Colgar una sesión de otra:** arrastrala sobre la otra (de la misma máquina), o «⋯» → «Mover debajo de».

### Menú «⋯» de cada sesión

En las tarjetas y en la barra lateral, como en la app (con los mismos atajos mientras el menú está abierto):
- **Abrir en:** el panel, la vista Coordinadoras o copiar el comando para retomarla en la terminal.
- **Fijar (P):** queda arriba de su columna y de su proyecto. **Marcar como no leído (U):** en negrita hasta que la abrís.
- **Cambiar nombre (R):** le gana al de la app; vacío vuelve al de la app.
- **Bifurcar (F):** arranca en la misma máquina una copia de la conversación (`claude --resume … --fork-session`) con un primer mensaje nuevo.
- **Mover a la sección:** cambia el proyecto donde aparece. **Mover debajo de:** la cuelga de otra sesión de la misma máquina o la deja sin madre.
- **Archivar (A)** y **Eliminar (D):** eliminar la saca del tablero para siempre y borra lo que el centro guardaba de su conversación; en la máquina no toca nada.

### Borradores e historial

- **«+» en cada proyecto de la barra lateral:** abre la nueva sesión con la máquina y la carpeta de la sesión más reciente de ese proyecto (la del repo, no la de un worktree).
- **Borradores:** la columna «Borradores» guarda ideas sin arrancar la sesión. Se anotan con «+ Anotar una idea» o con «Guardar borrador» en el diálogo de nueva sesión, aunque la máquina esté apagada. Al abrir uno se edita, se descarta o se manda con «Crear sesión».
- **En una coordinadora:** «Anotar una idea» (en su panel o en la vista Coordinadoras) la cuelga de ella. Al mandarla se puede crear la sesión o pasársela a la coordinadora como mensaje.
- **Vista «Historial»:** a la izquierda lo pendiente (lo que necesita tu acción, lo que respondió, lo que espera a otros, lo que trabaja y las ideas sin arrancar); a la derecha lo hecho por día: lo que cada sesión dejó dicho al cerrar una tarea, las marcadas como terminadas y las ideas que se mandaron. Respeta los filtros de proyecto y máquina.

### Sesiones previas

- **Cada agente carga las conversaciones que ya estaban en la máquina** (las de antes de vk-bridge, o las que se cerraron sin avisar): al arrancar y cada 10 minutos revisa cada `~/.claude*` y suma como terminadas las sesiones interactivas que no conocía (terminal o app, con algún mensaje tuyo), con su título, carpeta y fechas. Después suben su conversación y sus tokens como las demás, así que cuentan en el Historial y en la Actividad.
- **En el tablero**, la columna Terminadas muestra las de las últimas 24 h; su botón «Últimas 24 h / Todas» muestra todas.

### Tareas programadas

- **Vista «Programadas»** (ícono de calendario en el riel): una tarjeta por cada tarea programada local de la app de Claude, de cada máquina y de cada perfil (`~/Library/Application Support/Claude*/claude-code-sessions/…/scheduled-tasks.json`). Cada tarjeta muestra nombre, descripción (la del `SKILL.md`), «Activa» o «Pausada», la frecuencia en palabras cuando el cron es simple (si no, el cron tal cual; la hora es la de la máquina) y cuántas veces corrió. Al entrar se ven todas sus ejecuciones, no solo las de 24 h, y cada una abre su conversación.
- **El agente manda solo lo que se muestra:** id, nombre, descripción, cron, si está prendida, la última corrida y el perfil. Nunca el prompt ni las carpetas. Lo manda al conectar y cada minuto si cambió.
- **Las ejecuciones no van al tablero, la lista, la Home ni la barra lateral:** una tarea programada no termina nunca, así que no tiene sentido como tarjeta del kanban. Se reconocen solas porque su primer mensaje viene de un «scheduled-trigger» con el nombre de la tarea.
- **Mover una tarea a otro workspace:** el «⋯» de la tarjeta (o del detalle) tiene «Mover al workspace». Sin elegir, la tarea va al workspace de su última ejecución.
- **Si una ejecución te pide algo** (le toca a la persona o tiene un permiso o una pregunta pendiente), el ícono del riel y la tarjeta de la tarea llevan un punto azul.
- **Las ejecuciones de una tarea que la máquina ya no informa** (se borró en la app, o el agente es viejo) no se pierden: la tarea aparece como «Sin datos de la tarea» con sus ejecuciones.
- **Las rutinas en la nube** (claude.ai) todavía no aparecen: no corren en ninguna máquina.
- **Sesiones con loop o cron:** las que tienen un `/loop` (ScheduleWakeup) o un cron (CronCreate sin su CronDelete) prendido, mientras sigan abiertas, llevan la etiqueta «loop» y un ícono de vueltas, y siguen en el tablero. El filtro «Tipo» separa Normales y Con loop.

### Sesiones sin hooks

- **Claude Code carga el plugin de hooks solo al arrancar una sesión.** Las que ya corrían cuando se instaló vk-bridge en la máquina no avisan nada.
- **El agente igual las encuentra:** cada 15 segundos mira qué procesos de Claude Code corren y qué sesión retoma cada uno. Las que no conoce las suma con su título de la app, su carpeta y su conversación, y con la etiqueta «sin hooks».
- **El estado sale de la conversación:** «Trabajando» si se movió en los últimos 2 minutos, «Te toca» si no. Cuando el proceso se cierra, queda terminada.
- **No se les puede escribir ni contestar permisos desde el tablero.** Al reiniciarla (cerrarla y volver a abrirla en la app) carga los hooks y pasa a ser una sesión normal.

### Estados manuales, coordinadoras y archivadas

- **Estados que ponés vos**, desde el panel de la sesión:
  - **«Esperando a otros»**, con una nota opcional («feedback de Agus»): la sesión va a su propia columna y deja de mezclarse con lo que te toca.
  - **«Marcar terminada»**: la tarea está resuelta, se haya cerrado o no la sesión (por ejemplo, el PR está cerrado pero la tarea no).
  - Los dos se sacan solos cuando la sesión vuelve a trabajar, y a mano con «Quitar». Un pedido de permiso la vuelve a «Te toca».
- **Coordinadora:** «Es coordinadora» marca una sesión que orquesta a otras. Su tarjeta lo dice, con cuántas hijas tiene en cada estado, y su panel se abre ancho: la conversación a la izquierda y las sesiones que lanzó (y las que lanzaron esas) a la derecha.
- **Vista «Coordinadoras»:** arriba, una fila con la tarjeta de cada coordinadora (un click la elige, otro la abre; también flechas o ← →); debajo, los borradores y todas las descendientes de la elegida, de la misma máquina, repartidas en Trabajando, Te toca, Esperando a otros y Terminadas.
- **Prioridad:** Alta, Media o Baja, desde el panel de la sesión. La tarjeta la muestra con barras y texto. Como los estados manuales, la guarda el centro y la máquina no la pisa.
- **Ordenar:** arriba del tablero, la lista y las coordinadoras se elige el orden dentro de cada columna: por prioridad (y lo más reciente primero), más reciente, más vieja o por proyecto. El navegador recuerda la elección.
- **Archivadas:** el botón «Archivadas» de la barra de filtros muestra el tablero con lo archivado, sin límite de fecha. Desde el panel se desarchivan.

### Actividad

- **«Actividad»**, al lado de Tablero y Lista, muestra los últimos 7, 30 o 90 días:
  - sesiones arrancadas, trabajadas y terminadas por vos, por día;
  - horas activas por día y por proyecto: el tiempo del agente trabajando, sin contar las esperas de más de 10 minutos;
  - la duración típica de una sesión (activa y de punta a punta) y cuántos mensajes tuyos lleva;
  - los tokens y el costo estimado por día y por proyecto, y una tabla por modelo con entrada, salida, escritura y lectura de caché.
- **El costo es a precio de lista de la API de Anthropic** (los precios están en `src/usage.ts`). Con la suscripción no se paga esto: es lo que costaría el mismo uso por la API. Los modelos sin precio conocido cuentan tokens pero no costo. No modela el modo rápido (2×) ni el precio de Haiku 5.5 pasados los 100K tokens de entrada. Una respuesta que una sesión hija heredó de su madre cuenta una sola vez.
- **De dónde salen los tokens:** cada máquina lee el JSONL de la sesión y el de sus subagentes, cuenta cada respuesta una vez y le manda al centro el total cuando cambia. Al arrancar el agente se relee todo, así que también cuentan las sesiones viejas que la máquina todavía tiene. Las sesiones de Codex no tienen tokens.
- Sale de lo que guarda el centro, así que incluye las sesiones archivadas y las de máquinas apagadas. Se filtra por proyecto y máquina, y tiene una vista de tabla.

### Roadmap

- **«Roadmap»**, en el riel, es el roadmap de cada producto del workspace: un solo lugar para lo que se quiere lograr y cómo va, editable desde el tablero.
- **Qué guarda:**
  - **productos**, con sus frentes (Tablero, Centro…) y los proyectos de vk que le pertenecen;
  - **objetivos**, con fecha o siempre activos, y sus **ideas**, que todavía no son trabajo;
  - **iniciativas**, en Ahora, Próximo, Después o Hecha; son proyectos (con %) o continuas (con una métrica);
  - **tareas**, con estado (incluido «En main, apagado»), «espera a» y «bloqueada por»;
  - **hitos**, y qué sesiones trabajaron en cada iniciativa.
- **El % de un proyecto** es hechas sobre todas menos las canceladas.
- **Arriba, el panel de atención:** lo que espera a César, lo que está listo para prender (en main, apagado) y lo que espera a terceros.
- **Tres vistas:**
  - **Objetivos:** cada objetivo con sus iniciativas y sus ideas, y una tarjeta para lo que no cuelga de ninguno.
  - **Línea de tiempo:** agrupada por objetivo y plegable, en semanas, meses o trimestres (⌘ + rueda hace zoom donde está el cursor). Lo planeado sin arrancar se ve como círculo vacío o barra punteada.
  - **Ahora · Próximo · Después:** tarjetas que se arrastran de una columna a otra.
- **Bandeja «sin asignar»:** las sesiones de las últimas cuatro semanas y las tareas que todavía no tienen iniciativa. Se asignan de a varias desde «Ordenarlas →», o una sesión desde su panel con el selector «Iniciativa».
- **Lo editado a mano queda con candado** (🔒) para que una sincronización no lo pise; «Desbloquear» lo libera.
- **Para las sesiones:** el comando y la skill que lo usan desde una sesión llegan en la parte 2. Hoy las máquinas ya pueden leerlo y escribirlo por `GET` y `POST /agent/roadmap`, con su token.
- **Rutas:** `GET /api/roadmap?workspace=<id>` trae el roadmap del workspace y su bandeja, y `POST /api/roadmap` aplica una operación (`{"op": "task.update", …}`). Con `/agent/roadmap` el autor queda como `machine:<nombre>`, y desde el tablero como `board:<usuario>`. Una operación inválida no guarda nada y responde `{ok: false, reason}`.

### Permisos y preguntas

Dos hooks síncronos le pasan al agente cada pedido de permiso (`PermissionRequest`) y cada pregunta (`AskUserQuestion`), y esperan la respuesta del tablero:

- **Permisos:** el diálogo de la sesión sigue a la vista mientras tanto; **gana la primera respuesta**, la tuya en la sesión o la del tablero. Si Claude pide varios a la vez (p. ej. leer 5 archivos), el tablero los muestra en cola, «1 de 5», y se contestan uno por uno.
- **Preguntas:** esperar oculta la pregunta en la sesión, así que solo esperan con la máquina en modo **Fuera**. En **Presente** la pregunta sale en la sesión enseguida y el tablero solo avisa.
- El modo se cambia por máquina en la cabecera del tablero. La espera máxima es `VK_BRIDGE_WAIT_AWAY` (540 s). Si nadie contesta, o el agente o el centro no responden, la sesión sigue como siempre. Nunca se aprueba nada por defecto.

Detalle de lo que se probó en vivo: [docs/notes/hooks-probe.md](docs/notes/hooks-probe.md).

### Mensajes verificados

Lo que escribís en el tablero llega a la sesión por el canal entre sesiones de Claude Code, que lo muestra como «de otra sesión» y le dice al modelo que no lo tome como aprobación. Para que tus decisiones desde vk valgan:

- **Al entregar,** el agente le pone al mensaje una primera línea `[vk n=<número>]` y anota el número, la sesión y una huella del texto en `verified-messages.json`, en su carpeta.
- **Al llegar,** un hook síncrono del plugin (`UserPromptSubmit`) le pregunta al agente si entregó ese texto exacto a esa sesión. Le pasa a la sesión uno de cuatro veredictos: **VÁLIDA** (vale una sola vez), **REUSADA**, **NO CORRESPONDE** o **VENCIDA**.
- **Al arrancar,** el plugin le explica a la sesión qué significa cada veredicto (`plugin/vk-bridge-hooks/hooks/rule.md`). Sin esa regla, el modelo no toma como aprobación ni un mensaje verificado.
- La ventana es de 24 h desde la entrega (`VK_BRIDGE_VERIFY_TTL_HOURS`). El hook corre cuando la sesión toma el mensaje, no cuando llega: un mensaje que espera en la cola de una sesión ocupada sigue valiendo.

No hay ningún secreto: el agente es el único que entrega y el único que verifica, y guarda los números hasheados. Otro mensaje entre sesiones no puede hacerse pasar por vos ni copiando la marca, ni diciendo ser tuyo, ni escribiendo el veredicto dentro del texto (eso da NO CORRESPONDE). El veredicto válido dice hace cuánto mandaste el mensaje, para que una aprobación vieja no se aplique a otra cosa. Lo que no frena: un proceso de la máquina del centro que le hable directo al centro (ver Seguridad). Lo que tipeás en la sesión no pasa por el agente. Si el agente está caído, el mensaje llega como antes, como de otra sesión.

Las sesiones que arrancaron antes de actualizar el plugin no tienen el hook nuevo: ven la marca sin veredicto y tratan el mensaje como antes. Se arreglan al reiniciarlas.

## Requisitos

- macOS o Linux, con `bash`, `curl` y `jq`.
- Node 24 o más nuevo (corre TypeScript sin compilar). Sin dependencias de npm.
- Tailscale en todas las máquinas, para abrir el tablero y para que los agentes lleguen al centro.

```bash
git clone https://github.com/creyesp/vk-bridge.git ~/Tools/vk-bridge
```

## Instalar el centro (una vez)

En la máquina que hace de centro:

```bash
VK_BRIDGE_ALLOWED_USERS=tu-login@tailscale VK_BRIDGE_HUB_HOSTS=<máquina>.<tailnet>.ts.net ~/Tools/vk-bridge/bin/vk-bridge install-service hub
```

```bash
tailscale serve --bg http://127.0.0.1:13303
```

`VK_BRIDGE_ALLOWED_USERS` son los logins de Tailscale que pueden ver el tablero, separados por coma (vacío: nadie). `VK_BRIDGE_HUB_HOSTS` es el nombre con el que se abre el tablero: cualquier otro `Host` se rechaza, para cortar el DNS rebinding. El tablero queda en `https://<máquina>.<tailnet>.ts.net`.

Por cada máquina que se conecta, un token:

```bash
~/Tools/vk-bridge/bin/vk-bridge hub add-machine mac
```

El token se muestra una sola vez. `hub revoke-machine <nombre>` lo invalida y corta su conexión; `hub list` muestra las máquinas.

## Sumar una máquina (lo rápido)

1. En el centro, creá el token de la máquina. El comando también imprime lo que hay que correr en la nueva:

   ```bash
   ~/Tools/vk-bridge/bin/vk-bridge hub add-machine <nombre>
   ```

2. En la máquina nueva, con Tailscale, Node 24, `jq` y `curl`:

   ```bash
   git clone https://github.com/creyesp/vk-bridge.git ~/Tools/vk-bridge
   ```

   ```bash
   ~/Tools/vk-bridge/bin/vk-bridge setup https://<máquina-del-centro>.<tailnet>.ts.net <nombre>
   ```

   `setup` revisa los requisitos y pide el token sin mostrarlo. Después deja el agente como servicio, con linger en Linux, instala el plugin en cada carpeta de configuración de Claude Code (`~/.claude`, `~/.claude-personal`…) y suma los hooks de Codex si Codex está instalado. Al final corre `doctor`.

3. Para revisar una máquina en cualquier momento:

   ```bash
   ~/Tools/vk-bridge/bin/vk-bridge doctor
   ```

   Marca con ✓ lo que está bien y con ✗ lo que falta, con el comando para arreglarlo. Sale con error si falta algo obligatorio. Nunca muestra el token.

Los pasos a mano, por si hace falta alguno suelto, están en la sección que sigue.

## Varios usuarios en la misma máquina

Cada usuario del sistema tiene su propio Claude (`~/.claude` en su home), así que necesita su propio agente, como si fuera otra máquina del tablero (por ejemplo `linux-ds`):

- **Su clon y su puerto:** cada usuario clona el repo en su home y escribe un puerto libre en `agent-port`, en la raíz del clon (`13312`, `13322`…). El agente, `vk-bridge` y los hooks de ese usuario leen el puerto de ahí; sin el archivo usan 13302.
- **Cada agente solo acepta a su usuario:** los hooks mandan su uid y el agente descarta los de otro usuario, aunque le lleguen por error.
- **Pasos**, con el nombre que va a tener en el tablero:
  1. En el centro: `vk-bridge hub add-machine linux-ds` (imprime el token).
  2. Como ese usuario: clonar, `echo 13312 > ~/Tools/vk-bridge/agent-port` y `~/Tools/vk-bridge/bin/vk-bridge setup <url-del-centro> linux-ds`.

## Instalar el agente a mano (en cada máquina, también en la del centro)

```bash
~/Tools/vk-bridge/bin/vk-bridge agent join https://<máquina-del-centro>.<tailnet>.ts.net mac
```

Pide el token sin mostrarlo y lo guarda con permisos 600. Después:

```bash
~/Tools/vk-bridge/bin/vk-bridge install-service agent
```

Hooks de Claude Code (terminal y app), con un plugin local:

```bash
claude plugin marketplace add ~/Tools/vk-bridge/plugin
```

```bash
claude plugin install vk-bridge-hooks@vk-bridge-local
```

Codex (deja un backup en `~/.codex/hooks.json.bak-vk-bridge` y no pisa otros hooks):

```bash
~/Tools/vk-bridge/bin/vk-bridge install-codex-hooks
```

Codex no corre hooks nuevos hasta que los apruebes en `/hooks` dentro de `codex`.

## Arrancar, parar, estado

Con los servicios instalados arrancan solos (systemd `--user` en Linux, launchd en macOS). A mano:

```bash
~/Tools/vk-bridge/bin/vk-bridge agent status
```

`agent start|stop|status` y `hub start|stop|status`. `start`, `stop` y `status` sin rol son atajos del agente. En Linux, para que el servicio corra sin sesión abierta: `loginctl enable-linger $USER`.

## Desinstalar

```bash
~/Tools/vk-bridge/bin/vk-bridge uninstall-service agent
```

```bash
claude plugin uninstall vk-bridge-hooks@vk-bridge-local
```

```bash
claude plugin marketplace remove vk-bridge-local
```

```bash
~/Tools/vk-bridge/bin/vk-bridge uninstall-codex-hooks
```

En el centro, además `uninstall-service hub` y `tailscale serve --https=443 off`. Después, borrar `~/Tools/vk-bridge`.

## Dónde quedan las cosas

- Agente: `state.json` (sesiones, con socket y token de mensajería), `agent.json` (máquina, URL del centro, modo), `agent-token` y `verified-messages.json` (los mensajes del tablero entregados hasta dos ventanas atrás, con su huella y no su texto), todos con permisos 600. Logs en `logs/agent.log`, sin tokens.
- Agente: los adjuntos que llegan del tablero, en `~/.vk-bridge/inbox/<sesión>/` (o `VK_BRIDGE_INBOX`), con permisos 600.
- Centro:
  - `hub-machines.json`, con el nombre y el hash de cada token;
  - `hub-state.json`, con la foto de las sesiones y los modos, sin secretos;
  - `hub-transcripts/<máquina>/<sesión>.jsonl`, con la conversación, y `<sesión>.usage.json`, con los tokens por hora y modelo;
  - `hub-media/<máquina>/<sesión>/`, con sus imágenes;
  - `hub-roadmap.json`, con el roadmap: productos, objetivos, iniciativas, tareas e hitos.

  Todo con permisos 600. Archivar una sesión no borra su conversación. Logs en `logs/hub.log`.

## Seguridad

- Agente y centro escuchan solo en 127.0.0.1. El tablero se publica en la red de Tailscale con `tailscale serve` y exige el header de identidad que pone Tailscale, con el login en la lista. Las escrituras exigen JSON y el mismo origen; el texto de las sesiones se dibuja siempre como texto.
- Cada máquina tiene su token. El centro guarda solo el hash, y una máquina no puede tocar sesiones ni pedidos de otra.
- Los sockets y tokens de mensajería nunca salen de su máquina, ni la ruta del transcript.
- **La conversación entera viaja al centro y queda guardada ahí**, salidas de herramientas e imágenes incluidas. Esto lo decidió César, para auditar.
  - Antes de salir, el agente tapa lo que parece una clave: `sk-…`, `ghp_…`, `AKIA…`, `xox…`, `Bearer …`, `password=`, `token=` y las claves de input que suenan a secreto. Además recorta cada bloque a 50.000 caracteres.
  - Un secreto con otra forma pasaría: el centro tiene que tratarse como una máquina que guarda todo lo que hacen tus sesiones.
- Las imágenes se sirven solo como png, jpeg, gif o webp, con `nosniff` y sin SVG.
- **Crear sesiones da poder de ejecución:** quien entra al tablero puede arrancar Claude en cualquier carpeta del home de una máquina conectada, también en modo Auto.
  - Es el mismo nivel de confianza que aprobar permisos desde el tablero.
  - «Saltar permisos» no se ofrece.
  - El agente vuelve a validar todo y lanza tmux sin shell, así que el mensaje nunca se interpreta como comando.
- Un adjunto solo lo baja la máquina de su sesión, por 2 minutos.
- Riesgo aceptado: un proceso de la propia máquina del centro podría hablarle directo a `127.0.0.1:13303` inventando el header de Tailscale. Con los mensajes verificados, lo que mande así llega a la sesión como VÁLIDA, como si lo hubieras escrito vos.
- Un evento de hook solo puede cambiar el socket de mensajería de una sesión por uno que sea un socket del mismo usuario del agente: otro usuario de la máquina no puede desviar los mensajes del tablero.

## Límites

- A Codex no se le puede escribir ni aprobar desde el tablero.
- El socket de mensajería está documentado para sesiones de la misma máquina, no como API para un tablero externo: es una vía no oficial.
- Una sesión en modo «bypass permissions» retiene los mensajes que llegan de afuera hasta que los aprobás en esa sesión.
- Los pasos de los subagentes se guardan, pero el panel todavía no los dibuja: se ve la llamada y su resultado.
- Una sesión que muere sin cerrarse (proceso matado) queda en su última columna hasta que la archivás.
- Si el agente se reinicia mientras un permiso espera, ese pedido vuelve al diálogo de la sesión.
- Sin conexión con el centro, los hooks no esperan: la sesión pregunta como siempre. El modo también se cambia en la máquina: `vk-bridge agent mode present|away`.

## Tests

```bash
cd ~/Tools/vk-bridge && npm test
```

## Licencia

MIT. Ver [LICENSE](LICENSE).
