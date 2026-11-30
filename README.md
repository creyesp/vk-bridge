# vk-bridge

Un tablero en vivo con las sesiones interactivas de **Claude Code** (terminal y app de escritorio) y de **Codex** (terminal) de **todas tus máquinas**. Desde cada tarjeta se le escribe a la sesión, se aprueban o rechazan sus permisos, se contestan sus preguntas y se archiva. El tablero gestiona; las sesiones corren en su máquina, independientes, y siguen igual si el tablero se cae.

> **Origen del nombre.** Arrancó como puente hacia [Vibe Kanban](https://github.com/BloopAI/vibe-kanban), que retiró su vista de tablero en la v0.1.44. El tablero pasó a ser propio y el nombre quedó.

## Cómo funciona

```
          hooks                        conexión saliente (HTTP + SSE)
sesión ─────────▶ agente (127.0.0.1:13302) ═══════════════════════▶ centro (127.0.0.1:13303) ◀── navegador
   ▲                 │ guarda socket y token                         │ detrás de «tailscale serve»
   └── socket local ─┘ entrega mensajes y decisiones                 │ foto de las sesiones, sin secretos
```

- **Agente**, uno por máquina. Recibe los hooks, guarda los sockets y tokens de mensajería (que nunca salen de la máquina) y abre la conexión con el centro. Entrega los mensajes y devuelve a la sesión las decisiones del tablero.
- **Centro**, uno solo. Junta las sesiones de todas las máquinas, sirve el tablero y reparte los pedidos. Hoy corre en una máquina de la red de Tailscale; como los agentes son los que se conectan, mudarlo a la nube es cambiar una URL y sumar un login.

| Columna | Cuándo |
|---|---|
| Trabajando | la sesión arrancó o le escribiste |
| Te toca | terminó el turno, falló, o pide un permiso o hizo una pregunta que se puede contestar desde acá |
| Terminadas | la sesión se cerró; se ve 24 h |

- **Qué entra:** Claude Code en la terminal (`cli`) o en la app (`claude-desktop`) y Codex en la terminal, cuando la sesión tuvo al menos un prompt o una respuesta.
- **Qué queda afuera:** `claude -p`, el Agent SDK, las tareas programadas, el Codex que lanza Claude, `codex exec` y cualquier sesión con `VK_BRIDGE_IGNORE=1`.
- **Proyecto:** el repo de la carpeta, relativo a `~/Projects` o a `VK_BRIDGE_PROJECTS_ROOT`. Una worktree cae en su repo principal.

### Permisos y preguntas

Dos hooks síncronos le pasan al agente cada pedido de permiso (`PermissionRequest`) y cada pregunta (`AskUserQuestion`), y esperan la respuesta del tablero:

- **Permisos:** el diálogo de la sesión sigue a la vista mientras tanto; **gana la primera respuesta**, la tuya en la sesión o la del tablero.
- **Preguntas:** esperar oculta la pregunta en la sesión, así que solo esperan con la máquina en modo **Fuera**. En **Presente** la pregunta sale en la sesión enseguida y el tablero solo avisa.
- El modo se cambia por máquina en la cabecera del tablero. La espera máxima es `VK_BRIDGE_WAIT_AWAY` (540 s). Si nadie contesta, o el agente o el centro no responden, la sesión sigue como siempre. Nunca se aprueba nada por defecto.

Detalle de lo que se probó en vivo: [docs/notes/hooks-probe.md](docs/notes/hooks-probe.md).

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

## Instalar el agente (en cada máquina, también en la del centro)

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

- Agente: `state.json` (sesiones, con socket y token de mensajería), `agent.json` (máquina, URL del centro, modo) y `agent-token`, todos con permisos 600. Logs en `logs/agent.log`, sin tokens.
- Centro: `hub-machines.json` (nombre y hash de cada token) y `hub-state.json` (la foto de las sesiones y los modos, sin secretos), con permisos 600. Logs en `logs/hub.log`.

## Seguridad

- Agente y centro escuchan solo en 127.0.0.1. El tablero se publica en la red de Tailscale con `tailscale serve` y exige el header de identidad que pone Tailscale, con el login en la lista. Las escrituras exigen JSON y el mismo origen; el texto de las sesiones se dibuja siempre como texto.
- Cada máquina tiene su token. El centro guarda solo el hash, y una máquina no puede tocar sesiones ni pedidos de otra.
- Los sockets y tokens de mensajería nunca salen de su máquina. El contenido de un pedido de permiso sí viaja al centro, recortado a 2.000 caracteres y con lo que parece una clave tapado.
- Riesgo aceptado: un proceso de la propia máquina del centro podría hablarle directo a `127.0.0.1:13303` inventando el header de Tailscale.

## Límites

- A Codex no se le puede escribir ni aprobar desde el tablero.
- El socket de mensajería está documentado para sesiones de la misma máquina, no como API para un tablero externo: es una vía no oficial.
- Una sesión en modo «bypass permissions» retiene los mensajes que llegan de afuera hasta que los aprobás en esa sesión.
- La tarjeta muestra la última respuesta del agente, no el historial completo.
- Una sesión que muere sin cerrarse (proceso matado) queda en su última columna hasta que la archivás.
- El tablero muestra un pedido por sesión. Si una sesión pide dos permisos a la vez, el tablero muestra el último; el anterior sigue en el diálogo de la sesión.
- Sin conexión con el centro, los hooks no esperan: la sesión pregunta como siempre. El modo también se cambia en la máquina: `vk-bridge agent mode present|away`.

## Tests

```bash
cd ~/Tools/vk-bridge && npm test
```

## Licencia

MIT. Ver [LICENSE](LICENSE).
