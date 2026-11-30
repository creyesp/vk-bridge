import type http from "node:http";
import { randomUUID } from "node:crypto";
import { writeSse } from "../sse.ts";
import type { HubCommand, CommandResult } from "../agent/link.ts";

type Waiting = { machine: string; done: (r: CommandResult) => void; timer: NodeJS.Timeout };
type DistributiveOmit<T, K extends keyof any> = T extends unknown ? Omit<T, K> : never;

/** Un stream SSE por máquina conectada; cada pedido espera su resultado con tope. */
export class CommandBus {
  private streams = new Map<string, http.ServerResponse>();
  private waiting = new Map<string, Waiting>();
  private beat: NodeJS.Timeout;
  private lastSeen = new Map<string, number>();
  private now: () => number;
  onBeat?: () => void;

  /** Una máquina cuenta como conectada si tiene stream y dio señales de vida en los últimos 45 s. */
  constructor(heartbeatMs = 15_000, now: () => number = Date.now) {
    this.now = now;
    this.beat = setInterval(() => {
      this.onBeat?.();
      for (const res of this.streams.values()) res.write(": ping\n\n");
    }, heartbeatMs);
    this.beat.unref();
  }

  attach(machine: string, res: http.ServerResponse): void {
    this.detach(machine);
    this.streams.set(machine, res);
    this.touch(machine);
    res.on("close", () => { if (this.streams.get(machine) === res) this.drop(machine); });
  }
  /** Corta la conexión de la máquina (al revocarla o si llega otra con el mismo token). */
  detach(machine: string): void {
    const res = this.streams.get(machine);
    if (res) { this.drop(machine); res.end(); res.destroy(); }
  }
  touch(machine: string): void { this.lastSeen.set(machine, this.now()); }
  connected(machine: string): boolean {
    return this.streams.has(machine) && this.now() - (this.lastSeen.get(machine) ?? 0) < 45_000;
  }
  machines(): string[] { return [...this.streams.keys()]; }

  send(machine: string, cmd: DistributiveOmit<HubCommand, "id">, timeoutMs = 10_000): Promise<CommandResult> {
    const res = this.streams.get(machine);
    if (!res || !this.connected(machine)) return Promise.resolve({ ok: false, reason: "máquina desconectada" });
    const id = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.waiting.delete(id); resolve({ ok: false, reason: "sin respuesta de la máquina" }); }, timeoutMs);
      this.waiting.set(id, { machine, timer, done: (r) => { clearTimeout(timer); this.waiting.delete(id); resolve(r); } });
      writeSse(res, "command", { ...cmd, id });
    });
  }
  /** Un resultado solo vale si viene de la misma máquina a la que se mandó el pedido. */
  settle(machine: string, id: string, r: CommandResult): boolean {
    const w = this.waiting.get(id);
    if (!w || w.machine !== machine) return false;
    w.done(r);
    return true;
  }
  close(): void {
    clearInterval(this.beat);
    for (const m of [...this.streams.keys()]) this.detach(m);
  }
  private drop(machine: string): void {
    this.streams.delete(machine);
    for (const w of this.waiting.values()) if (w.machine === machine) w.done({ ok: false, reason: "máquina desconectada" });
  }
}
