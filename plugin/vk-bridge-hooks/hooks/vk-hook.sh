#!/bin/zsh -f
# Hook de vk-bridge: manda el evento de la sesión al puente local. Nunca traba la sesión.
# Uso: vk-hook.sh claude|codex   (el JSON del hook llega por stdin)
agent="${1:-claude}"
input="$(cat 2>/dev/null)"
[ -z "$input" ] && exit 0
codex_exec=""
if [ "$agent" = "codex" ]; then
  case " $(ps -o args= -p $PPID 2>/dev/null) " in *" exec "*) codex_exec="1";; esac
fi
JQ=/opt/homebrew/bin/jq; [ -x "$JQ" ] || JQ=jq
payload="$(print -r -- "$input" | "$JQ" -c \
  --arg agent "$agent" \
  --arg entrypoint "${CLAUDE_CODE_ENTRYPOINT:-}" \
  --arg claudecode "${CLAUDECODE:-}" \
  --arg ignore "${VK_BRIDGE_IGNORE:-}" \
  --arg sock "${CLAUDE_CODE_MESSAGING_SOCKET:-}" \
  --arg tok "${CLAUDE_CODE_MESSAGING_TOKEN:-}" \
  --arg cexec "$codex_exec" \
  '. + {agent: $agent, env: {entrypoint: $entrypoint, claudecode: $claudecode, ignore: $ignore, messagingSocket: $sock, messagingToken: $tok, codexExec: $cexec}}' 2>/dev/null)" || exit 0
[ -z "$payload" ] && exit 0
send() { print -r -- "$payload" | curl -s -o /dev/null --max-time 1 -X POST -H 'content-type: application/json' --data-binary @- http://127.0.0.1:13302/events >/dev/null 2>&1; }
# Codex corta SessionEnd al segundo: el envío va en segundo plano y el hook vuelve enseguida.
if [ "$agent" = "codex" ]; then send &! else send; fi
exit 0
