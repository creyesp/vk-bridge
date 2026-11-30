# vk-bridge multi-máquina — plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: superpowers:subagent-driven-development (recomendada) o superpowers:executing-plans para ejecutar tarea por tarea. Los pasos usan checkbox (`- [ ]`).

**Objetivo:** que un centro (en el Linux) muestre y gestione las sesiones de Claude Code y Codex de todas las máquinas, con un agente por máquina que guarda lo sensible, entrega mensajes y contesta permisos y preguntas.

**Arquitectura:** el código de hoy se parte en dos roles del mismo repo. El **agente** (`src/agent/`) recibe los hooks en `127.0.0.1:13302`, guarda `state.json` con sockets y tokens, y mantiene una conexión saliente con el **centro** (`src/hub/`): POST de estado y un stream SSE de pedidos. El centro guarda una foto sin secretos, sirve el tablero en `127.0.0.1:13303` detrás de `tailscale serve` y reparte pedidos. Los permisos y las preguntas pasan por hooks síncronos que esperan al agente.

**Stack:** Node 24 con TypeScript nativo, `node:http`, `node:test`, sin dependencias npm. Scripts en `bash`. `jq` y `curl`.

**Spec:** [`docs/superpowers/specs/2026-11-30-multi-maquina-design.md`](../specs/2026-11-30-multi-maquina-design.md)

## Restricciones globales

- Sin dependencias npm. Node ≥ 24. Tests con `node --test test/*.test.ts` (y `test/**/*.test.ts` cuando existan subcarpetas: el script `npm test` pasa a `node --test "test/**/*.test.ts"`).
- Todo nombre de código en inglés; todo texto que ve la persona, en español.
- `socket` y `token` de mensajería **nunca** salen del agente: ni en POST al centro, ni en respuestas de la API, ni en logs.
- Puertos: agente `127.0.0.1:13302`, centro `127.0.0.1:13303`. Nada escucha en otra interfaz.
- Variables: `VK_BRIDGE_HUB_URL`, `VK_BRIDGE_ALLOWED_USERS` (logins de Tailscale separados por coma), `VK_BRIDGE_WAIT_AWAY` (segundos, default 540), `VK_BRIDGE_PROJECTS_ROOT` (ya existe), `VK_BRIDGE_IGNORE` (ya existe).
- Modo de máquina: `present` | `away`; de fábrica `present`. Los **permisos** esperan en los dos modos (el diálogo local sigue visible, gana el primero). Las **preguntas** esperan solo en `away`. Un `PermissionRequest` con `tool_name: "AskUserQuestion"` se ignora (204). Ver `docs/notes/hooks-probe.md`.
- Hooks: nunca aprueban por defecto; ante cualquier error salen sin decisión (exit 0, stdout vacío).
- Recorte de pedidos: `inputPreview` a 2.000 caracteres, con enmascarado (Task 3).
- Archivar es del centro, por `machine + sessionId`; el snapshot no lo pisa; vuelve si llega `updatedAt` posterior al archivado.
- Un solo tablero: el agente deja de servir `/`, `/api/*`.

## Foco de revisión

1. **Agente caído o lento con un hook síncrono esperando:** `curl` falla al conectar y el hook sale en < 1 s sin decisión. Test en Task 7 (script con puerto cerrado).
2. **Dos respuestas al mismo pedido** (dos pestañas): gana la primera, la segunda recibe 409 «ya respondido». Test en Task 9.
3. **El centro se reinicia con pedidos en vuelo:** el agente reconecta, manda snapshot, y un hook que esperaba sigue esperando hasta su tope (el pedido reaparece en el tablero porque viaja en el snapshot). Test en Task 6.
4. **Token revocado con la conexión abierta:** el centro cierra el SSE de esa máquina y todo POST siguiente da 401; el agente deja de reintentar más rápido que cada 30 s y lo loguea. Test en Task 8.
5. **Pregunta con multi-selección y preguntas repetidas:** las etiquetas se unen con `", "` y la clave es el texto exacto de la pregunta. Test en Task 4.

---

### Task 1: Prueba en vivo de los hooks (compuerta)

