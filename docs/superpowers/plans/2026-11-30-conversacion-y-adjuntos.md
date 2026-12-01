# Conversación completa y adjuntos — plan

> Ejecución: Native (superpowers:executing-plans), TDD en cada tarea.

**Objetivo:** que el panel muestre la conversación entera, guardada en el centro, y que se puedan adjuntar archivos.
**Spec:** `docs/superpowers/specs/2026-11-30-conversacion-y-adjuntos-design.md`.

## Restricciones

- Node 24 con TypeScript sin compilar y sin parameter properties.
- Sin dependencias de npm.
- Lo que corre en el navegador va en `src/web/*.js`, como ES modules puros que testea `node --test`.
- La ruta del transcript nunca viaja.
- Las imágenes son solo png, jpeg, gif o webp.
- Todo lo del centro se escribe con permisos 600.

## Tareas

1. **`src/transcript.ts`:** `parseTranscript(lines: string[]): { entries: Entry[]; images: Img[] }`.
   - Entradas: `user`, `assistant`, `thinking` (con `ms`), `tool` (`toolUseId`, `name`, `summary`, `input`), `result` (`toolUseId`, `text`, `images`, `isError`) y `compact`.
   - Todas llevan `uuid`, `at` y `side`.
   - Se saca `<system-reminder>`.
   - Se descartan las líneas meta y las que no son conversación.
   - El texto de las herramientas pasa por `redact` y por un tope de 50.000 caracteres.
   - El id de cada imagen es `<uuid>-<n>`; las que no son de un tipo permitido o pasan de 8 MB se descartan.
2. **`src/agent/transcript-feed.ts`:**
   - `findTranscript(sessionId, cwd, roots)` busca el archivo en `<root>/projects/<cwd codificado>/<sid>.jsonl`.
   - `readNew(path, from, maxBytes)` lee solo líneas completas.
   - `TranscriptFeed` sincroniza con el centro por bytes:
     - `cursors()` al conectar;
     - `POST /agent/transcript {sessionId, fromBytes, toBytes, entries, images}`;
     - un 409 trae los `bytes` del centro y el agente sigue desde ahí.
   - Corre cada 3 s y después de cada hook.
   - El handler guarda `transcriptPath`.
3. **`src/hub/transcripts.ts`:** `TranscriptStore` con `cursors(machine)`, `append(...)`, `read(machine, sid, after, limit)` y `media(machine, sid, id)`.
   - Las rutas del centro:
     - `GET /agent/transcript-cursors`;
     - `POST /agent/transcript`;
     - `GET /api/sessions/:m/:s/transcript`;
     - `GET /api/sessions/:m/:s/media/:id`.
   - Los ids se validan con regex.
4. **Adjuntos:**
   - En el centro:
     - `POST /api/sessions/:m/:s/files` recibe `{name, data}` en base64, con tope de 10 MB, y devuelve un id atado a la máquina por 2 minutos;
     - `message` acepta `attachments` y espera 60 s;
     - `GET /agent/files/:id` solo sirve a la máquina dueña.
   - En el agente:
     - `saveAttachment(dir, sid, name, buf)` usa el nombre saneado y permisos 600;
     - el mensaje suma «Adjunto: <ruta>».
5. **Tablero:**
   - `src/web/markdown.js` arma un árbol a partir del markdown y el tablero lo dibuja con nodos.
   - `src/web/conversation.js` agrupa la conversación en turnos, junta cada herramienta con su resultado y calcula duraciones.
   - El panel muestra la conversación y deja adjuntar por botón y por arrastre.
   - La última respuesta de Codex también se dibuja como markdown.
6. **README, prueba en Chrome y publicación** (con OK de César).
