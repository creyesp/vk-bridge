# vk-bridge

Tablero en vivo de tus sesiones interactivas de **Claude Code** (terminal y app de escritorio) y de **Codex** (terminal): **http://127.0.0.1:13302**. Cada sesión es una tarjeta que se mueve sola de columna, y a las sesiones vivas de Claude Code se les puede escribir desde la tarjeta.

> **Origen del nombre.** Arrancó como puente hacia [Vibe Kanban](https://github.com/BloopAI/vibe-kanban), que retiró su vista de tablero en la v0.1.44. El tablero pasó a ser propio y el nombre quedó.

## Requisitos

- macOS (probado ahí; usa `zsh`, `lsof`, `curl` y `jq`).
- Node 24 o más nuevo (corre TypeScript sin compilar). Sin dependencias de npm.
- Claude Code y, si querés, Codex CLI.

```bash
git clone https://github.com/creyesp/vk-bridge.git ~/Tools/vk-bridge
```

Los comandos de abajo asumen esa carpeta; si lo clonás en otra, cambiá la ruta.

## Cómo funciona

```
claude / codex ──hook──▶ vk-hook.sh ──HTTP──▶ vk-bridge (127.0.0.1:13302) ──▶ state.json
       ▲                                              │
       └──────── socket de mensajería ◀── «Escribirle» en la tarjeta del tablero
```

| Columna | Cuándo |
|---|---|
| Trabajando | la sesión arrancó o le escribiste |
| Te toca | terminó el turno, pide permiso o input, o falló |
| Terminadas | la sesión se cerró; se ve 24 h |

- **Qué entra:** Claude Code abierto en la terminal (`cli`) o en la app (`claude-desktop`) y Codex abierto en la terminal, cuando la sesión tuvo al menos un prompt o una respuesta.
- **Qué queda afuera:**
  - `claude -p`, el Agent SDK, las tareas programadas y las sesiones internas de la app que nunca reciben un prompt;
  - el Codex que lanza Claude (`codex:rescue`) y `codex exec`;
  - las que corren en una carpeta `…/vibe-kanban/worktrees/` (resto de la etapa con Vibe Kanban);
  - cualquier sesión con `VK_BRIDGE_IGNORE=1`.
- **Proyecto:** el repo de la carpeta, relativo a `~/Projects` o a la carpeta que digas en `VK_BRIDGE_PROJECTS_ROOT` (una worktree cae en su repo principal). Se filtra por proyecto y por agente.
- **Tarjeta:**
  - agente y puerta, proyecto, título, rama y hace cuánto se movió;
  - última respuesta (desplegable) y error, si hubo;
  - «Copiar comando para retomar» y «Archivar» (la saca del tablero);
  - en sesiones vivas de Claude Code, la caja **Escribirle** (⌘↩ envía). El mensaje le llega a la sesión como «mensaje de otra sesión»: no aprueba permisos ni ejecuta comandos. La tarjeta muestra «✓ entregado» o el motivo por el que no se pudo.

## Arrancar y parar

El puente no arranca solo: después de reiniciar la Mac hay que correr `start`.

```bash
~/Tools/vk-bridge/bin/vk-bridge start
```

```bash
~/Tools/vk-bridge/bin/vk-bridge status
```

```bash
~/Tools/vk-bridge/bin/vk-bridge stop
```

Si el puente está caído, las sesiones siguen normal (el hook sale al instante) y la tarjeta aparece con el próximo evento.

## Instalar los hooks

Claude Code (terminal y app), con un plugin local:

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

Codex no corre hooks nuevos hasta que los apruebes: abrí `codex`, entrá a `/hooks` y confiá en los de vk-bridge. Hasta entonces, las sesiones de Codex no aparecen en el tablero.

## Desinstalar

```bash
claude plugin uninstall vk-bridge-hooks@vk-bridge-local
```

```bash
claude plugin marketplace remove vk-bridge-local
```

```bash
~/Tools/vk-bridge/bin/vk-bridge uninstall-codex-hooks
```

Después, `vk-bridge stop` y borrar `~/Tools/vk-bridge`.

## Dónde quedan las cosas

- `state.json` (permisos 600): las sesiones, con su socket y token de mensajería (el token nunca sale por la API) y los últimos 5 mensajes enviados.
- `logs/bridge.log`: un renglón por evento y por mensaje, sin tokens.

## Tests

```bash
cd ~/Tools/vk-bridge && npm test
```

Cómo se le escribe a una sesión: [docs/notes/messaging-socket.md](docs/notes/messaging-socket.md).

## Seguridad

Escucha solo en 127.0.0.1. Rechaza requests con un `Host` que no sea `127.0.0.1:13302` o `localhost:13302`, lo que corta el DNS rebinding. Las escrituras de la API exigen JSON y aceptan solo el `Origin` del propio tablero, y los eventos de los hooks rechazan cualquier `Origin`. El tablero escribe todo el texto de las sesiones como texto, nunca como HTML.

## Límites

- A Codex no se le puede escribir desde la tarjeta (sus sesiones son de solo lectura).
- Una sesión en modo «bypass permissions» retiene los mensajes que llegan de afuera hasta que los aprobás en esa sesión. Así lo pide Claude Code.
- La tarjeta muestra la última respuesta del agente, no el historial completo.
- Una sesión que muere sin cerrarse (proceso matado) queda en su última columna hasta que la archivás.

## Licencia

MIT. Ver [LICENSE](LICENSE).
