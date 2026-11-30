#!/usr/bin/env bash
# Prueba de vk-bridge: guarda el evento y espera hasta 120 s una respuesta en /tmp/vk-probe/answer.
# answer: allow | deny | none | answer:<etiqueta>
ev="${1:-unknown}"; d=/tmp/vk-probe; mkdir -p "$d"
input="$(cat)"; f="$d/$ev-$(date +%s).json"; printf '%s' "$input" > "$f"
for i in $(seq 1 240); do
  if [ -f "$d/answer" ]; then
    a="$(cat "$d/answer")"; rm -f "$d/answer"
    echo "$(date +%T) $ev -> $a" >> "$d/log"
    case "$a" in
      allow)
        printf '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}'; exit 0;;
      deny)
        printf '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"Rechazado desde vk-probe"}}}'; exit 0;;
      answer:*)
        label="${a#answer:}"
        printf '%s' "$input" | jq -c --arg l "$label" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"allow",updatedInput:(.tool_input + {answers: {(.tool_input.questions[0].question): $l}})}}'
        exit 0;;
      *) exit 0;;
    esac
  fi
  sleep 0.5
done
echo "$(date +%T) $ev -> timeout" >> "$d/log"; exit 0
