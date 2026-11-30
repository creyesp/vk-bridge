# Socket de mensajería entre sesiones de Claude Code (probado con Claude Code 2.1.332)

## Protocolo confirmado
Conexión a `CLAUDE_CODE_MESSAGING_SOCKET` (Unix socket, p. ej. `/tmp/cc-socks/<pid>.sock`), líneas JSON terminadas en `\n`:

```
{"type":"auth","token":"<CLAUDE_CODE_MESSAGING_TOKEN>"}
{"type":"user","message":{"role":"user","content":"<texto>"}}
```

Fuente del formato: ejemplo embebido en el binario de `claude` (`echo '{"type":"auth",...}'; echo '{"type":"user","message":{"role":"user","content":"hello"}}' | socat - UNIX-CONNECT:…`).

## Observado
- Enviado con node `net` a la sesión propia (proceso hijo, con token): **entregado**; la sesión lo ve como «mensaje de otra sesión».
- El socket **no responde nada** (respuesta vacía); se cierra la conexión del lado cliente. No hay ack: éxito = conectar y escribir sin error.
- Socket inexistente (sesión cerrada) → `ENOENT` al conectar.
- La línea de auth es opcional en macOS según la doc; se manda igual (es la verificación).

## Verificado después
- El puente, que no es hijo de la sesión, entrega con el token.
- Una sesión en modo «bypass permissions» retiene los mensajes de afuera hasta que la persona los aprueba.
