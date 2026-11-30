# vk-bridge multi-máquina: centro y agentes — diseño

Fecha: 2026-11-30. Estado: listo para aprobar.

## Para qué

César trabaja con sesiones de Claude Code y Codex en varias máquinas (hoy una Mac y un Linux, unidos por Tailscale). Quiere **un solo tablero** que las muestre todas y desde el que pueda gestionarlas: escribirles, aprobar permisos, contestar las preguntas interactivas y archivarlas. El tablero **gestiona, no ejecuta**: cada sesión corre en su máquina, independiente, y sigue funcionando igual si el tablero se cae.

El tablero corre primero en el Linux y más adelante podría correr en la nube. Este diseño es la **base**: sobre ella se suman después, cada una con su diseño, la vista de la sesión en vivo (streaming del transcript), los artefactos e imágenes y crear sesiones desde el tablero.

## Objetivos

- Ver en un tablero las sesiones interactivas de Claude Code y Codex de todas las máquinas conectadas, con la máquina en cada tarjeta.
- Desde el tablero, a una sesión viva de Claude Code: escribirle, aprobar o rechazar un permiso y contestar una pregunta interactiva (`AskUserQuestion`).
- Archivar desde el tablero.
- Abrir el tablero desde cualquier máquina de la red de Tailscale.
- Que funcione en macOS y Linux.
- Que mudar el centro a la nube sea cambiar una URL y sumar un login, no rehacer el protocolo.

## Fuera de esta etapa

- La vista armada de la sesión (mensajes, herramientas, diffs) y el streaming en vivo: etapa 2.
- Artefactos e imágenes: etapa 3.
- Crear sesiones desde el tablero: etapa 4.
- Login propio para la nube (hoy la entrada la da Tailscale).
- Aprobaciones de Codex: Codex sigue de solo lectura.
- Terminal en vivo en el navegador (descartado por ahora por César).

## Anti-objetivos (sería un fracaso aunque ande)

- Que un token de mensajería o un permiso de una sesión salga de su máquina.
- Que alguien fuera de la red de Tailscale (o con un token de máquina robado) pueda aprobar permisos o escribirle a una sesión de otra máquina.
- Que una sesión quede trabada esperando una respuesta del tablero que nadie va a dar.
- Que el tablero caído o lento demore la sesión más que unos milisegundos (salvo el pedido de permiso, que espera a propósito y con tope).

## Enfoques considerados

1. **Centro + un agente por máquina, conexiones salientes** — elegido. Cada máquina corre un agente que guarda lo sensible y abre la conexión hacia el centro; el centro solo pide.
2. Hooks que mandan todo directo al centro: más simple, pero los tokens viajan al centro y los eventos se pierden si el centro está caído.
3. Un tablero por máquina y el centro que lee a los demás: casi sin código nuevo, pero las tarjetas desaparecen cuando una máquina duerme y no sirve para un centro en la nube.

César eligió el 1, con el centro en el Linux y pensado para la nube.

## Diseño

### Piezas

Un solo repo y un solo comando, `vk-bridge`, con dos roles:

- **Agente** (en cada máquina, también en el Linux): escucha en `127.0.0.1:13302` solo para los hooks de su máquina; ya no sirve un tablero propio (decisión de César: hay un solo tablero, el del centro). Guarda su `state.json` con los sockets y tokens de mensajería. Abre y mantiene la conexión con el centro. Entrega mensajes por el socket local y responde a los hooks que esperan una decisión.
- **Centro** (en el Linux): guarda la foto de todas las sesiones de todas las máquinas, **sin tokens ni sockets**, sirve el tablero y reparte los pedidos al agente que corresponde. Escucha en `127.0.0.1:13303`; se publica en la red con `tailscale serve` (HTTPS, `https://<máquina>.<tailnet>.ts.net`).

```
hooks ──▶ agente (127.0.0.1:13302) ══ conexión saliente ══▶ centro (13303, detrás de tailscale serve) ◀── navegador
              │ socket local                                      
              ▼
           sesión
```