Esta tarea **frena todo el plan si falla** (decisión de César). Necesita a César: el ejecutor prepara el entorno y le pide que abra las sesiones.

**Files:**
- Create: `spike/hooks-probe/.claude-plugin/plugin.json`, `spike/hooks-probe/hooks/hooks.json`, `spike/hooks-probe/probe.sh`, `spike/marketplace/.claude-plugin/marketplace.json`
- Create: `docs/notes/hooks-probe.md` (resultado)

- [ ] **Step 1:** `probe.sh <evento>`: guarda stdin en `/tmp/vk-probe/<evento>-<epoch>.json`, y espera hasta 120 s a que exista `/tmp/vk-probe/answer` con `allow`, `deny`, `none` o `answer:<etiqueta>`. Con `allow`/`deny` imprime el JSON de `PermissionRequest` del spec; con `answer:` imprime el de `PreToolUse` con `updatedInput.answers` armado con la primera pregunta del input; con `none` o al vencer, sale 0 sin stdout. Borra `answer` al usarlo.
- [ ] **Step 2:** `hooks.json` del probe: `PermissionRequest` (sin matcher) y `PreToolUse` con `"matcher": "AskUserQuestion"`, ambos `timeout: 600`, sin `async`.
- [ ] **Step 3:** instalarlo **solo con alcance de proyecto** en una carpeta de prueba `~/vk-probe-project` (`git init` vacío): `claude plugin marketplace add <repo>/spike/marketplace` y `claude plugin install vk-hooks-probe@vk-probe --scope project` corridos desde esa carpeta. No tocar la configuración global.
- [ ] **Step 4:** pedirle a César que abra en `~/vk-probe-project` una sesión en la **terminal** y otra en la **app de escritorio**, y en cada una: (a) que pida `touch x` (permiso de Bash); (b) que pida «preguntame con AskUserQuestion entre A y B». El ejecutor escribe `answer` en cada caso. Casos a registrar:
  - permiso con `allow` → corre sin diálogo;
  - permiso con `deny` → no corre y Claude ve el motivo;
  - permiso con `none` → aparece el diálogo local de siempre;
  - permiso esperando 3 minutos y después `allow` → la sesión sigue bien;
  - pregunta con `answer:A` → Claude recibe A sin mostrar la pregunta;
  - pregunta con `none` → aparece la pregunta local de siempre.
  Expected: los 6 casos se comportan así en terminal y en app.
- [ ] **Step 5:** escribir el resultado en `docs/notes/hooks-probe.md` (qué pasó en cada caso y en cada puerta, versión de Claude Code). Desinstalar el probe (`claude plugin uninstall … --scope project`, `marketplace remove`) y borrar `~/vk-probe-project`.
- [ ] **Step 6:** si algún caso falla: **parar el plan** y llevarle el resultado a César. Si todos pasan, commit.

```bash
git add spike docs/notes/hooks-probe.md && git commit -m "Prueba en vivo de PermissionRequest y AskUserQuestion"
```

### Task 2: Scripts portables a Linux

**Files:**
- Modify: `plugin/vk-bridge-hooks/hooks/vk-hook.sh` (pasa a `#!/usr/bin/env bash`), `bin/vk-bridge` (a `bash`)
- Test: `test/scripts.test.ts`

**Interfaces:**
- Produces: `vk-hook.sh <claude|codex>` igual que hoy pero en bash; `jq` y `curl` desde el `PATH` (con `/opt/homebrew/bin` agregado al `PATH` si existe); el puerto sale de `VK_BRIDGE_AGENT_URL` (default `http://127.0.0.1:13302`).

