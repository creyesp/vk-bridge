# Mensajes por tmux — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un mensaje del tablero a una sesión lanzada por vk llegue como mensaje humano, pegado por tmux; si hay un diálogo abierto, que espere en una cola; y si la sesión se cerró, que la retome.

**Architecture:** El agente decide la ruta de cada mensaje (tmux, retomar o socket). La ruta tmux pasa siempre por una cola por sesión, guardada en el registro, que se vacía de a uno cuando vk no tiene un pedido abierto y la pantalla del tmux muestra el cuadro de texto libre. La cola viaja al tablero dentro del registro público, y el tablero la dibuja con una ✕ y, pasados 10 minutos, con «Mandar por el socket».

**Tech Stack:** Node 24 con TypeScript ejecutado directo (`node --test`), tmux, HTML y JS sin framework en el tablero.

**Spec:** `docs/superpowers/specs/2026-12-07-mensajes-por-tmux-design.md`

## Global Constraints

- Todo cambio llega por PR con squash; nunca a `main` directo.
- El repo es público: ningún dato real en tests ni fixtures (rutas como `/home/user/proyecto`).
- Procesos externos sin shell: `execFile` con cada valor como argumento, como `launchArgs`.
- Las marcas de diálogo distinguen mayúsculas: `Do you want to proceed?`, `Esc to cancel`, `Enter to confirm`, `Enter to select`.
- Tope de cola: 20 mensajes por sesión. Reintento: cada 30 s. Aviso de «No se pudo pegar»: a los 10 minutos sin pedido abierto.
- Pegar: `load-buffer -b vkb-<id8> -` (texto por stdin), `paste-buffer -p -d -b vkb-<id8> -t <tmux>`, 300 ms, `send-keys -t <tmux> Enter`.
- Retomar: `--resume <id> --permission-mode default [--model <m>]`, `-e VK_BRIDGE_AGENT_URL=<agente>`, `systemd-run --scope` en Linux, `CLAUDE_CONFIG_DIR` si la cuenta no es `~/.claude`.
- `/` y `!` al principio no se escapan (decisión de César).
- La entrega por socket con `[vk n=…]` no cambia.
- Textos del tablero: «Se manda cuando contestes el permiso», «Esperando que la sesión esté libre», «No se pudo pegar», «Mandar por el socket», «Retoma la sesión con este mensaje».

## Review Focus

1. **Diálogo que se abre entre la guardia y el pegado.** Si un permiso aparece en esos milisegundos, el texto cae en él. La guardia corre inmediatamente antes de `load-buffer`, nunca antes de esperar algo.
2. **Dos vaciados concurrentes de la misma cola** (un evento y el intervalo a la vez) pegarían el mismo mensaje dos veces. El vaciado por sesión es exclusivo.
3. **Mensaje cancelado mientras se pega.** La ✕ sobre un mensaje que ya salió responde «ya se mandó», sin romper.
4. **Reinicio del agente con cola llena.** La cola se carga del estado y el intervalo la vacía sin otro evento.
5. **Retomar una sesión cuyo proceso sigue vivo** (tmux muerto, pero `claude --resume <id>` abierto en otra terminal). El chequeo con `ps` lo frena con «la sesión sigue abierta en otro lado».

---

### Task 1: Reconocer la pantalla libre

**Files:**
- Create: `src/agent/screen.ts`
- Test: `test/agent/screen.test.ts` (usa `test/fixtures/claude-screens/*.txt`)

**Interfaces:**
- Produces: `screenIsFree(capture: string): boolean`; `DIALOG_MARKS: readonly string[]`.

- [ ] **Step 1: Tests en rojo.** `idle.txt` → true; `busy.txt` → true; `permission.txt` → false; `trust-folder.txt` → false; `""` → false; una captura con el cuadro de texto y `Esc to cancel` → false; una línea `❯ 1. Yes` sin `─` arriba y abajo → false.
- [ ] **Step 2:** `node --test test/agent/screen.test.ts` — Expected: FAIL, el módulo no existe.
- [ ] **Step 3: Implementar.** Mirar solo las últimas 30 líneas. Libre = ninguna marca de `DIALOG_MARKS` (comparación con mayúsculas) y alguna línea que empieza con `❯` (después de espacios) con una línea hecha solo de `─` inmediatamente arriba y otra inmediatamente abajo.
- [ ] **Step 4:** el mismo comando — Expected: PASS.
- [ ] **Step 5: Commit** «Agente: reconocer la pantalla libre de Claude Code».

