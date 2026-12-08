import { randomUUID } from "node:crypto";
import type { State, SessionRecord, SentMessage, QueuedMessage } from "../state.ts";
import { screenIsFree } from "./screen.ts";
import { tmuxAlive, capture, paste, pressEnter, type Run } from "./tmux.ts";

export const QUEUE_MAX = 20;
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type QueueDeps = {
  state: State; pending: { count(sessionId: string): number }; run: Run; tmuxBin?: string;
  now: () => Date; sleep?: (ms: number) => Promise<void>; onChange: (sessionId: string) => void;
};

/**
 * Mensajes del tablero para sesiones lanzadas por vk en tmux. Se pegan de a uno, en orden, solo cuando vk no tiene
 * un pedido abierto y la pantalla muestra el cuadro de texto libre; si no, esperan. La cola vive en el registro.
 */
export class MessageQueue {
  private running = new Map<string, Promise<void>>();
  private again = new Set<string>();
  private inflight = new Map<string, string>();
  private d: QueueDeps;
  constructor(d: QueueDeps) { this.d = d; }

  /** Si la sesión tiene su tmux de vk vivo (la ruta tmux). */
  async hasLiveTmux(sessionId: string): Promise<boolean> {
    const rec = this.d.state.get(sessionId);
    return !!(rec?.tmux && this.d.tmuxBin && await tmuxAlive(this.d.run, this.d.tmuxBin, rec.tmux));
  }

  enqueue(sessionId: string, text: string): { ok: true; queued: true } | { ok: false; reason: string } {
    const rec = this.d.state.get(sessionId);
    if (!rec) return { ok: false, reason: "sesión inexistente" };
    const q = rec.queued ?? [];
    if (q.length >= QUEUE_MAX) return { ok: false, reason: "hay demasiados mensajes esperando" };
    rec.queued = [...q, { id: randomUUID(), text, at: this.d.now().toISOString() }];
    this.d.state.save();
    this.d.onChange(sessionId);
    void this.drain(sessionId);
    return { ok: true, queued: true };
  }

  /** Vacía la cola de la sesión. Exclusivo por sesión: un pedido que llega durante otro vuelve a correr al terminar. */
  drain(sessionId: string): Promise<void> {
    const cur = this.running.get(sessionId);
    if (cur) { this.again.add(sessionId); return cur; }
    const p = (async () => {
      do { this.again.delete(sessionId); await this.once(sessionId); } while (this.again.has(sessionId));
    })().catch(() => {}).finally(() => this.running.delete(sessionId));
    this.running.set(sessionId, p);
    return p;
  }

  async drainAll(): Promise<void> {
    await Promise.all(this.d.state.all().filter((r) => r.queued?.length).map((r) => this.drain(r.sessionId)));
  }

  cancel(sessionId: string, id: string): { ok: true } | { ok: false; reason: string } {
    return this.take(sessionId, id) ? { ok: true } : { ok: false, reason: "ya se mandó" };
  }

  /** Saca un mensaje de la cola y lo devuelve; null si ya salió o se está pegando. */
  take(sessionId: string, id: string): { id: string; text: string; at: string } | null {
    const rec = this.d.state.get(sessionId);
    const m = rec?.queued?.find((x) => x.id === id);
    if (!rec || !m || m.pasted || this.inflight.get(sessionId) === id) return null;
    rec.queued = rec.queued!.filter((x) => x.id !== id);
    this.d.state.save();
    this.d.onChange(sessionId);
    return m;
  }

  /** Devuelve al frente de la cola un mensaje que se sacó y no se pudo mandar por otro lado. */
  putBack(sessionId: string, m: QueuedMessage): void {
    const rec = this.d.state.get(sessionId);
    if (!rec) return;
    rec.queued = [m, ...(rec.queued ?? []).filter((x) => x.id !== m.id)];
    this.d.state.save();
    this.d.onChange(sessionId);
  }

  private record(rec: SessionRecord, m: SentMessage) { rec.messages = [...rec.messages, m].slice(-5); }

  /** Las dos guardias: vk no tiene un pedido abierto y la pantalla muestra el cuadro de texto libre. */
  private async free(sessionId: string, tmux: string): Promise<boolean> {
    if (this.d.pending.count(sessionId) > 0) return false;
    if (!screenIsFree(await capture(this.d.run, this.d.tmuxBin!, tmux))) return false;
    return this.d.pending.count(sessionId) === 0;
  }

  private async once(sessionId: string): Promise<void> {
    const { state, tmuxBin } = this.d;
    for (;;) {
      const rec = state.get(sessionId);
      if (!rec?.queued?.length || !rec.tmux || !tmuxBin) return;
      if (!await tmuxAlive(this.d.run, tmuxBin, rec.tmux)) {
        const at = this.d.now().toISOString();
        for (const m of rec.queued) this.record(rec, { at, text: m.text, ok: false, reason: "la sesión se cerró antes de mandarlo" });
        rec.queued = []; rec.ended = true; rec.endedAt = at;
        state.save(); this.d.onChange(sessionId);
        return;
      }
      // Las guardias van justo antes de pegar y otra vez justo antes del Enter: un diálogo que se abre en el medio
      // se come el texto o, peor, el Enter elige su primera opción.
      if (!await this.free(sessionId, rec.tmux)) return;
      const m = state.get(sessionId)?.queued?.[0];
      if (!m) return;
      this.inflight.set(sessionId, m.id);
      let r: { ok: true } | { ok: false; reason: string } = { ok: true };
      try {
        if (!m.pasted) {
          r = await paste(this.d.run, tmuxBin, rec.tmux, sessionId, m.text);
          if (r.ok) { m.pasted = true; state.save(); await (this.d.sleep ?? sleepMs)(300); }
        }
        if (r.ok) {
          if (!await this.free(sessionId, rec.tmux)) return; // queda escrito; el Enter sale cuando la sesión vuelva a estar libre
          r = await pressEnter(this.d.run, tmuxBin, rec.tmux);
        }
      } finally { this.inflight.delete(sessionId); }
      const after = state.get(sessionId);
      if (!after) return;
      after.queued = (after.queued ?? []).filter((x) => x.id !== m.id);
      this.record(after, { at: this.d.now().toISOString(), text: m.text, ok: r.ok, reason: r.ok ? undefined : r.reason });
      state.save(); this.d.onChange(sessionId);
    }
  }
}

export type QueueCommand = { type: "cancel-queued" | "message-socket"; sessionId: string; id: string };

/** Los dos comandos del tablero sobre un mensaje en cola: sacarlo, o sacarlo y mandarlo por el socket como antes. */
export async function queueCommand(
  c: QueueCommand, queue: MessageQueue, socket: (sessionId: string, text: string) => Promise<{ ok: true } | { ok: false; reason: string }>,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (c.type === "cancel-queued") return queue.cancel(c.sessionId, c.id);
  const m = queue.take(c.sessionId, c.id);
  if (!m) return { ok: false, reason: "ya se mandó" };
  const r = await socket(c.sessionId, m.text);
  if (!r.ok) queue.putBack(c.sessionId, m); // que no se pierda: vuelve al frente de la cola
  return r;
}