- [ ] **Step 1: test en rojo** `test/scripts.test.ts`: `vk-hook.sh manda el evento al puerto de VK_BRIDGE_AGENT_URL` — levanta un `http.createServer` efímero que guarda el body, corre el script con `spawnSync("bash", [hook, "claude"], {input: '{"session_id":"s","hook_event_name":"Stop","cwd":"/x"}', env: {...process.env, VK_BRIDGE_AGENT_URL: url, CLAUDE_CODE_ENTRYPOINT: "cli"}})` y asserta `body.agent === "claude"`, `body.env.entrypoint === "cli"`. Segundo test: `vk-hook.sh sale 0 y rápido con el agente caído` — URL a un puerto cerrado, `status === 0` y duración < 1500 ms.
- [ ] **Step 2:** correr `node --test test/scripts.test.ts` → FAIL (el script usa el puerto fijo).
- [ ] **Step 3:** reescribir en bash: `print -r --` → `printf '%s'`, `&!` → `& disown`, `ps -o args= -p $PPID` se mantiene (existe en Linux), puerto desde `VK_BRIDGE_AGENT_URL`. Con `set -o pipefail` no: el hook nunca falla. En `bin/vk-bridge`: `${0:A:h:h}` → `$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)`; `lsof` → PID files (`logs/<rol>.pid`) y `kill` del PID guardado si `kill -0` responde.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** commit «Scripts en bash, sin lsof ni rutas de Homebrew».

### Task 3: Tipos compartidos y enmascarado

**Files:**
- Modify: `src/types.ts`
- Create: `src/redact.ts`, `src/public-session.ts`
- Test: `test/redact.test.ts`, `test/public-session.test.ts`

**Interfaces:**
- Produces (en `src/types.ts`):
  - `type MachineMode = "present" | "away"`
  - `type Question = { question: string; header?: string; multiSelect: boolean; options: { label: string; description?: string }[] }`
  - `type Pending = { requestId: string; kind: "permission" | "question"; actionable: boolean; tool: string; description?: string; inputPreview?: string; questions?: Question[]; createdAt: string }`
  - `type Decision = { kind: "permission"; behavior: "allow" | "deny"; message?: string } | { kind: "question"; answers: Record<string, string> }`
- Produces: `redact(text: string, max = 2000): string` en `src/redact.ts`.
- Produces: `type PublicSession = Omit<SessionRecord, "socket" | "token" | "archived"> & { pending?: Pending }` y `publicOf(rec: SessionRecord & { pending?: Pending }): PublicSession` en `src/public-session.ts`.

- [ ] **Step 1: tests en rojo.**
  - `redact` tapa `sk-ant-abc123…`, `ghp_…`, `gho_…`, `AKIAABCDEFGHIJKLMNOP`, `xoxb-…`, y el valor después de `password=`, `token=`, `secret=`, `Authorization: Bearer ` → cada uno queda como `•••`; texto sin secretos queda igual; un texto de 5.000 caracteres queda en 2.000 terminado en `…`.
  - `publicOf` de un registro con `socket`, `token` y `archived` devuelve un objeto **sin esas tres claves** (`assert.ok(!("token" in out))`) y conserva `pending`.
- [ ] **Step 2:** correr → FAIL.
- [ ] **Step 3:** implementar. `redact` con una lista de regex; recorta **después** de enmascarar.
- [ ] **Step 4:** correr → PASS.
- [ ] **Step 5:** commit.

### Task 4: Pedidos pendientes en el agente

**Files:**
- Create: `src/agent/pending.ts`
- Test: `test/agent/pending.test.ts`

**Interfaces:**
- Consumes: `Pending`, `Decision`, `Question`, `MachineMode` (Task 3), `redact`.
- Produces:
  - `pendingFromHook(input: any, now: Date, actionable: boolean): Pending | null` — `PermissionRequest` → `kind: "permission"`, `tool: input.tool_name`, `description: input.tool_input?.description`, `inputPreview: redact(JSON.stringify(input.tool_input))`; `PreToolUse` con `tool_name === "AskUserQuestion"` → `kind: "question"`, `questions: input.tool_input.questions`; cualquier otro → `null`. `requestId` = `crypto.randomUUID()`.
  - `hookOutput(input: any, d: Decision): object` — permiso: `{hookSpecificOutput:{hookEventName:"PermissionRequest",decision:{behavior, message?}}}`; pregunta: `{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"allow",updatedInput:{...input.tool_input, answers}}}`.
  - `class PendingRegistry { wait(sessionId: string, p: Pending, ms: number): Promise<Decision | null>; resolve(requestId: string, d: Decision): "ok" | "unknown"; current(sessionId: string): Pending | undefined; clear(sessionId: string): void }` — `wait` resuelve `null` al vencer `ms` y limpia; `resolve` de un id ya resuelto o vencido da `"unknown"`.
  - `answersFor(questions: Question[], chosen: Record<string, string[]>): Record<string, string>` — une con `", "`.

