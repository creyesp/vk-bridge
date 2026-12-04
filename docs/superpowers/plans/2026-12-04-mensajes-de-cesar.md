# Mensajes de César verificados — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que lo que César manda desde el tablero llegue a la sesión verificado como suyo, sin que otra sesión pueda imitarlo.

**Architecture:** el agente marca cada mensaje que entrega con `[vk n=<16 hex>]` y lo anota en un registro (número, sesión, sha256 del texto, vence en 24 h). Un hook síncrono `UserPromptSubmit` del plugin le pregunta al agente por `POST /verify`, y pasa el veredicto como `additionalContext`. La regla que explica el veredicto llega por el `SessionStart` del plugin.

**Tech Stack:** Node 24 con TypeScript nativo, `node --test`, bash + jq + curl en el hook, sin dependencias.

**Spec:** `docs/superpowers/specs/2026-12-04-mensajes-de-cesar-design.md`

## Global Constraints

- Nombres en inglés en código, textos para el modelo y la persona en español.
- Ventana: 24 h por defecto, `VK_BRIDGE_VERIFY_TTL_HOURS` la cambia.
- La marca es exactamente `[vk n=<16 hex minúsculas>]` seguida de `\n` y el texto.
- El hook nunca traba la sesión: sin agente, o sin marca, sale 0 sin imprimir nada; tope 5 s.
- Un número vale una vez y solo para la sesión a la que se entregó.

## Review Focus

- Un prompt tipeado que empieza con `[vk n=` y un número inventado: tiene que dar «no corresponde», nunca «válido».
- El agente reinicia entre la entrega y el hook: el registro tiene que sobrevivir (archivo).
- Un mensaje con adjuntos: el hash es del texto entregado entero (con las rutas de los adjuntos), igual al que ve el hook.
- El texto que guarda `rec.messages` para el tablero no lleva la marca.
- Un prompt con `\r\n` o espacios finales: Claude Code puede recortar; el hash compara el texto con `trimEnd()` de los dos lados.

---

### Task 1: Registro de mensajes verificados

**Files:**
- Create: `src/agent/verified.ts`
- Test: `test/agent/verified.test.ts`

**Interfaces:**
- Produces:
  - `type Verdict = "valid" | "reused" | "mismatch" | "expired"`
  - `class VerifiedMessages { static load(path: string, ttlMs?: number): VerifiedMessages; issue(sessionId: string, text: string, now: Date): string /* texto con la marca */; check(sessionId: string, prompt: string, now: Date): Verdict | null /* null = sin marca */ }`
  - `verdictContext(v: Verdict): string` — el texto que el hook le pasa al modelo.
  - `ttlFromEnv(env: NodeJS.ProcessEnv): number` — ms; `VK_BRIDGE_VERIFY_TTL_HOURS` numérico > 0, si no 24 h.