### Protocolo agente ↔ centro

Todo HTTP sobre la URL del centro, sin dependencias nuevas:

- `POST /agent/snapshot`: al conectar (y cada vez que reconecta) el agente manda todas sus sesiones. El centro reemplaza lo que tenía de esa máquina.
- `POST /agent/sessions`: cada cambio de una sesión (el mismo registro que hoy dibuja la tarjeta, sin `socket` ni `token`).
- `GET /agent/commands` (Server-Sent Events): el centro le empuja pedidos al agente: `message`, `permission-decision`, `question-answer`, `set-mode`. Cada pedido lleva un `id`.
- `POST /agent/commands/:id/result`: el agente contesta `ok` o el motivo.
- Si la conexión SSE se corta, el agente reintenta con espera creciente (1 s hasta 30 s) y al volver manda el snapshot. El centro marca la máquina «desconectada» después de 45 s sin latido (el SSE manda un comentario cada 15 s) y la muestra así en el tablero, con sus tarjetas en gris.

Cada máquina se autentica con su **token de máquina** (`Authorization: Bearer …`). El centro guarda solo su sha256, el nombre de la máquina y si está revocado. `vk-bridge hub add-machine <nombre>` lo crea y lo imprime **una vez en la terminal de quien lo corre**; en la otra máquina se carga con `vk-bridge agent join <url-del-centro>`, que lo pide por teclado y lo guarda en un archivo con permisos 600. `vk-bridge hub revoke-machine <nombre>` lo invalida. El centro ignora todo lo que una máquina diga de una sesión que no es suya (la llave de una sesión en el centro es `máquina + sessionId`).

### Entrar al tablero

- El centro solo acepta conexiones desde `127.0.0.1` (detrás de `tailscale serve`).
- Las rutas del tablero (`/`, `/api/*`) exigen el header `Tailscale-User-Login` que pone `tailscale serve`, y que esté en la lista `VK_BRIDGE_ALLOWED_USERS` (si la lista está vacía, rechaza todo). Las rutas `/agent/*` exigen el token de máquina.
- Siguen las protecciones de hoy: `Host` válido, escrituras solo JSON y del mismo origen, texto de sesión dibujado siempre como texto.
- **Riesgo aceptado** (decisión de quien diseña): cualquier proceso del propio Linux podría inventar el header `Tailscale-User-Login` hablándole directo a `127.0.0.1:13303`. Se acepta porque es la máquina de César y sus procesos ya corren con su usuario. Para la nube no aplica: ahí entra el login.
- Para la nube, la entrada al tablero se cambia por un login (fuera de esta etapa); el protocolo de agentes no cambia.

### Permisos y preguntas

Dos hooks nuevos en el plugin de Claude Code, **síncronos** (a diferencia de los de hoy):

- `PermissionRequest` (todas las herramientas).
- `PreToolUse` con matcher `AskUserQuestion`.

Flujo: el hook le hace `POST` al agente local (`/decision`) y espera la respuesta. El agente manda el pedido al centro como parte del registro de la sesión (`pending: {kind, requestId, tool, description, inputPreview | questions}`) y la tarjeta pasa a «Te toca» con botones: Permitir / Rechazar, o una opción por pregunta. La respuesta vuelve como `permission-decision` o `question-answer`, el agente la devuelve al hook y el hook imprime el JSON que Claude Code espera:

- Permiso: `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"|"deny","message"?}}}`.
- Pregunta: `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","updatedInput":{…input original…,"answers":{"<pregunta>":"<etiqueta>"}}}}` (multi-selección: etiquetas unidas por coma).

**Dónde vive el modo** (decisión de quien diseña): en el agente, guardado en su disco, porque lo necesita aunque el centro esté caído. El tablero lo cambia con el pedido `set-mode` y el agente lo informa en su snapshot. Si el agente nunca habló con el centro, o lo perdió, usa el último guardado; el de fábrica es Presente.