- [ ] **Step 1: tests en rojo:** `pendingFromHook` para los dos tipos y para `PreToolUse` de `Bash` (→ `null`); `hookOutput` de pregunta conserva `questions` del input y agrega `answers`; `wait` + `resolve` devuelve la decisión; `wait` con 50 ms devuelve `null` y `current` queda vacío; segundo `resolve` del mismo id → `"unknown"`; `answersFor` con multi-selección `["A","C"]` → `"A, C"`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit.

### Task 5: Servidor del agente

**Files:**
- Create: `src/agent/server.ts`, `src/agent/config.ts`
- Modify: `src/server.ts` (se reduce a reexportar o se borra; el tablero se muda al centro en Task 9)
- Test: `test/agent/server.test.ts` (los casos de hooks de `test/server.test.ts` se mueven acá; los del tablero, a Task 9)

**Interfaces:**
- Consumes: `State`, `handleEvent`, `HandlerDeps`, `deliverMessage`, `PendingRegistry`, `pendingFromHook`, `hookOutput`, `publicOf`.
- Produces:
  - `config.ts`: `type AgentConfig = { machine: string; hubUrl?: string; mode: MachineMode }`; `loadAgentConfig(dir): AgentConfig` (lee `agent.json`; default `{machine: os.hostname(), mode: "present"}`), `saveAgentConfig(dir, c)` (600); `readAgentToken(dir): string | undefined` (archivo `agent-token`, 600).
  - `startAgentServer(o: { port?: number; state: State; deps: HandlerDeps; pending: PendingRegistry; getMode: () => MachineMode; waitAwayMs: number; onChange: (s: PublicSession) => void; log?: (m: string) => void })` → `{ address, close }`.
  - Rutas: `GET /health`; `POST /events` (igual que hoy: sin `Origin`, 202, `handleEvent`, y después `onChange(publicOf(rec))` con `pending: pending.current(id)`); `POST /decision` (sin `Origin`; body = input del hook + `agent` + `env`):
    - si `shouldTrack` es falso o `pendingFromHook` da `null` → `204`;
    - `PermissionRequest` con `tool_name === "AskUserQuestion"` → `204` (Task 1, hallazgo 3);
    - pregunta en `present`: registra el pedido con `actionable: false` (sin esperar; se borra en el próximo `/events` de esa sesión), `onChange`, `204`;
    - permiso (cualquier modo) o pregunta en `away`: `wait(id, p, waitAwayMs)`, `onChange` al abrir y al cerrar; con decisión → `200` y el JSON de `hookOutput`; sin decisión → `204`;
    - si el hook corta la conexión antes (Claude lo cancela porque contestaste en la sesión), el pedido se borra (`req.on("close")`) y `onChange`;
    - todo `/events` de la sesión con `hook_event_name` `PostToolUse` o `Stop` borra el pedido de permiso que quedara (respaldo si Claude no cancela el hook).
  - Exporta también `deliverToSession(state, sessionId, text, deliver, now)` con la lógica de mensaje de hoy (409 «la sesión no acepta mensajes», «sesión cerrada» marca `ended`, guarda los últimos 5) para que la use el link (Task 6).
- El `Host` permitido sigue siendo solo `127.0.0.1:<port>` y `localhost:<port>`. `GET /` y `/api/*` → 404.

- [ ] **Step 1: tests en rojo:** `/events` llama `onChange` con un objeto sin `token`; pregunta en `present` responde 204 al instante y `onChange` recibe `pending.actionable === false`; permiso en `present` queda esperando con `actionable: true`; `PermissionRequest` de `AskUserQuestion` → 204; cerrar el request del hook borra el pedido; un `/events` `PostToolUse` borra el pedido de permiso; `/decision` en `away` queda abierto, `pending.resolve(requestId, {kind:"permission",behavior:"allow"})` y la respuesta es 200 con `hookSpecificOutput.decision.behavior === "allow"`; en `away` con `waitAwayMs: 50` → 204; `/decision` con `Origin` → 403; `GET /api/board` → 404.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS (con los tests viejos de hooks movidos). **Step 5:** commit.

