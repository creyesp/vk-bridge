import type { Agent } from "./types.ts";

const PREFIX: Record<Agent, string> = { claude: "[Claude] ", codex: "[Codex] " };

function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : chars.slice(0, max - 1).join("") + "…";
}

/** El texto que escribió la persona, sin los bloques <system-reminder> que la app agrega al prompt. */
export function meaningfulText(text: string | undefined): string {
  return (text ?? "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, " ").replace(/\s+/g, " ").trim();
}

export function titleFor(e: { agent: Agent; session_title?: string; prompt?: string; session_id: string }): string {
  const raw = meaningfulText(e.session_title) || meaningfulText(e.prompt);
  const body = raw ? clip(raw, 80) : `Sesión ${e.session_id.slice(0, 8)}`;
  return PREFIX[e.agent] + body;
}

export function descriptionFor(s: {
  agent: Agent; cwd: string; branch?: string; session_id: string;
  origin?: "terminal" | "app"; lastMessage?: string; error?: string;
}): string {
  const resume = s.agent === "claude" ? `claude --resume ${s.session_id}` : `codex resume ${s.session_id}`;
  const lines = [
    `**Agente:** ${s.agent === "claude" ? "Claude Code" : "Codex"}`,
    `**Carpeta:** \`${s.cwd}\``,
    `**Rama:** ${s.branch ?? "—"}`,
    `**Sesión:** \`${s.session_id}\``,
    `**Retomar:** \`cd ${s.cwd} && ${resume}\``,
  ];
  if (s.origin) lines.push(`Puerta: ${s.origin}`);
  if (s.error) lines.push(`Error: ${s.error}`);
  if (s.lastMessage) {
    const chars = [...s.lastMessage];
    const msg = chars.length > 2000 ? chars.slice(0, 2000).join("") + "…" : s.lastMessage;
    lines.push("", "**Última respuesta:**", "", msg);
  }
  lines.push("", "_Tarjeta sincronizada por vk-bridge._");
  return lines.join("\n");
}
