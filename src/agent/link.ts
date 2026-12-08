import { parseSse } from "../sse.ts";
import type { PublicSession } from "../public-session.ts";
import type { Decision, MachineMode } from "../types.ts";

import type { TermCommand } from "./terminal.ts";
export type HubCommand =
  | { id: string; type: "message"; sessionId: string; text: string; attachments?: { id: string; name: string }[] }
  | { id: string; type: "decision"; sessionId: string; requestId: string; decision: Decision }
  | { id: string; type: "set-mode"; mode: MachineMode }
  | { id: string; type: "create-session"; sessionId: string; cwd: string; prompt: string; permissionMode: string; model: string; name: string; forkFrom?: string; parent?: string }
  | { id: string; type: "list-dirs"; path: string }
  | { id: string; type: "cancel-queued" | "message-socket"; sessionId: string; queuedId: string }
  | TermCommand;
export type CommandResult = { ok: true; data?: unknown } | { ok: false; reason: string };

export type HubLinkOpts = {
  hubUrl: string; token: string; machine: string;
  snapshot: () => { mode: MachineMode; sessions: PublicSession[] };
  handle: (c: HubCommand) => Promise<CommandResult>;
  log?: (m: string) => void; fetchImpl?: typeof fetch;
  backoff?: (attempt: number) => number; sleep?: (ms: number) => Promise<void>;
  /** Cada cuánto el agente avisa que sigue vivo (default 15 s). */
  pingMs?: number;
  /** Sin bytes del centro por este tiempo, el stream se da por muerto (default 45 s). */
  silenceMs?: number;
  /** Después del snapshot de cada conexión, y cuando se pierde. */
  onConnect?: () => void | Promise<void>;
  onDisconnect?: () => void;
};

/** La conexión saliente del agente con el centro: snapshot al conectar, cambios por POST y pedidos por SSE. */
export class HubLink {
  private o: HubLinkOpts;
  private running = false;
  private connected = false;
  private ctl?: AbortController;
  private f: typeof fetch;
  constructor(o: HubLinkOpts) { this.o = o; this.f = o.fetchImpl ?? fetch; }

  start(): void { if (!this.running) { this.running = true; void this.loop(); } }
  stop(): void { this.running = false; this.ctl?.abort(); this.stopPing(); }
  isConnected(): boolean { return this.connected; }
  private ping?: NodeJS.Timeout;
  private startPing(): void {
    this.stopPing();
    this.ping = setInterval(() => { if (this.connected) void this.post("/agent/ping", {}).catch(() => {}); }, this.o.pingMs ?? 15_000);
    this.ping.unref?.();
  }
  private stopPing(): void { if (this.ping) clearInterval(this.ping); this.ping = undefined; }

  /** Un cambio de sesión; si no hay conexión se descarta: el próximo snapshot lo cubre. */
  push(s: PublicSession): void {
    if (!this.connected) return;
    void this.post("/agent/sessions", { session: s }).catch(() => {});
  }

  /** Pedido al centro con el token de la máquina (conversación, adjuntos). */
  request(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 50_000): Promise<Response> {
    return this.f(this.url(path), { method, headers: this.headers(), signal: AbortSignal.timeout(timeoutMs), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }

  private url(p: string) { return this.o.hubUrl.replace(/\/$/, "") + p; }
  private headers() { return { authorization: `Bearer ${this.o.token}`, "content-type": "application/json" }; }
  private post(p: string, body: unknown) {
    return this.f(this.url(p), { method: "POST", headers: this.headers(), body: JSON.stringify(body) });
  }
  private wait(ms: number) { return this.o.sleep ? this.o.sleep(ms) : new Promise<void>((ok) => setTimeout(ok, ms)); }
  private log(m: string) { this.o.log?.(m); }

  private async loop(): Promise<void> {
    let attempt = 0;
    while (this.running) {
      let unauthorized = false;
      try {
        this.ctl = new AbortController();
        const res = await this.f(this.url("/agent/commands"), { headers: { ...this.headers(), accept: "text/event-stream" }, signal: this.ctl.signal });
        if (res.status === 401) { unauthorized = true; throw new Error("401"); }
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const feed = parseSse((e) => {
          this.onEvent(e.event, e.data).then(() => { attempt = 0; }, (err) => {
            // Si no se pudo mandar el snapshot, se corta y se vuelve a conectar.
            this.log(`no se pudo hablar con el centro (${(err as Error).message})`);
            this.connected = false;
            this.ctl?.abort();
          });
        });
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        const silence = this.o.silenceMs ?? 45_000;
        let quiet: NodeJS.Timeout | undefined;
        const arm = () => { if (quiet) clearTimeout(quiet); quiet = setTimeout(() => { this.log("el centro no da señales: reconectando"); this.ctl?.abort(); }, silence); };
        arm();
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            arm();
            feed(dec.decode(value, { stream: true }));
          }
        } finally { if (quiet) clearTimeout(quiet); }
        this.log("conexión con el centro cerrada");
      } catch (err) {
        if (!this.running) break;
        this.log(unauthorized ? "token rechazado por el centro" : `sin conexión con el centro (${(err as Error).message})`);
      }
      if (this.connected) this.o.onDisconnect?.();
      this.connected = false;
      this.stopPing();
      if (!this.running) break;
      await this.wait(unauthorized ? 30_000 : (this.o.backoff ?? ((n) => Math.min(30_000, 1000 * 2 ** n)))(attempt++));
    }
    this.connected = false;
  }

  /** Vuelve a mandar la foto entera (por ejemplo, después de sumar muchas sesiones de una vez). */
  async resnapshot(): Promise<void> {
    if (!this.connected) return;
    const snap = this.o.snapshot();
    await this.post("/agent/snapshot", { machine: this.o.machine, mode: snap.mode, sessions: snap.sessions }).catch(() => {});
  }

  private async onEvent(event: string, data: string): Promise<void> {
    if (event === "hello") {
      // Conectado desde antes del snapshot: un cambio que llegue mientras tanto también viaja.
      this.connected = true;
      const snap = this.o.snapshot();
      const res = await this.post("/agent/snapshot", { machine: this.o.machine, mode: snap.mode, sessions: snap.sessions });
      if (!res.ok) throw new Error(`snapshot rechazado (HTTP ${res.status})`);
      this.startPing();
      this.log("conectado con el centro");
      void Promise.resolve(this.o.onConnect?.()).catch((e) => this.log(`al conectar: ${(e as Error).message}`));
      return;
    }
    if (event !== "command") return;
    let c: HubCommand;
    try { c = JSON.parse(data); } catch { return; }
    let r: CommandResult;
    try { r = await this.o.handle(c); } catch (err) { r = { ok: false, reason: (err as Error).message }; }
    await this.post(`/agent/commands/${encodeURIComponent(c.id)}/result`, r).catch(() => {});
  }
}