### Task 6: Link del agente con el centro

**Files:**
- Create: `src/agent/link.ts`, `src/sse.ts`
- Test: `test/agent/link.test.ts`, `test/sse.test.ts`

**Interfaces:**
- Produces (`src/sse.ts`): `parseSse(onEvent: (e: {event: string; data: string}) => void): (chunk: string) => void` (acumula, separa por línea en blanco, ignora comentarios `:`); `writeSse(res, event: string, data: unknown): void`.
- Produces (`src/agent/link.ts`):
  - `type HubCommand = { id: string; type: "message"; sessionId: string; text: string } | { id: string; type: "decision"; sessionId: string; requestId: string; decision: Decision } | { id: string; type: "set-mode"; mode: MachineMode }`
  - `type CommandResult = { ok: true } | { ok: false; reason: string }`
  - `class HubLink { constructor(o: { hubUrl: string; token: string; machine: string; snapshot: () => { mode: MachineMode; sessions: PublicSession[] }; handle: (c: HubCommand) => Promise<CommandResult>; log?: (m: string) => void; fetchImpl?: typeof fetch; backoff?: (attempt: number) => number }); start(): void; stop(): void; push(s: PublicSession): void }`
  - Ciclo: `GET {hub}/agent/commands` con `Authorization: Bearer`, `accept: text/event-stream`; al recibir el evento `hello` manda `POST /agent/snapshot` `{machine, mode, sessions}`; cada `command` → `handle` → `POST /agent/commands/:id/result`. `push` hace `POST /agent/sessions` `{session}` (si no hay conexión, lo descarta: el próximo snapshot lo cubre). Al cortarse: reintenta con `backoff(n)` (default `min(30000, 1000 * 2^n)`); con 401 espera 30 s fijos y loguea «token rechazado».
- En `src/agent/main.ts` (Task 10) `handle` mapea: `message` → `deliverToSession`; `decision` → `pending.resolve` (`"unknown"` → `{ok:false, reason:"el pedido ya no está"}`); `set-mode` → guarda en `agent.json`, responde ok y `push` de todas las sesiones no es necesario (el centro ya guarda el modo).

- [ ] **Step 1: tests en rojo:** `parseSse` con un evento partido en dos chunks entrega uno solo; `HubLink` contra un centro falso (`http.createServer` efímero): manda snapshot después de `hello`; ejecuta un `command` y postea el resultado; al cerrar el centro y volver a abrirlo en el mismo puerto, reconecta y vuelve a mandar snapshot (backoff de 10 ms en el test) — Foco 3; con 401 no reintenta antes de lo indicado (backoff inyectado registra la espera de 30000).
- [ ] **Step 2:** FAIL. **Step 3:** implementar con `fetch` y `res.body.getReader()`. **Step 4:** PASS. **Step 5:** commit.

### Task 7: Hook de decisión

**Files:**
- Modify: `plugin/vk-bridge-hooks/hooks/vk-hook.sh`, `plugin/vk-bridge-hooks/hooks/hooks.json`
- Test: `test/scripts.test.ts`

**Interfaces:**
- Produces: `vk-hook.sh claude decision` arma el mismo payload que hoy y hace `curl -s --connect-timeout 1 --max-time "$((VK_BRIDGE_WAIT_AWAY+10))" POST $VK_BRIDGE_AGENT_URL/decision`; si el código HTTP es 200 imprime el body en stdout; en cualquier otro caso no imprime nada. Siempre `exit 0`.
- `hooks.json` suma `PostToolUse` (async, como los de hoy) y `PermissionRequest` (sin matcher) y `PreToolUse` con `"matcher": "AskUserQuestion"`, los dos con `"command": "\"${CLAUDE_PLUGIN_ROOT}/hooks/vk-hook.sh\" claude decision"` y `"timeout": 600`, **sin** `async`.

- [ ] **Step 1: tests en rojo:** con un servidor falso que responde 200 `{"x":1}`, stdout es `{"x":1}`; con 204, stdout vacío; con el puerto cerrado, stdout vacío, `status 0` y < 1500 ms (Foco 1); `hooks.json` parsea y tiene los dos hooks nuevos sin `async`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit.

