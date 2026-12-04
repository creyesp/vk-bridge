#!/usr/bin/env bash
# Hook de vk-bridge: manda el evento de la sesión al agente local. Nunca traba la sesión.
# Uso: vk-hook.sh claude|codex [decision|verify|rule]   (el JSON del hook llega por stdin)
# Con «decision» espera la respuesta del agente e imprime el JSON de la decisión; sin respuesta, no imprime nada.
agent="${1:-claude}"
mode="${2:-event}"
# El puerto sale del archivo agent-port del clon de este usuario (si varios usuarios de la máquina tienen su agente).
PORT_FILE="$(cd "$(dirname "$0")/../../.." 2>/dev/null && pwd)/agent-port"
port=13302; [ -f "$PORT_FILE" ] && p="$(tr -dc '0-9' < "$PORT_FILE")" && [ -n "$p" ] && port="$p"
AGENT_URL="${VK_BRIDGE_AGENT_URL:-http://127.0.0.1:$port}"
[ -d /opt/homebrew/bin ] && PATH="/opt/homebrew/bin:$PATH"
input="$(cat 2>/dev/null)"
[ -z "$input" ] && exit 0
# «rule»: al arrancar la sesión, le explica qué son los mensajes del tablero y cómo se verifican.
if [ "$mode" = "rule" ]; then
  jq -n --rawfile r "$(dirname "$0")/rule.md" '{hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $r}}' 2>/dev/null
  exit 0
fi
# «verify»: un prompt que trae la marca del tablero se verifica con el agente; lo tipeado no paga nada.
if [ "$mode" = "verify" ]; then
  # También lo que trae la marca o un veredicto en el medio: es un intento de imitar al tablero y el agente lo marca así.
  printf '%s' "$input" | jq -r '.prompt // empty' 2>/dev/null | grep -qF -e '[vk n=' -e 'vk-verificación' || exit 0
  out="$(printf '%s' "$input" | curl -s --connect-timeout 1 --max-time 4 -w '\n%{http_code}' -X POST -H 'content-type: application/json' --data-binary @- "$AGENT_URL/verify" 2>/dev/null)"
  code="${out##*$'\n'}"; body="${out%$'\n'*}"
  [ "$code" = "200" ] && printf '%s' "$body" | jq -c '{hookSpecificOutput: {hookEventName: "UserPromptSubmit", additionalContext: .context}}' 2>/dev/null
  exit 0
fi
codex_exec=""
if [ "$agent" = "codex" ]; then
  case " $(ps -o args= -p "$PPID" 2>/dev/null) " in *" exec "*) codex_exec="1";; esac
fi
payload="$(printf '%s' "$input" | jq -c \
  --arg agent "$agent" \
  --arg entrypoint "${CLAUDE_CODE_ENTRYPOINT:-}" \
  --arg claudecode "${CLAUDECODE:-}" \
  --arg ignore "${VK_BRIDGE_IGNORE:-}" \
  --arg sock "${CLAUDE_CODE_MESSAGING_SOCKET:-}" \
  --arg tok "${CLAUDE_CODE_MESSAGING_TOKEN:-}" \
  --arg cexec "$codex_exec" \
  --arg uid "$(id -u)" \
  '. + {agent: $agent, env: {entrypoint: $entrypoint, claudecode: $claudecode, ignore: $ignore, messagingSocket: $sock, messagingToken: $tok, codexExec: $cexec, uid: $uid}}' 2>/dev/null)" || exit 0
[ -z "$payload" ] && exit 0
if [ "$mode" = "decision" ]; then
  wait_s="${VK_BRIDGE_WAIT_AWAY:-540}"
  out="$(printf '%s' "$payload" | curl -s --connect-timeout 1 --max-time "$((wait_s + 10))" -w '\n%{http_code}' -X POST -H 'content-type: application/json' --data-binary @- "$AGENT_URL/decision" 2>/dev/null)"
  code="${out##*$'\n'}"; body="${out%$'\n'*}"
  [ "$code" = "200" ] && [ -n "$body" ] && printf '%s' "$body"
  exit 0
fi
send() { printf '%s' "$payload" | curl -s -o /dev/null --max-time 1 -X POST -H 'content-type: application/json' --data-binary @- "$AGENT_URL/events" >/dev/null 2>&1; }
# Codex corta SessionEnd al segundo: el envío va en segundo plano y el hook vuelve enseguida.
if [ "$agent" = "codex" ]; then send & disown; else send; fi
exit 0
