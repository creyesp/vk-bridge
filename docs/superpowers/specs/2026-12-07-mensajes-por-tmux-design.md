# Mensajes por tmux — diseño

## Por qué

Lo que César escribe en el tablero llega a la sesión por el socket de mensajería de Claude Code (`src/deliver.ts`). Claude Code lo muestra como «mensaje de otra sesión», y por eso existe la marca `[vk n=…]` con el hook que la verifica (spec del 2026-12-04). Funciona, pero se lee mal: cada mensaje de César aparece envuelto como si lo hubiera mandado otra sesión, con una línea técnica arriba.

César quiere que lo que escribe desde vk llegue como si lo hubiera tipeado en la sesión.

## Lo que se probó (2026-12-07, Claude Code 2.1.339, Haiku, sesión descartable en tmux, hooks apagados)

Pegar con `tmux load-buffer` + `paste-buffer -p` (pegado como bloque) y después `send-keys Enter`:

- **Sesión quieta:** el mensaje llega entero (varias líneas, acentos, una línea que empieza con `/` en el medio). En el transcript queda con `origin: {kind: "human"}`.
- **Sesión trabajando:** Claude Code lo pone en cola y lo toma al terminar el turno. También queda `human`.
- **Diálogo de permiso abierto:** el diálogo se traga el texto. El mensaje se pierde y el diálogo sigue abierto. Esta vez no aprobó nada, pero un texto que empiece con `1` o `y` podría elegir una opción. Con el diálogo de confianza de la carpeta pasa lo mismo.
- **Mensaje que empieza con `/`:** se ejecuta como comando (`/cost` abrió su pantalla).

Las pantallas de cada caso están en `test/fixtures/claude-screens/` (`idle`, `busy`, `permission`, `trust-folder`; Claude Code 2.1.339, rutas reemplazadas por `/home/user/proyecto`). Dos detalles que importan para la guardia:
- Trabajando, el pie dice `esc to interrupt`, en minúscula. El diálogo dice `Esc to cancel`, con mayúscula.
- El diálogo de permiso también tiene una línea que empieza con `❯` (`❯ 1. Yes`), pero sin las líneas de `─` alrededor.

## Objetivos

- Un mensaje del tablero a una sesión que vk lanzó en tmux llega como mensaje humano, sin marca ni aviso de «otra sesión».
- Nunca cae adentro de un diálogo: si hay uno abierto, vk lo guarda y lo pega cuando se cierra.
- Un mensaje a una sesión cerrada la retoma en vez de fallar.

## No objetivos

- Cambiar la entrega a sesiones que vk no lanzó (app de escritorio, otra terminal): siguen por el socket y con la verificación del 2026-12-04, que no se toca.
- Escapar `/` o `!` al principio del mensaje. Los mensajes son de César y se comportan como si los tipeara: `/` corre un comando de Claude Code (`/compact` desde el celular sirve, `/clear` borra la conversación) y `!` corre un comando de shell sin pasar por el permiso. Vale también para los borradores «vía coordinadora». **Decisión de César** (2026-12-07).

## Anti-objetivos

- Que un mensaje elija una opción de un diálogo (aprobar un permiso, confiar en una carpeta).
- Que un mensaje se pierda en silencio: si no sale, el tablero lo dice.
- Dos procesos de Claude Code escribiendo el mismo transcript (retomar una sesión que en realidad sigue viva).

## Enfoques

1. **Pegar por tmux, guardar si hay un diálogo (elegido).** Llega como humano. Cuesta una cola por sesión y un chequeo de pantalla antes de pegar.
2. **Pegar por tmux y, si hay un diálogo, caer al socket.** Más simple, pero justo cuando hay un permiso abierto el mensaje vuelve a llegar como «otra sesión».
3. **Seguir con el socket y achicar la marca.** No cambia el aviso de Claude Code, que es lo que molesta.

César eligió el 1.

## Diseño

### Por dónde sale cada mensaje

Al recibir un `message` del centro, el agente decide en este orden:

1. **Tiene tmux de vk vivo** (`rec.tmux` y `tmux has-session -t <rec.tmux>` da 0): va por tmux (abajo).
2. **Tiene tmux de vk muerto** (`rec.tmux` y `tmux has-session` falla), `agent === "claude"`, la carpeta y el transcript existen, y ningún proceso `claude` tiene ese id en su línea de comando (mismo chequeo con `ps` que `detect.ts`): se retoma (abajo). Solo las sesiones que vk lanzó: las de la app o de otra terminal nunca se retoman, aunque estén cerradas, porque la app puede reabrirlas sola y quedarían dos procesos con el mismo transcript. **Decisión de Claude.** No se mira `rec.ended` ni por qué se cerró: alcanza con que su tmux no exista y no haya proceso.
3. **Lo demás:** por el socket, como hoy, con la marca `[vk n=…]`.

`rec.tmux` hoy solo lo tienen las sesiones creadas desde el tablero. Una sesión retomada por vk (punto 2) también lo gana.

### Entrega por tmux

El mensaje entra a una cola de la sesión: `rec.queued: {id, text, at}[]`, guardada en el estado en disco como el resto del registro. Tope de 20 por sesión; el 21 se rechaza con «hay demasiados mensajes esperando».