### Task 8: Máquinas y tokens en el centro

**Files:**
- Create: `src/hub/machines.ts`, `src/hub/store.ts`
- Test: `test/hub/machines.test.ts`, `test/hub/store.test.ts`

**Interfaces:**
- Produces (`machines.ts`): `type Machine = { name: string; tokenHash: string; revoked: boolean; mode: MachineMode; lastSeen?: string }`; `newToken(): string` (`"vkm_" + 32 bytes base64url`); `hashToken(t): string` (sha256 hex); `machineForToken(machines: Machine[], token: string): Machine | undefined` (compara con `timingSafeEqual`, ignora revocadas).
- Produces (`store.ts`): `class HubStore` persistido en `hub-state.json` (600), con:
  - `addMachine(name): string` (devuelve el token; error si el nombre existe y no está revocado), `revokeMachine(name): boolean`, `machines(): Machine[]`;
  - `applySnapshot(machine, mode, sessions: PublicSession[], now)`: reemplaza las sesiones de esa máquina **conservando `archivedAt`** de cada `sessionId`;
  - `upsert(machine, s: PublicSession, now)`;
  - `archive(machine, sessionId, now): boolean`;
  - `setMode(machine, mode)`, `touch(machine, now)`;
  - `sessions(): HubSession[]` con `type HubSession = PublicSession & { machine: string; archived: boolean }` y `archived = !!archivedAt && archivedAt >= updatedAt`.

- [ ] **Step 1: tests en rojo:** token nuevo valida y su hash es lo único guardado (el archivo no contiene el token); revocado no valida (Foco 4, parte de datos); snapshot después de archivar mantiene archivada la sesión; un `upsert` con `updatedAt` posterior la desarchiva; un snapshot de la máquina A no toca las sesiones de B.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit.

### Task 9: Servidor del centro y tablero

**Files:**
- Create: `src/hub/server.ts`, `src/hub/commands.ts`
- Modify: `src/board-view.ts`, `src/board.html`
- Test: `test/hub/server.test.ts`, `test/board-view.test.ts`

**Interfaces:**
- Consumes: `HubStore`, `machineForToken`, `writeSse`, `HubCommand`, `CommandResult`.
- Produces (`commands.ts`): `class CommandBus { attach(machine: string, res: http.ServerResponse): void; detach(machine): void; connected(machine): boolean; send(machine, cmd: Omit<HubCommand,"id">, timeoutMs = 10000): Promise<CommandResult>; settle(id, r: CommandResult): boolean }` — sin conexión → `{ok:false, reason:"máquina desconectada"}`; vencido → `{ok:false, reason:"sin respuesta de la máquina"}`. Latido `: ping` cada 15 s.
- Produces (`server.ts`): `startHubServer(o: { port?: number; store: HubStore; bus: CommandBus; allowedUsers: string[]; now?: () => Date; log?: (m) => void })`.
  - `/agent/*`: exige Bearer válido (401 si no). `GET /agent/commands` → SSE, manda `event: hello`, `attach` y `touch`; al cerrarse el stream, `detach` (la máquina queda «desconectada»); si llega otra conexión con el mismo token, cierra la anterior. `POST /agent/snapshot`, `POST /agent/sessions`, `POST /agent/commands/:id/result`. Revocar una máquina con conexión abierta la cierra (Foco 4).
  - Tablero (`/`, `/api/*`): `Host` en `{127.0.0.1:<port>, localhost:<port>}` **o** el que manda `tailscale serve` (se acepta si viene `Tailscale-User-Login`); exige `Tailscale-User-Login` en `allowedUsers` (lista vacía → 403 siempre); escrituras solo JSON y con `Origin` igual al del pedido.
  - API: `GET /api/board?project=&agent=&machine=`; `POST /api/sessions/:machine/:id/message {text}`; `POST /api/sessions/:machine/:id/archive`; `POST /api/sessions/:machine/:id/decide {requestId, behavior}`; `POST /api/sessions/:machine/:id/answer {requestId, chosen: Record<string,string[]>}` (usa `answersFor`); `POST /api/machines/:name/mode {mode}` (manda `set-mode` al agente y, con `ok`, `store.setMode`; con la máquina desconectada → «máquina desconectada» y el modo no cambia). El tipo `decision` de `HubCommand` cubre las dos respuestas del spec (`permission-decision` y `question-answer`). Una decisión sobre un `requestId` que ya no es el `pending` actual → 409 «ya respondido» (Foco 2). Tras una decisión ok, el centro borra el `pending` de su copia.
