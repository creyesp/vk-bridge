import { redact, redactInput } from "./redact.ts";

/** Una entrada de la conversación, lista para guardar en el centro (sin rutas ni claves conocidas). */
type Base = { uuid: string; at: string; side: boolean };
export type Entry =
  | (Base & { kind: "user"; text: string; images: string[]; origin?: string })
  | (Base & { kind: "assistant"; text: string })
  | (Base & { kind: "thinking"; text: string; ms?: number })
  | (Base & { kind: "tool"; toolUseId: string; name: string; summary: string; input: string })
  | (Base & { kind: "result"; toolUseId: string; text: string; images: string[]; isError: boolean })
  | (Base & { kind: "compact" });
export type Img = { id: string; mime: string; data: string };

export const TEXT_MAX = 50_000;
export const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

const strip = (t: string) => t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").replace(/^Another Claude session sent a message:\n/, "")
  .replace(/\n*This came from another Claude session[^\n]*(\n(?!\n)[^\n]*)*/g, "").trim();
// Todo texto que sale pasa por redact (tapa lo que parece una clave) y por el tope.
const clip = (t: string, max = TEXT_MAX) => redact(t, max);

/** Lo que muestra la fila de una acción: la descripción si la hay, si no el dato más legible del input. */
function summaryOf(input: any): string {
  if (!input || typeof input !== "object") return "";
  const v = input.description ?? input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.prompt ?? input.skill ?? "";
  return redact(String(v).split("\n")[0], 200);
}

/** Convierte las líneas del JSONL de Claude Code en entradas de conversación e imágenes aparte. */
export type Meta = { parentSessionId?: string; title?: string; scheduled?: string };
/** El nombre de la tarea programada que lanzó la sesión (su primer mensaje viene de un «scheduled-trigger»). */
export function scheduledName(o: any): string | undefined {
  if (o?.type !== "user" || o.origin?.subkind !== "scheduled-trigger") return undefined;
  const c = o.message?.content;
  const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((b: any) => String(b?.text ?? "")).join(" ") : "";
  return /<scheduled-task name="([^"]{1,100})"/.exec(text)?.[1] ?? "programada";
}
const SID = /^[A-Za-z0-9_-]{1,100}$/;

export function parseTranscript(lines: string[]): { entries: Entry[]; images: Img[]; meta: Meta } {
  const entries: Entry[] = [];
  const images: Img[] = [];
  const meta: Meta = {};
  for (const line of lines) {
    let o: any;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || typeof o !== "object") continue;
    // De qué sesión salió esta (la lanzó otra) y el título que le pone la app.
    if (o.type === "derived-from" && Array.isArray(o.sessions)) {
      const id = o.sessions.find((x: any) => typeof x?.id === "string")?.id;
      if (id && SID.test(id)) meta.parentSessionId = id;
      continue;
    }
    if (o.type === "agent-name" && typeof o.agentName === "string" && o.agentName.trim()) { meta.title = o.agentName.trim().slice(0, 200); continue; }
    const sched = scheduledName(o);
    if (sched && !meta.scheduled) meta.scheduled = sched;
    const base: Base = { uuid: String(o.uuid ?? ""), at: String(o.timestamp ?? ""), side: !!o.isSidechain };
    let n = 0;
    const takeImage = (b: any): string | undefined => {
      const id = `${base.uuid}-${n++}`;
      const src = b?.source;
      if (src?.type !== "base64" || !IMAGE_TYPES.has(src.media_type) || typeof src.data !== "string") return undefined;
      if (src.data.length * 0.75 > IMAGE_MAX_BYTES) return undefined;
      images.push({ id, mime: src.media_type, data: src.data });
      return id;
    };
    if ((o.type === "system" && o.subtype === "compact_boundary") || (o.type === "user" && o.isCompactSummary)) {
      if (entries.at(-1)?.kind !== "compact") entries.push({ ...base, kind: "compact" });
      continue;
    }
    // Los mensajes que llegan por el socket (del tablero o de otra sesión) Claude los guarda como meta con origen «peer».
    const peer = o.origin?.kind === "peer";
    if (o.type === "user" && (!o.isMeta || peer)) {
      const c = o.message?.content;
      const kind = typeof o.origin?.kind === "string" && o.origin.kind !== "human" ? { origin: o.origin.kind.slice(0, 40) } : {};
      if (typeof c === "string") { const t = strip(c); if (t) entries.push({ ...base, kind: "user", text: clip(t), images: [], ...kind }); continue; }
      if (!Array.isArray(c)) continue;
      const results = c.filter((b: any) => b?.type === "tool_result");
      for (const r of results) {
        const parts = typeof r.content === "string" ? [{ type: "text", text: r.content }] : Array.isArray(r.content) ? r.content : [];
        const text = parts.filter((p: any) => p?.type === "text").map((p: any) => String(p.text ?? "")).join("\n");
        const imgs = parts.filter((p: any) => p?.type === "image").map(takeImage).filter((x: any): x is string => !!x);
        entries.push({ ...base, kind: "result", toolUseId: String(r.tool_use_id ?? ""), text: redact(text, TEXT_MAX), images: imgs, isError: !!r.is_error });
      }
      if (results.length) continue;
      const imgs = c.filter((b: any) => b?.type === "image").map(takeImage).filter((x: any): x is string => !!x);
      const text = strip(c.filter((b: any) => b?.type === "text").map((b: any) => String(b.text ?? "")).join("\n"));
      if (text || imgs.length) entries.push({ ...base, kind: "user", text: clip(text), images: imgs, ...kind });
      continue;
    }
    if (o.type === "assistant") {
      const c = o.message?.content;
      if (!Array.isArray(c)) continue;
      for (const b of c) {
        if (b?.type === "text" && String(b.text ?? "").trim()) entries.push({ ...base, kind: "assistant", text: clip(String(b.text)) });
        else if (b?.type === "thinking") entries.push({ ...base, kind: "thinking", text: clip(String(b.thinking ?? "")), ...(typeof o.thinkingDurationMs === "number" ? { ms: o.thinkingDurationMs } : {}) });
        else if (b?.type === "tool_use") entries.push({ ...base, kind: "tool", toolUseId: String(b.id ?? ""), name: String(b.name ?? ""), summary: summaryOf(b.input), input: redactInput(b.input, TEXT_MAX) });
      }
    }
  }
  return { entries, images, meta };
}