El agente intenta vaciar la cola, de a un mensaje y en orden, cuando:
- llega el mensaje (si la cola estaba vacía);
- llega un evento de la sesión principal que puede cerrar un diálogo: `PostToolUse`, `Stop`, `StopFailure`, `UserPromptSubmit`, y cuando un pedido de `PendingRegistry` se resuelve o vence;
- cada 30 s mientras la cola tenga algo (por si un diálogo se cerró sin evento, como el de confianza de la carpeta).

Para cada mensaje, pega solo si las dos guardias dan bien:
1. **vk no tiene un pedido abierto** para la sesión (`pending.count(sessionId) === 0`).
2. **La pantalla muestra el cuadro de texto libre.** `tmux capture-pane -p -t <tmux>`, las últimas 30 líneas. Libre = aparece la línea del cuadro de texto (empieza con `❯` y tiene una línea hecha solo de `─` inmediatamente arriba y otra inmediatamente abajo) y no aparece ninguna marca de diálogo: `Do you want to proceed?`, `Esc to cancel`, `Enter to confirm`, `Enter to select`. La comparación distingue mayúsculas. `idle` y `busy` dan libre (trabajando, Claude Code pone el mensaje en cola); `permission` y `trust-folder`, no. Las marcas van en una lista en un solo lugar, con un test que use las capturas de la prueba. Es la parte que depende de la versión de Claude Code: si no se reconoce la pantalla, no se pega.

Si dan bien: `tmux load-buffer -b vkb-<id8> -` con el texto por stdin, `paste-buffer -p -d -b vkb-<id8> -t <tmux>`, 300 ms, `send-keys -t <tmux> Enter`. Sin shell, cada valor es un argumento, como en `launchArgs`. Después lo saca de la cola y lo anota en `rec.messages` como enviado (`ok: true`).

Si la sesión tmux ya no existe al intentar: los mensajes de la cola quedan en `rec.messages` con `ok: false, reason: "la sesión se cerró antes de mandarlo"`, y la sesión pasa a cerrada.

Los adjuntos no cambian: `withAttachments` ya los convierte en rutas dentro del texto.

**Qué contesta el agente al centro.** Si el mensaje entró a la cola, contesta `{ok: true, data: {queued: true}}`; si salió en el momento, `{ok: true}`, como hoy. Para el centro las dos cuentan como entregado: un borrador «vía coordinadora» se marca mandado al entrar en cola. Desde ahí el mensaje es de la sesión, y si se cancela o falla se ve en su tarjeta. **Decisión de Claude.**

### Retomar una sesión cerrada

Se lanza como una sesión nueva desde el tablero, pero con `--resume <sessionId>` en vez de `--session-id`, y el mensaje como prompt inicial: `tmux new-session -d -s vkb-<id8> -c <cwd> -e VK_BRIDGE_AGENT_URL=<agente> -- claude --resume <id> --permission-mode default [--model <modelo>] <texto>`. Con el mismo `systemd-run --scope` en Linux y el mismo `cleanEnv`, como `launchArgs`.

- **Modelo:** el `message.model` del último mensaje del asistente en el transcript, si está en `MODELS`; si no, sin `--model`. **Decisión de Claude.** Si la cuenta de la sesión no es `~/.claude` (`accountOf`), se pasa `CLAUDE_CONFIG_DIR` con esa carpeta.

- `--resume` sin `--fork-session` sigue el mismo id, así que es la misma tarjeta.
- Modo de permisos `default`: los permisos se contestan desde el tablero. **Decisión de Claude.**
- Si `tmux new-session` falla, el mensaje queda con `ok: false` y la razón de tmux.

### Tablero

- `canMessage` pasa a ser verdadero también para una sesión de Claude cerrada que se puede retomar (mismas condiciones del punto 2). En el cuadro de texto de una sesión cerrada, el placeholder dice «Retoma la sesión con este mensaje».
- Los mensajes en cola se ven en la conversación, en gris, con «Se manda cuando contestes el permiso» si hay un pedido abierto, o «Esperando que la sesión esté libre» si no. Cada uno tiene una ✕ que lo saca (comando nuevo del centro al agente: `cancel-queued` con `sessionId` y `id`).
- Si un mensaje lleva más de 10 minutos en cola sin pedido abierto (la pantalla no se reconoce), el tablero muestra «No se pudo pegar» con el botón «Mandar por el socket», que lo saca de la cola y lo entrega por el socket con la marca de siempre.

### Lo que no cambia

- La verificación `[vk n=…]` y su hook, para lo que sigue saliendo por el socket.
- `PendingRegistry`, la entrega de decisiones y la creación de sesiones.

## Riesgos conocidos

- **Texto a medio escribir.** Si César abrió el tmux y dejó algo tipeado, el pegado se suma a eso. En una captura sin colores el placeholder («Try …») y un texto real se ven igual. Se acepta: las sesiones de vk corren sin nadie mirando.
- **Cambio de pantalla de Claude Code.** Si cambian las marcas, la guardia 2 deja de reconocer el cuadro libre y los mensajes esperan hasta los 10 minutos. Falla cerrado, nunca pega a ciegas.

## Lo que queda para quien lo construye

- Dónde vive la cola y el reintento dentro del agente (`main.ts` o un módulo nuevo).
- Los textos exactos del tablero fuera de los que fija este documento.
- Cómo se dibuja el mensaje en cola en `conversation.js`, dentro del estilo de la etapa 5.
