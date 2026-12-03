// Tokens que usó cada sesión y su costo estimado a precio de la API de Anthropic.

export type Tokens = { input: number; output: number; write5m: number; write1h: number; read: number };
export type UsageRow = Tokens & { hour: string; model: string };
type Price = { input: number; output: number; read: number };

/**
 * Dólares por millón de tokens en la API (precios de lista al 2026-11-03). La escritura de caché sale de la
 * entrada: 1,25× la de 5 minutos y 2× la de 1 hora. La lectura de caché cambia por modelo.
 * Con la suscripción no se paga esto: es lo que costaría el mismo uso por la API.
 */
export const PRICES: Record<string, Price> = {
  "claude-fable-5-2": { input: 8, output: 40, read: 0.2 },
  "claude-mythos-5-2": { input: 8, output: 40, read: 0.2 },
  "claude-fable-5-1": { input: 10, output: 50, read: 0.25 },
  "claude-mythos-5-1": { input: 10, output: 50, read: 0.25 },
  "claude-fable-5": { input: 10, output: 50, read: 1 },
  "claude-mythos-5": { input: 10, output: 50, read: 1 },
  "claude-opus-5-5": { input: 4, output: 20, read: 0.2 },
  "claude-opus-5": { input: 5, output: 25, read: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, read: 0.5 },
  "claude-opus-4-7": { input: 5, output: 25, read: 0.5 },
  "claude-opus-4-6": { input: 5, output: 25, read: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, read: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, read: 0.2 },
  "claude-sonnet-4-6": { input: 3, output: 15, read: 0.3 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, read: 0.01 },
  "claude-haiku-4-5": { input: 1, output: 5, read: 0.1 },
};
/** Los alias que guarda Claude Code cuando la sesión se lanzó con «--model opus»: el modelo vigente de esa familia. */
const ALIAS: Record<string, string> = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5", fable: "claude-fable-5-2" };

export function priceOf(model: string): Price | undefined {
  const m = model.replace(/\[.*$/, "").trim();
  return PRICES[m] ?? PRICES[ALIAS[m]];
}

export function costOf(r: Tokens & { model: string }): number | undefined {
  const p = priceOf(r.model);
  if (!p) return undefined;
  return (r.input * p.input + r.output * p.output + r.write5m * p.input * 1.25 + r.write1h * p.input * 2 + r.read * p.read) / 1e6;
}

/** Lo que costaría el mismo uso si la caché se cobrara como entrada normal: la diferencia con costOf es lo que ahorra. */
export function uncachedCostOf(r: Tokens & { model: string }): number | undefined {
  const p = priceOf(r.model);
  if (!p) return undefined;
  return ((r.input + r.write5m + r.write1h + r.read) * p.input + r.output * p.output) / 1e6;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Suma el uso de las líneas del JSONL de Claude Code. Cada respuesta del modelo se guarda en una línea por bloque
 * (texto, acción, razonamiento) con el mismo uso repetido: se cuenta una vez por id de mensaje.
 */
export class UsageTally {
  private byId = new Map<string, UsageRow>();

  /**
   * true si la línea sumó o cambió algo. `claim` decide si esta sesión se queda con la respuesta: una hija que
   * arranca con el historial de la madre repite sus respuestas, y solo cuentan en la primera sesión que las tuvo.
   */
  add(line: string, claim?: (id: string) => boolean): boolean {
    if (!line.includes('"usage"')) return false;
    let o: any;
    try { o = JSON.parse(line); } catch { return false; }
    const m = o?.message, u = m?.usage;
    if (o?.type !== "assistant" || !u || typeof u !== "object") return false;
    const model = typeof m.model === "string" ? m.model.slice(0, 80) : "";
    if (!model || model === "<synthetic>") return false;
    const t = Date.parse(String(o.timestamp ?? ""));
    if (Number.isNaN(t)) return false;
    const id = String(m.id ?? o.requestId ?? o.uuid ?? "");
    if (!id || (claim && !claim(id))) return false;
    const cw = n(u.cache_creation_input_tokens), split = u.cache_creation && typeof u.cache_creation === "object";
    const write1h = split ? n(u.cache_creation.ephemeral_1h_input_tokens) : 0;
    const row: UsageRow = {
      hour: `${new Date(t).toISOString().slice(0, 13)}:00:00Z`, model,
      input: n(u.input_tokens), output: n(u.output_tokens), write5m: Math.max(0, cw - write1h), write1h, read: n(u.cache_read_input_tokens),
    };
    const prev = this.byId.get(id);
    if (prev && JSON.stringify({ ...prev, hour: row.hour }) === JSON.stringify(row)) return false;
    // Se conserva la hora de la primera línea: la respuesta empezó ahí.
    this.byId.set(id, prev ? { ...row, hour: prev.hour } : row);
    return true;
  }

  rows(): UsageRow[] {
    const acc = new Map<string, UsageRow>();
    for (const r of this.byId.values()) {
      const k = `${r.hour}|${r.model}`, a = acc.get(k);
      if (!a) { acc.set(k, { ...r }); continue; }
      a.input += r.input; a.output += r.output; a.write5m += r.write5m; a.write1h += r.write1h; a.read += r.read;
    }
    return [...acc.values()].sort((a, b) => a.hour.localeCompare(b.hour) || a.model.localeCompare(b.model));
  }
}
