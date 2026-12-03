# «Te toca» se parte en «Decidir» y «Revisar»

**Por qué:** en «Te toca» caían igual la sesión que espera una decisión (una pregunta en el cuadro de cierre de la app, con botones) y la que solo terminó y contó lo que hizo. Piden distinta atención: la primera frena trabajo hasta que contestes; la segunda se lee cuando puedas.

**Qué cambia (decidido con César, 2026-12-03):**
- La columna «Te toca» se dibuja como dos columnas: **Decidir** y **Revisar**. Por dentro el estado sigue siendo el mismo (`In review` / `yours`): no cambian los estados manuales, el arrastre ni los filtros.
- **Decidir:** un permiso o una pregunta pendiente (como hasta ahora) **o** un cuadro de cierre (`wrap_up`) con pregunta (`ask`) al que no le siguió ningún mensaje tuyo.
- **Revisar:** todo lo demás de «Te toca»: terminó su turno y no pide nada.
- Los textos que decían «Necesita tu acción» / «Respondió, te toca» pasan a «Decidir» / «Revisar» (historial, Home y conteos de las coordinadoras).

**Cómo:**
- `summarize` (activity.ts) suma `asks`: el último `wrap_up` tiene `ask` y no hay un mensaje de usuario después.
- El centro marca `asks` en las sesiones en «Te toca» al armar `/api/board` (el resumen ya está cacheado por conversación) y la tarjeta lo lleva.
- `yoursKind` devuelve `action` si hay pendiente o `asks`.

**Enfoques considerados:** un estado nuevo en el modelo (`In review` → dos estados) obligaba a tocar estados manuales, arrastre, agente y hooks para una diferencia que es de presentación; descartado. Leer la pregunta en el navegador no sirve para el tablero, que no baja los transcripts; descartado.

**No-objetivos:** no cambia cómo la sesión vuelve a «Trabajando» ni los avisos.