### Task 2: Pegar por tmux

**Files:**
- Create: `src/agent/tmux.ts`
- Test: `test/agent/tmux.test.ts`

**Interfaces:**
- Produces:
  - `type Run = (file: string, args: string[], input?: string) => Promise<{ code: number; stdout: string }>`
  - `tmuxAlive(run: Run, tmuxBin: string, target: string): Promise<boolean>` (`has-session -t`)
  - `capture(run: Run, tmuxBin: string, target: string): Promise<string>` (`capture-pane -p -t`)
  - `pasteAndSend(run: Run, tmuxBin: string, target: string, sessionId: string, text: string, sleep?: (ms: number) => Promise<void>): Promise<{ ok: true } | { ok: false; reason: string }>`
  - `realRun: Run` (con `execFile`, sin shell, timeout 5 s, `input` por stdin)

- [ ] **Step 1: Tests en rojo** con un `Run` falso que anota las llamadas:
  - `pasteAndSend` llama, en orden, `load-buffer -b vkb-<id8> -` con el texto como `input`, después `paste-buffer -p -d -b vkb-<id8> -t <target>`, después espera 300 ms, después `send-keys -t <target> Enter`.
  - Un texto que empieza con `-` o con `;` viaja solo como `input`, nunca como argumento.
  - Si `load-buffer` devuelve código ≠ 0 → `{ok: false}` y no se llama `send-keys`.
  - `tmuxAlive` → true con código 0, false con 1.