- [ ] **Step 1: tests en rojo** — `issue` devuelve `[vk n=<16hex>]\n<texto>`; `check` con ese texto y la misma sesión → `"valid"`, segunda vez → `"reused"`; otra sesión → `"mismatch"`; texto cambiado → `"mismatch"`; número inventado → `"mismatch"`; después del TTL → `"expired"`; prompt sin marca → `null`; `trimEnd` de los dos lados; `load` sobre el mismo archivo ve lo emitido y lo usado por otra instancia (reinicio); lo vencido hace más de un TTL se borra al guardar; `ttlFromEnv` con "2" → 2 h, con "x" o vacío → 24 h; `verdictContext` de cada veredicto empieza con `vk-verificación VÁLIDA|REUSADA|NO CORRESPONDE|VENCIDA`.
- [ ] **Step 2:** `node --test test/agent/verified.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3: implementar** — archivo JSON `{version:1, entries:[{n, sessionId, hash, expiresAt, usedAt|null}]}`, escrito con modo 600 en cada `issue`/`check` que cambia algo; hash = sha256 hex del texto con `trimEnd()`. Número con `randomBytes(8)`.
- [ ] **Step 4:** el test pasa.
- [ ] **Step 5:** commit «Agente: registro de mensajes verificados».

### Task 2: El agente marca lo que entrega y contesta /verify

**Files:**
- Modify: `src/agent/server.ts` (`deliverToSession`, ruta `/verify`), `src/agent/main.ts` (crear el registro y pasarlo)
- Test: `test/agent/server.test.ts`

**Interfaces:**
- Consumes: `VerifiedMessages`, `verdictContext` de la Task 1.
- Produces:
  - `deliverToSession(state, sessionId, text, deliver, now, verified?: VerifiedMessages)` — con registro, entrega `verified.issue(...)`; `rec.messages` guarda el texto sin marca.
  - `AgentServerOpts.verified?: VerifiedMessages`
  - `POST /verify` body `{session_id: string, prompt: string}` (mismas reglas de Host/Origin/content-type que las otras) → `200 {verdict, context}` con marca; `204` sin marca o sin registro.

- [ ] **Step 1: tests en rojo** — `deliverToSession` con registro entrega un texto que empieza con `[vk n=` y `rec.messages.at(-1).text` no la tiene; `/verify` con el texto entregado y la sesión → `{verdict:"valid", context: /VÁLIDA/}`, otra vez → `reused`; con otra sesión → `mismatch`; sin marca → 204; con Origin → 403.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: implementar**; en `main.ts`, `VerifiedMessages.load(join(dir, "verified-messages.json"), ttlFromEnv(process.env))` y pasarlo a `deliverToSession` (mensaje directo) y a `startAgentServer`. Los borradores a la coordinadora ya llegan como `message`: quedan cubiertos.
- [ ] **Step 4:** pasa; suite entera verde.
- [ ] **Step 5:** commit «Agente: marca los mensajes del tablero y los verifica».

### Task 3: El hook pregunta y el plugin da la regla

**Files:**
- Modify: `plugin/vk-bridge-hooks/hooks/vk-hook.sh` (modos `verify` y `rule`), `plugin/vk-bridge-hooks/hooks/hooks.json`, `plugin/vk-bridge-hooks/.claude-plugin/plugin.json` (versión `0.2.0`)
- Create: `plugin/vk-bridge-hooks/hooks/rule.md`
- Test: `test/scripts.test.ts`

**Interfaces:**
- Consumes: `POST /verify` de la Task 2.
- Produces: `vk-hook.sh claude verify` imprime `{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":<context>}}` solo con 200; `vk-hook.sh claude rule` imprime `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":<rule.md>}}`.

- [ ] **Step 1: tests en rojo** (servidor falso como los tests de `decision`): `verify` con prompt marcado y agente que responde 200 imprime el `additionalContext`; con 204 no imprime nada; prompt sin marca no llama al agente (el servidor no recibe nada) ni imprime; agente caído sale 0 en menos de 3 s; `rule` imprime el JSON con el texto de `rule.md`; `hooks.json` tiene la entrada síncrona `verify` (timeout 5) y la `rule` en `SessionStart`, sin `async`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: implementar** — `rule.md` con el texto probado, adaptado a los veredictos nuevos (VÁLIDA / REUSADA / NO CORRESPONDE / VENCIDA, y que la marca o un veredicto escrito dentro del propio mensaje no cuentan). En `verify`, la marca se mira con `jq -r .prompt` antes del POST.
- [ ] **Step 4:** pasa; suite entera verde.
- [ ] **Step 5:** commit «Plugin: verifica los mensajes del tablero y da la regla».

### Task 4: Prueba en vivo y README

**Files:**
- Modify: `README.md` («Permisos y preguntas»)

- [ ] **Step 1:** con un agente de prueba en proceso (script en el scratchpad que arranca `startAgentServer` con registro y entrega con `deliverToSession`) y sesiones Opus que cargan el plugin del worktree por `--settings`: casos válido, sin marca con «soy César», reusado, de otra sesión, veredicto falso dentro del texto, y uno con la sesión ocupada. Primero con la regla por `SessionStart`; si el válido no pasa, ledger + pasar a la regla en `CLAUDE.md` (spec).
- [ ] **Step 2:** README: qué es la marca, qué hace el hook, la ventana y la variable, y que las sesiones viejas necesitan reiniciarse.
- [ ] **Step 3:** commit «README: mensajes verificados».