- `board-view.ts`: `boardView(sessions: HubSession[], machines: Machine[], connected: (m) => boolean, now, f: {project?, agent?, machine?})` → `{columns, projects, machines: {name, connected, mode}[]}`; `Card` suma `machine`, `pending?` y `machineConnected`; `canMessage` exige además que la máquina esté conectada. Una sesión con `pending.actionable` va a «Te toca».
- `board.html`: chip de máquina, filtro «Máquina», cabecera con cada máquina (conectada/desconectada y un selector Presente/Fuera), y en la tarjeta con `pending`: permiso → herramienta, descripción, `inputPreview` en `<pre>` y botones «Permitir» / «Rechazar»; pregunta → cada pregunta con sus opciones (radio o checkbox según `multiSelect`) y «Responder»; no accionable → «Pidió permiso en la máquina» sin botones. Todo con `textContent`. Tarjetas de máquinas desconectadas en gris y sin caja de mensaje.

- [ ] **Step 1: tests en rojo** (`test/hub/server.test.ts`, centro con puerto efímero y un agente simulado con `fetch`):
  - sin `Tailscale-User-Login` → 403; con uno fuera de la lista → 403; con lista vacía → 403;
  - `/agent/commands` sin token → 401;
  - snapshot + `GET /api/board` muestra la tarjeta con `machine` y sin `token`;
  - `message`: el centro manda el comando por SSE, el agente simulado postea `ok`, la API devuelve `{ok:true}`; con la máquina desconectada → «máquina desconectada»;
  - `decide` dos veces con el mismo `requestId` → la segunda da 409 (Foco 2);
  - revocar con el SSE abierto cierra el stream y el siguiente POST da 401 (Foco 4).
  - `board-view`: pendiente accionable en «Te toca»; `canMessage` falso con la máquina desconectada; filtro por máquina.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS. **Step 5:** commit.

### Task 10: Arranque, CLI y servicios

**Files:**
- Create: `src/agent/main.ts`, `src/hub/main.ts`, `src/hub/cli.ts`
- Modify: `bin/vk-bridge`, `.gitignore` (`agent.json`, `agent-token`, `hub-state.json`)
- Create: `service/vk-bridge-agent.service`, `service/vk-bridge-hub.service`, `service/com.vk-bridge.agent.plist`, `service/com.vk-bridge.hub.plist` (plantillas con `__DIR__` y `__NODE__`)
- Test: `test/hub/cli.test.ts`

**Interfaces:**
- `src/agent/main.ts`: arma `State`, `PendingRegistry`, config, `startAgentServer` y, si hay `hubUrl` y token, `HubLink` (con `onChange` → `link.push`). Logs en `logs/agent.log`, sin tokens.
- `src/hub/main.ts`: `HubStore` + `CommandBus` + `startHubServer` con `VK_BRIDGE_ALLOWED_USERS`. Logs en `logs/hub.log`.
- `src/hub/cli.ts` `node src/hub/cli.ts add-machine <nombre> | revoke-machine <nombre> | list`: `add-machine` imprime el token **una vez** en stdout con la línea «Guardalo ahora: no se vuelve a mostrar».
- `bin/vk-bridge`:
  - `agent start|stop|status` y `hub start|stop|status` (PID files);
  - `agent join <url>`: lee el token con `read -rs` (sin eco), lo guarda en `agent-token` (600), guarda `hubUrl` y el nombre de máquina (`hostname -s`, o el segundo argumento) en `agent.json`;
  - `hub add-machine|revoke-machine|list` → `cli.ts`;
  - `install-service agent|hub` / `uninstall-service agent|hub`: en Linux copia la unidad a `~/.config/systemd/user/` y hace `systemctl --user enable --now`; en macOS copia el plist a `~/Library/LaunchAgents/` y hace `launchctl bootstrap gui/$(id -u)`; reemplaza `__DIR__` y `__NODE__` (`command -v node`);
  - `start|stop|status` sin rol siguen funcionando como alias de `agent …` (compatibilidad);
  - `install-codex-hooks`/`uninstall-codex-hooks` igual que hoy.

