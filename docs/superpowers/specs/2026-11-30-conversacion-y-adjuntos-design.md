# Conversación completa y adjuntos — diseño

Fecha: 2026-11-30. Estado: aprobado por César con un cambio: la conversación se manda entera y el centro la guarda, para auditarla aunque la máquina esté apagada o desconectada.

## Para qué

Desde el panel de una sesión, César quiere ver **la conversación entera como en la app de Claude**: sus mensajes con imágenes, las respuestas, cada acción (herramienta, comando, resultado), lo que pensó y cuánto tardó, y las capturas que saca Claude. Y quiere **mandarle a la sesión imágenes y otros archivos** desde el tablero.

## Objetivos

- El panel muestra, en orden y con hora:
  - **Tus mensajes**, con sus imágenes.
  - **Las respuestas de Claude**, en markdown dibujado con nodos del DOM.
  - **«Pensó N s»**, plegado.
  - **Cada acción**, como fila plegable: herramienta, resumen de la entrada (comando, archivo, descripción) y resultado. El resultado muestra texto e imágenes: capturas, archivos leídos.
  - **La duración de cada turno.**
  - **Una línea divisoria** donde la conversación se compactó.
- **Todo queda en el centro:** la conversación se audita desde el tablero aunque la máquina esté apagada o desconectada. Incluye las sesiones que ya existían: al conocer su transcript, el agente manda la historia entera.
- El panel abierto sondea cada 2 s y trae solo lo nuevo. No redibuja mientras escribís.
- Adjuntar archivos (botón y arrastrar):
  - **Tipos:** imágenes (png, jpg, gif, webp), PDF y texto (txt, csv, md, json, código).
  - **Tope:** 10 MB por archivo, 5 por mensaje.
  - El mensaje le llega a la sesión con la ruta de cada archivo, y Claude lo abre con Read.

## Fuera

- **Codex:** su transcript tiene otro formato. Su panel sigue como hoy y muestra «La conversación completa solo está para Claude».
- **Subagentes:** sus pasos se guardan pero el panel no los dibuja todavía (`isSidechain`); se ve la llamada y su resultado.
- **Mandar imágenes como bloque nativo** por el socket: no está documentado. Se manda la ruta, que funciona para cualquier tipo.

## Cómo

- **Agente:**
  - Guarda `transcriptPath` de cada hook en `state.json`. La ruta nunca viaja al centro.
  - Después de cada evento de hook, y cada 5 s mientras haya sesiones vivas, lee lo nuevo del transcript desde el último byte leído. Convierte cada línea en entradas compactas:
    - usuario, respuesta, pensamiento con su duración, uso de herramienta, resultado, compactación;
    - con hora y `uuid`.
  - Cada entrada se limpia antes de salir:
    - el texto de herramientas pasa por `redact` y por un tope de 50.000 caracteres por bloque;
    - las imágenes se separan en archivos aparte, solo png, jpeg, gif o webp y hasta 8 MB.
  - Manda las entradas al centro con `POST /agent/transcript` `{sessionId, from, entries, images}`.
  - El centro contesta hasta dónde tiene cada sesión. Al reconectar, el agente pregunta y sigue desde ahí, así no se pierde nada si estuvo desconectado.
- **Centro:**
  - Guarda la conversación en disco, con permisos 600:
    - el texto en `hub-transcripts/<máquina>/<sessionId>.jsonl`;
    - las imágenes en `hub-media/<máquina>/<sessionId>/<id>`.
  - `GET /api/sessions/:m/:s/transcript?after=N` sirve desde el disco, esté o no conectada la máquina.
  - `GET /api/sessions/:m/:s/media/:id` sirve las imágenes con su tipo y `nosniff`; nunca SVG.
  - Archivar no borra la conversación.
- **Adjuntos:**
  - El tablero sube el archivo al centro, que lo guarda en memoria con un id atado a esa máquina por 2 minutos.
  - El comando `message` lleva `attachments: [{id, name}]`. El agente baja cada archivo por id, con su token, desde `/agent/files/:id`; el centro verifica que sea de esa máquina.
  - Lo guarda en `~/.vk-bridge/inbox/<sessionId>/` (fuera de los repos, permisos 600), con el nombre saneado y sin `..` ni `/`.
  - Agrega al mensaje «Adjunto: <ruta>».

## Decisión (de César)

**La conversación entera viaja al centro y queda guardada ahí**, salidas de herramientas incluidas. Hoy solo viaja el pedido de permiso recortado. `redact` tapa lo que parece una clave, pero un secreto con otra forma pasaría. README: se actualizan «Seguridad», «Límites» y «Dónde quedan las cosas».

## Sesiones viejas

Hasta su próximo evento no tienen `transcriptPath`: el panel dice «La conversación aparece con el próximo evento de la sesión». Con ese evento llega la historia entera.

## Prueba

- **Navegador:** Chrome (Claude in Chrome).
- **Sesión:** una descartable en `vk-probe-project`, primero contra un centro local y después contra el del Linux.
- **Archivos:**
  - PNG, JPG, PDF, `.txt` y `.csv`: Claude tiene que leer cada uno.
  - Uno de más de 10 MB: tiene que rechazarse.
  - Un nombre con espacios y `../`.
- **Captura:** pedirle a la sesión que saque una y la lea, y verla en el panel.
