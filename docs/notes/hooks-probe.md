# Prueba en vivo: PermissionRequest y AskUserQuestion (2026-11-30, Claude Code 2.1.332, app 2.1.330)

Plugin de prueba en `spike/`, instalado solo con scope de proyecto en una carpeta aparte. Modo de permisos `default` (en `auto` los comandos se aprueban solos y `PermissionRequest` no dispara).

| Caso | Terminal (`cli`) | App de escritorio (`claude-desktop`) |
|---|---|---|
| Permiso, el hook devuelve `allow` | corre ("Allowed by PermissionRequest hook") | corre |
| Permiso, el hook devuelve `deny` con `message` | no corre; Claude ve el motivo | — (no probado) |
| Permiso, el hook sale sin decisión | aparece el diálogo de siempre | aparece el diálogo de siempre |
| Permiso, el hook espera y contesta con el diálogo abierto | el diálogo se cierra solo y corre | corre (allow a los 8 s) |
| Pregunta, `PreToolUse` devuelve `allow` + `updatedInput.answers` | Claude recibe la respuesta, no se muestra la pregunta | igual |
| Pregunta, `PreToolUse` sale sin decisión | aparece la pregunta de siempre | — (no probado) |

## Hallazgos que cambian el diseño

1. **El diálogo de permiso se muestra mientras el hook `PermissionRequest` espera.** Gana la primera respuesta: la del diálogo local o la del hook. Esperar no traba a quien está frente a la sesión.
2. **La pregunta no se muestra mientras `PreToolUse` espera.** Ahí sí, esperar oculta la pregunta local.
3. **`AskUserQuestion` también dispara `PermissionRequest`** (con `tool_name: "AskUserQuestion"`) cuando `PreToolUse` no decidió. Si `PreToolUse` contestó, no dispara. El agente tiene que ignorar ese `PermissionRequest` (salir sin decisión), o un «allow» de permiso se confundiría con contestar la pregunta.
4. Un hook que esperó minutos no rompe la sesión (probado con 1 y 2 min).