- [ ] **Step 2:** `node --test test/agent/tmux.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** el mismo comando — Expected: PASS.
- [ ] **Step 5: Commit** «Agente: pegar un mensaje en un tmux».

### Task 3: Cola de mensajes y ruta tmux

**Files:**
- Modify: `src/state.ts` (campo `queued` en `SessionRecord` y en `normalize`)
- Create: `src/agent/queue.ts`
- Modify: `src/agent/server.ts` (`deliverToSession` decide la ruta; los eventos disparan el vaciado)
- Modify: `src/agent/main.ts` (crear la cola, intervalo de 30 s, vaciar al resolverse o vencer un pedido)
- Test: `test/agent/queue.test.ts`, y casos nuevos en `test/agent/server.test.ts`

**Interfaces:**
- Consumes: `screenIsFree` (Task 1); `tmuxAlive`, `capture`, `pasteAndSend`, `Run` (Task 2).
- Produces:
  - `type QueuedMessage = { id: string; text: string; at: string }`; `SessionRecord.queued?: QueuedMessage[]`
  - `class MessageQueue` con constructor `(deps: { state: State; pending: { count(sessionId: string): number }; run: Run; tmuxBin?: string; now: () => Date; sleep?: (ms: number) => Promise<void>; onChange: (sessionId: string) => void })` y:
    - `enqueue(sessionId: string, text: string): { ok: true; queued: true } | { ok: false; reason: string }`
    - `drain(sessionId: string): Promise<void>`
    - `drainAll(): Promise<void>`
    - `cancel(sessionId: string, id: string): { ok: true } | { ok: false; reason: string }`
    - `take(sessionId: string, id: string): QueuedMessage | null` (lo saca de la cola; lo usa Task 5)
  - `deliverToSession(...)` gana un parámetro opcional `queue?: MessageQueue`, y su resultado `{ ok: true; queued?: true }`.

- [ ] **Step 1: Tests en rojo de `MessageQueue`** (estado en una carpeta temporal, `Run` falso que responde `has-session`, `capture-pane` con el contenido de una fixture, y el resto con código 0):
  - Con `idle.txt` y sin pedido: `enqueue` + `drain` pega una vez; la cola queda vacía; `rec.messages` termina con `{ok: true}` y el texto.
  - Con `permission.txt`: no pega y el mensaje sigue en la cola. Al cambiar a `idle.txt` y volver a llamar `drain`, pega.
  - Con `pending.count = 1` y `idle.txt`: no pega.
  - Tres mensajes: salen en orden. Entre uno y otro se vuelve a capturar la pantalla.
  - El mensaje 21 → `{ok: false, reason: "hay demasiados mensajes esperando"}`.
  - Dos `drain` a la vez pegan cada mensaje una sola vez.
  - `has-session` con código 1: los mensajes en cola pasan a `rec.messages` con `{ok: false, reason: "la sesión se cerró antes de mandarlo"}` y la sesión queda `ended`.
  - `cancel` saca el mensaje; `cancel` de un id que ya no está → `{ok: false, reason: "ya se mandó"}`.
  - Una cola guardada en el estado se carga al crear el `State` de nuevo, y `drainAll` la vacía.
- [ ] **Step 2: Tests en rojo de la ruta en `server.test.ts`:**
  - Con `rec.tmux` vivo, `deliverToSession` devuelve `{ok: true, queued: true}` y no llama al socket.
  - Sin `rec.tmux`, usa el socket con `[vk n=…]` como hoy.
- [ ] **Step 3:** `npm test` — Expected: fallan solo los tests nuevos.
- [ ] **Step 4: Implementar.**
  - El vaciado por sesión es exclusivo: una promesa en curso por `sessionId`, y un `drain` que llega mientras tanto la reusa y vuelve a correr al terminar.
  - La guardia (pedido abierto y pantalla) corre justo antes de cada `pasteAndSend`.
  - `enqueue` llama a `drain` sin esperarlo.
  - En `server.ts`, después de manejar un evento de la sesión principal (`PostToolUse`, `Stop`, `StopFailure`, `UserPromptSubmit`), se llama a `queue.drain(sessionId)`.
  - En `main.ts`, el vaciado corre cuando un pedido de `PendingRegistry` se resuelve o vence, y en un `setInterval(drainAll, 30_000).unref()`.
- [ ] **Step 5:** `npm test` — Expected: todo PASS.
- [ ] **Step 6: Commit** «Agente: cola de mensajes que se pegan por tmux cuando la sesión está libre».

### Task 4: Retomar una sesión cerrada

**Files:**
- Modify: `src/agent/launch.ts` (`resumeArgs`)
- Modify: `src/agent/server.ts` (ruta «retomar» en `deliverToSession`)
- Modify: `src/agent/main.ts` (pasar un `resume` a `deliverToSession`)
- Modify: `src/public-session.ts` (`canMessage`)
- Test: `test/agent/launch.test.ts`, `test/agent/server.test.ts`, `test/public-session.test.ts`

**Interfaces:**
- Consumes: `tmuxAlive` (Task 2), `parseProcs` de `detect.ts`, `accountOf` de `public-session.ts`, `MODELS` y `cleanEnv` de `launch.ts`.
- Produces:
  - `resumeArgs(r: { sessionId: string; cwd: string; prompt: string; model?: string; configDir?: string }, home: string, bins: { tmux?: string; claude?: string; agentUrl?: string; scope?: string }): LaunchArgs`
  - `lastModel(transcriptLines: string[]): string | undefined` (en `launch.ts`): el `message.model` del último mensaje del asistente, si está en `MODELS`
  - `canMessage(r)` pasa a: `agent === "claude"` y (`!ended && status !== "Done" && socket`, o `ended && tmux`)

- [ ] **Step 1: Tests en rojo:**
  - `resumeArgs` arma `new-session -d -s vkb-<id8> -c <cwd> -e VK_BRIDGE_AGENT_URL=… -- <claude> --resume <id> --permission-mode default --model claude-opus-5-5 <texto>`.
  - Con `configDir`, suma `-e CLAUDE_CONFIG_DIR=<dir>`.
  - Con `scope`, envuelve como `launchArgs`.
  - Rechaza un id que no es UUID, la carpeta fuera del home y el texto vacío, con los mismos motivos que `launchArgs`.
  - `lastModel` toma el último modelo del asistente y descarta uno que no está en `MODELS`.
  - `canMessage` da true para `{agent: "claude", ended: true, tmux: "vkb-…", status: "Done"}` y false sin `tmux`.
  - `deliverToSession` con `rec.ended`, `rec.tmux` muerto y sin proceso: lanza `resumeArgs`, la sesión deja de estar `ended`, y el mensaje queda en `rec.messages` con `ok: true`.
  - Si `parseProcs` encuentra un proceso con ese id: `{ok: false, reason: "la sesión sigue abierta en otro lado"}` y no lanza nada.
- [ ] **Step 2:** `npm test` — Expected: fallan solo los nuevos.
- [ ] **Step 3: Implementar.**
  - La ruta de la sección «Por dónde sale cada mensaje» del spec, en este orden: tmux vivo, después retomar, después socket.
  - Al retomar bien: `rec.ended = false`, `rec.tmux = <nuevo>`, y se guarda el estado.
  - `ps -A -ww -o pid= -o args=` con `execFile`.
- [ ] **Step 4:** `npm test` — Expected: todo PASS.
- [ ] **Step 5: Commit** «Agente: retomar una sesión cerrada al mandarle un mensaje».

### Task 5: Cancelar y mandar por el socket

**Files:**
- Modify: `src/agent/link.ts` (`HubCommand`: `cancel-queued` y `message-socket`, los dos con `sessionId` e `id`)
- Modify: `src/agent/main.ts` (atenderlos)
- Modify: `src/hub/server.ts` (acciones `cancel-queued` y `message-socket` en `/api/sessions/:machine/:id/…`)
- Test: `test/agent/server.test.ts` (agente) y `test/hub/server.test.ts` (centro)

**Interfaces:**
- Consumes: `MessageQueue.cancel` y `MessageQueue.take` (Task 3); `deliverToSession` por la ruta socket.

- [ ] **Step 1: Tests en rojo:**
  - `cancel-queued` saca el mensaje.
  - `message-socket` saca el mensaje de la cola y lo entrega por el socket con `[vk n=…]`.
  - Sobre un id que no está, los dos responden `{ok: false, reason: "ya se mandó"}`.
  - El centro rechaza las dos acciones sin `id` (400) y las reenvía a la máquina con el `id`.
- [ ] **Step 2:** `npm test` — Expected: fallan solo los nuevos.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `npm test` — Expected: todo PASS.
- [ ] **Step 5: Commit** «Cancelar un mensaje en cola o mandarlo por el socket».

### Task 6: La cola en el tablero

**Files:**
- Create: `src/web/queued.js` (decisión pura: qué mostrar de cada mensaje en cola)
- Modify: `src/board.html` (dibujarlo en la conversación; placeholder de sesión que se retoma)
- Modify: `src/hub/server.ts:162` (sumar `queued` a la lista de `/web/<name>.js`)
- Test: `test/web-queued.test.ts` (mismo estilo que `test/web-keys.test.ts`)

**Interfaces:**
- Consumes: `card.queued` (llega solo, por `publicOf`), `card.pending`, `card.ended`, `card.tmux`.
- Produces: `queuedView(card, now: Date): { id: string; text: string; note: string; stuck: boolean }[]`

- [ ] **Step 1: Tests en rojo de `queuedView`:**
  - Con pedido abierto: nota «Se manda cuando contestes el permiso» y `stuck: false`, aunque pasen 10 minutos.
  - Sin pedido: «Esperando que la sesión esté libre». Desde los 10 minutos, `stuck: true` y nota «No se pudo pegar».
  - Sin `queued`, devuelve `[]`.
- [ ] **Step 2:** `npm test` — Expected: fallan solo los nuevos.
- [ ] **Step 3: Implementar `queuedView` y dibujarlo.**
  - Va al final de la conversación, después del último mensaje, en gris, con una ✕ que llama a `cancel-queued`.
  - Con `stuck`, además el botón «Mandar por el socket», que llama a `message-socket`.
  - En una sesión cerrada con `tmux`, el placeholder del composer es «Retoma la sesión con este mensaje».
  - Estilo de la etapa 5: tokens de `tokens.css`, nada de colores sueltos.
- [ ] **Step 4:** `npm test` — Expected: todo PASS.
- [ ] **Step 5: Probar en el navegador** con el hub de revisión (`scratchpad/ux-review.ts`, puerto 13395) y una sesión de prueba en tmux:
  - un mensaje con la sesión quieta llega como humano;
  - con un permiso abierto queda en gris y sale al contestar;
  - la ✕ lo saca;
  - una sesión cerrada se retoma.
- [ ] **Step 6: Commit** «Tablero: mensajes en cola, con cancelar y mandar por el socket».
