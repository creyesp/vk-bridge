// La terminal de una sesión en el tablero: ver la pantalla de su tmux y tipear en ella.
// Solo sesiones que vk lanzó en tmux (`vkb-<id8>`). Sin shell y sin texto como argumento: las teclas van por nombre,
// de una lista, y el texto en hexadecimal (`send-keys -H`), así nada de lo que se tipea se lee como opción de tmux.
import type { State } from "../state.ts";
import { tmuxAlive, type Run } from "./tmux.ts";
import type { CommandResult } from "./link.ts";

/** Las teclas especiales que el tablero puede mandar. El resto se tipea como texto. */
export const TERM_KEYS = [
  "Enter", "Escape", "Tab", "BTab", "BSpace", "DC", "Up", "Down", "Left", "Right", "Home", "End", "PageUp", "PageDown",
  "C-a", "C-c", "C-d", "C-e", "C-l", "C-o", "C-r", "C-t", "C-u", "C-w", "M-Enter",
];
export const TERM_TEXT_MAX = 2000;
const VK_TMUX = /^vkb-[0-9a-f]{8}$/;

export type TermCommand =
  | { id: string; type: "term-screen"; sessionId: string }
  | { id: string; type: "term-input"; sessionId: string; key?: string; text?: string };
export type TermDeps = { state: Pick<State, "get">; run: Run; tmuxBin: string };

export function textToHex(text: string): string {
  return [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join(" ");
}

export async function termCommand(c: TermCommand, d: TermDeps): Promise<CommandResult> {
  const target = d.state.get(c.sessionId)?.tmux;
  if (!target || !VK_TMUX.test(target)) return { ok: false, reason: "esta sesión no tiene terminal de vk" };
  if (!(await tmuxAlive(d.run, d.tmuxBin, target))) return { ok: false, reason: "la terminal de esta sesión está cerrada" };
  if (c.type === "term-screen") {
    const r = await d.run(d.tmuxBin, ["capture-pane", "-p", "-e", "-t", target]);
    return r.code === 0 ? { ok: true, data: { screen: r.stdout } } : { ok: false, reason: "tmux no devolvió la pantalla" };
  }
  let keys: string[];
  if (typeof c.key === "string") {
    if (!TERM_KEYS.includes(c.key)) return { ok: false, reason: "esa tecla no se puede mandar" };
    keys = [c.key];
  } else if (typeof c.text === "string" && c.text) {
    if (c.text.length > TERM_TEXT_MAX) return { ok: false, reason: "el texto es demasiado largo" };
    if (/[\u0000-\u001f\u007f]/.test(c.text)) return { ok: false, reason: "el texto tiene caracteres de control" };
    keys = ["-H", ...textToHex(c.text).split(" ")];
  } else return { ok: false, reason: "falta qué tipear" };
  const r = await d.run(d.tmuxBin, ["send-keys", "-t", target, ...keys]);
  return r.code === 0 ? { ok: true } : { ok: false, reason: "tmux no mandó la tecla" };
}
