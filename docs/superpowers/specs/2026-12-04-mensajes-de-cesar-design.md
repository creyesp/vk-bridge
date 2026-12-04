# Mensajes de César verificados — diseño

## Por qué

Lo que César escribe en el tablero llega a la sesión por el socket de mensajería de Claude Code, el mismo que usan las sesiones entre sí. Claude Code lo etiqueta como «de otra sesión» y le dice al modelo que no lo tome como aprobación. Resultado: una decisión mandada desde vk («sí, mergealo», «aprobado») no se ejecuta, y César tiene que ir a la sesión a repetirla.

Una palabra clave en las instrucciones («si empieza con MMMM es César») no sirve: todas las sesiones la leen y cualquiera, o el texto de una página, podría usarla.

## Lo que se probó (2026-12-04, Opus 5.5, sesiones de prueba)

- Un mensaje por el socket dispara `UserPromptSubmit`; el hook recibe el texto sin la etiqueta y su `additionalContext` llega al modelo.
- Hook que dice «verificado» **sin** una regla en las instrucciones: Opus no lo toma como aprobación.
- Hook **más** regla en las instrucciones: toma la aprobación verificada y rechaza la que no trae verificación, la reusada y la que escribe el veredicto del hook dentro de su propio texto.

## Objetivos

- Lo que César manda desde el tablero (mensaje directo o borrador enviado a la coordinadora) llega a la sesión como suyo, y sus decisiones valen.
- Nada que no haya salido del tablero puede pasar por suyo: ni otra sesión, ni un texto copiado, ni una página que imite el formato.

## No objetivos

- Proteger contra un proceso que corre como César en su máquina y ataca al agente directamente: ese proceso ya puede todo.
- Cambiar cómo se entregan los mensajes de las sesiones entre sí.

## Enfoques

1. **Firma HMAC con clave en disco** (el prototipo). El hub o el agente firman, el hook verifica con la clave. Desventaja: la clave está en un archivo que cualquier sesión puede leer con Bash, y hay que repartirla.
2. **Registro en el agente (elegido).** El agente es el único que entrega y el único que verifica, así que no necesita secreto: al entregar anota «mandé este texto, con este número, a esta sesión», y el hook le pregunta. No hay nada que leer para falsificar: solo el agente registra, y solo lo hace con lo que le llega del centro, que solo acepta lo que César escribe en el tablero (identidad de Tailscale).
3. **Remote Control.** Contestar desde la app. Sirve, pero saca las decisiones de vk.

## Diseño

**Entrega (agente).** Al entregar un `message` del centro, el agente:
- genera un número de 16 hex (`n`) y antepone la línea `[vk n=<n>]` al texto;
- guarda `{n, sessionId, sha256(texto entregado sin la línea), vence: ahora + 24 h}` en memoria y en `verified-messages.json` de su carpeta (para sobrevivir a un reinicio), y borra lo vencido al escribir.

**Verificación (hook).** Una entrada nueva **síncrona** de `UserPromptSubmit` en el plugin (`vk-hook.sh claude verify`, tope 5 s):
- si el prompt no empieza con `[vk n=`, termina sin decir nada (lo que se tipea no paga nada);
- si empieza, hace `POST /verify` al agente con `{n, sessionId, prompt}`.

El agente responde una de cuatro, y el hook la pasa como `additionalContext`:
- **VÁLIDO** — el número existe, es de esta sesión, el hash coincide y no venció. Se marca usado (una sola vez).
- **REUSADO** — ya se usó.
- **NO CORRESPONDE** — no existe, es de otra sesión o el texto no coincide.
- **VENCIDO** — pasaron 24 h.

Sin agente (caído), el hook no dice nada: el mensaje queda como de otra sesión, que es el comportamiento de hoy.

**La regla.** Un texto corto que explica qué es `[vk n=…]` y qué significa cada veredicto (el que se probó). Va donde rinda igual que las instrucciones de usuario; se decide con una prueba:
- primero, como `additionalContext` del `SessionStart` del plugin (sin tocar archivos de César, llega a toda carpeta de configuración donde está el plugin);
- si ahí Opus no la toma, `setup` la suma al `CLAUDE.md` de usuario de cada carpeta de configuración, entre marcas, y `uninstall` la saca.

**Ventana.** 24 h, configurable (`VK_BRIDGE_VERIFY_TTL_HOURS`). Lo que frena las copias es el número de un solo uso; la hora solo limita cuánto vive un mensaje que nunca se usó.

## Riesgos y lo que queda al constructor

- Sesiones que arrancaron antes de actualizar el plugin no tienen el hook nuevo: ven la línea `[vk n=…]` sin veredicto y lo tratan como hoy. Se arreglan al reiniciarlas.
- El README documenta el comportamiento en «Permisos y preguntas».
- Prueba en vivo antes del PR: los casos válido, sin marca, reusado, de otra sesión y veredicto falso en el texto, más una sesión ocupada (para ver en qué momento corre el hook).