- [ ] **Step 1: test en rojo:** `cli.ts add-machine mac` en un dir temporal imprime un token `vkm_…`, y `hub-state.json` no contiene ese token; `revoke-machine mac` deja `revoked: true`; `add-machine mac` de nuevo con la anterior revocada funciona.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `npm test` → PASS. Además: `bash -n bin/vk-bridge` sin errores.
- [ ] **Step 5:** commit.

### Task 11: Prueba de punta a punta en esta Mac

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** en la Mac: `vk-bridge hub start` (con `VK_BRIDGE_ALLOWED_USERS` del login de César, que se lee de `tailscale status --json` → `.User[...]`), `vk-bridge hub add-machine mac` (el token lo ve solo César en su terminal: pedirle que corra él `agent join http://127.0.0.1:13303` y lo pegue), `vk-bridge agent stop` y `agent start`.
- [ ] **Step 2:** como el centro local no pasa por `tailscale serve`, abrir el tablero con un proxy de prueba no hace falta: los tests ya cubren el header. Para mirar el tablero en el navegador del Mac, correr `tailscale serve --bg http://127.0.0.1:13303` **solo si César lo aprueba** (expone el tablero en la red de Tailscale); si no, la prueba en navegador queda para Task 12.
- [ ] **Step 3:** reinstalar el plugin de hooks (`claude plugin update vk-bridge-hooks@vk-bridge-local` o uninstall + install) para tomar los hooks nuevos. Verificar con esta misma sesión: la tarjeta aparece con la máquina «mac»; mandar un mensaje desde la API; cambiar a `away`, pedir un permiso en una sesión de prueba que abra César, aprobarlo por la API.
- [ ] **Step 4:** README: roles, instalación en cada máquina (`agent join`, `install-service`), centro (`hub add-machine`, `tailscale serve`, `VK_BRIDGE_ALLOWED_USERS`), modo Presente/Fuera, seguridad (header de Tailscale, tokens por máquina, riesgo aceptado del Linux), límites (Codex sin aprobaciones, socket de mensajería no oficial).
- [ ] **Step 5:** commit.

### Task 12: Despliegue en el Linux (con César)

- [ ] **Step 1:** César clona el repo en el Linux (`git clone https://github.com/creyesp/vk-bridge.git ~/Tools/vk-bridge`), instala Node 24, `jq` y `curl`, y Claude Code/Codex si no están.
- [ ] **Step 2:** en el Linux: `vk-bridge install-service hub` con `VK_BRIDGE_ALLOWED_USERS` en la unidad, `tailscale serve --bg http://127.0.0.1:13303`, `vk-bridge hub add-machine linux` y `… add-machine mac` (cada token, una vez, en su terminal).
- [ ] **Step 3:** en cada máquina: `vk-bridge agent join https://<linux>.<tailnet>.ts.net [nombre]`, `install-service agent`, instalar el plugin de hooks y, si usa Codex, `install-codex-hooks` y aprobarlos en `/hooks`.
- [ ] **Step 4:** en la Mac, apagar el centro local de Task 11 (`hub stop`) y re-hacer `agent join` contra el Linux.
- [ ] **Step 5:** recorrido en el navegador real, desde la Mac y desde el Linux: aparecen las sesiones de las dos máquinas con su chip; mensaje a una sesión de cada máquina; en modo Fuera, aprobar un permiso y contestar una pregunta de una sesión de la Mac desde el navegador del Linux; archivar y recargar; apagar el agente de la Mac → sus tarjetas en gris; reiniciar el Linux → todo vuelve solo. Consola sin errores. Desde un dispositivo fuera de la lista de usuarios → 403.
- [ ] **Step 6:** push a `origin/main` del repo público **solo con OK de César**.