**Cuánto espera.** Mientras el hook espera, la sesión no muestra su diálogo local. 

- Cada máquina tiene un modo, que se cambia desde el tablero: **Presente** (default) o **Fuera**.
- **Permisos, en los dos modos:** el hook espera hasta `VK_BRIDGE_WAIT_AWAY` y el tablero muestra los botones. El diálogo local sigue a la vista mientras tanto (probado, `docs/notes/hooks-probe.md`) y gana la primera respuesta (decisión de César tras la prueba).
- **Preguntas en Presente:** el hook no espera, porque esperar sí oculta la pregunta local; el tablero solo muestra «hizo una pregunta», sin botones.
- **Preguntas en Fuera:** espera `VK_BRIDGE_WAIT_AWAY` (default 540 s, debajo del timeout del hook, que se declara en 600). Si vence, sale sin decisión.
- Si el agente o el centro no responden, el hook sale enseguida sin decisión. Nunca aprueba por defecto.

**Prueba en vivo, antes de construir nada:** que `PermissionRequest` y `PreToolUse` de `AskUserQuestion` disparen con el diálogo de la terminal y en la app de escritorio, que un hook que espera minutos no rompa la sesión, y que «salir sin decisión» deje el diálogo local como siempre. **Si algo de eso falla, se frena y se vuelve a hablar con César** antes de construir (decisión de César). Alternativa conocida para esa charla: la permission relay de los channels (research preview, solo terminal).

**Qué viaja del pedido** (decisión de quien diseña): el anti-objetivo se refiere a la capacidad de aprobar y a los tokens de mensajería, que nunca salen. El contenido del pedido sí viaja, porque sin él no se puede decidir: `tool`, `description` y `inputPreview` recortado a 2.000 caracteres, con un enmascarado simple en el agente de lo que parece secreto (`sk-…`, `ghp_…`, `gho_…`, `AKIA…`, `xox…-`, valores después de `password=`, `token=`, `secret=`, `Authorization:`). Para la nube se revisa.

### Mensajes y archivar

Igual que hoy, pero el pedido va del tablero al centro, del centro al agente de esa máquina y del agente al socket. El resultado (`✓ entregado` o el motivo) vuelve por el mismo camino.

**Archivar es del centro** (decisión de quien diseña): el centro guarda `archived` por `máquina + sessionId`, el snapshot de un agente no lo pisa, y una tarjeta archivada vuelve sola cuando llega un cambio de la sesión con `updatedAt` posterior al archivado. Funciona con la máquina apagada. El agente deja de manejar `archived`.

Nota: el socket de mensajería está documentado para sesiones de la misma máquina y sus hooks, no como API para un tablero externo; es una vía no oficial. Un mensaje por el socket nunca puede aprobar un permiso (eso va por el hook).

### Linux y arranque automático

- Los scripts pasan a `bash`/`sh` portable: sin `lsof` (el PID va en un archivo), `jq` desde el `PATH`.
- `vk-bridge install-service agent|hub`: unidad de `systemd --user` en Linux, LaunchAgent en macOS. `uninstall-service` la saca.
- El Linux corre las dos cosas: el agente (para sus sesiones) y el centro.

### Tablero

El de hoy, con: chip de máquina en cada tarjeta, filtro por máquina, estado de cada máquina (conectada, desconectada, modo Presente/Fuera) en la cabecera, y la caja de pedido pendiente (botones de permiso u opciones de la pregunta) arriba de la tarjeta.

### Migración desde la versión de hoy

El `state.json` de la Mac pasa a ser el del agente. La primera vez que el agente conecta, su snapshot puebla el centro.

## Lo que queda a criterio de quien construye

- El formato exacto de los mensajes SSE y de los registros, siempre que no viajen tokens ni sockets.
- Cómo se dibujan los botones y la cabecera de máquinas, con el estilo actual.
- Los tests: TDD como hasta ahora (`node --test`), con el centro y el agente probados en el mismo proceso con puertos efímeros.
