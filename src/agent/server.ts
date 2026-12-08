import http from "node:http";
import { existsSync } from "node:fs";
import type { State } from "../state.ts";
import { handleEvent, type HandlerDeps } from "../handler.ts";
import { shouldTrack } from "../filter.ts";
import { canMessage } from "../public-session.ts";
import type { DeliverFn } from "../deliver.ts";
import { publicOf, type PublicSession } from "../public-session.ts";
import { pendingFromHook, hookOutput, type PendingRegistry } from "./pending.ts";
import type { HookEvent, MachineMode } from "../types.ts";
import { verdictContext, type VerifiedMessages } from "./verified.ts";
import type { MessageQueue } from "./queue.ts";

const MAX_TEXT = 20_000;

export type AgentServerOpts = {
  port?: number; state: State; deps: HandlerDeps; pending: PendingRegistry;
  getMode: () => MachineMode; waitAwayMs: number; onChange: (s: PublicSession) => void;
  /** Hay conexión viva con el centro: sin ella nadie puede contestar desde el tablero. */
  hubConnected?: () => boolean;
  /** Registro de lo entregado desde el tablero: con él, /verify contesta si un prompt lo escribió César. */
  verified?: VerifiedMessages;
  /** Cola de mensajes por tmux: los eventos que pueden cerrar un diálogo la vacían. */
  queue?: MessageQueue;
  now?: () => Date; log?: (m: string) => void;
};

export function readBody(req: http.IncomingMessage, limit = 1_000_000): Promise<string | null> {
  return new Promise((ok) => {
    const chunks: Buffer[] = [];
    let size = 0;
    // Pasado el tope se sigue leyendo sin guardar, para poder contestar (un 413) en vez de cortar la conexión.
    req.on("data", (c: Buffer) => { size += c.length; if (size <= limit) chunks.push(c); else chunks.length = 0; });
    req.on("end", () => ok(size > limit ? null : Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => ok(null));
  });
}

/**
 * Entrega un mensaje por el socket de la sesión; misma regla que antes tenía la API del tablero.
 * Con registro, va con la marca [vk n=…] para que el hook de la sesión lo verifique; el tablero guarda el texto sin ella.
 */
export async function deliverToSession(
  state: State, sessionId: string, text: string, deliver: DeliverFn, now: () => Date, verified?: VerifiedMessages, queue?: MessageQueue,
  resume?: (sessionId: string, text: string) => Promise<{ ok: true } | { ok: false; reason: string }>,
): Promise<{ ok: true; queued?: true } | { ok: false; reason: string }> {
  const rec = state.get(sessionId);
  if (!rec) return { ok: false, reason: "sesión inexistente" };
  const t = text.trim();
  if (!t || t.length > MAX_TEXT) return { ok: false, reason: "mensaje vacío o demasiado largo" };
  // Lanzada por vk y viva en su tmux: se pega como si César lo tipeara (llega como mensaje humano, sin marca).
  if (queue && await queue.hasLiveTmux(sessionId)) return queue.enqueue(sessionId, t);
  // Lanzada por vk y su tmux ya no existe: se retoma con el mensaje (solo las de vk; las de la app o de otra terminal, nunca).
  if (resume && rec.agent === "claude" && rec.tmux) return resume(sessionId, t);
  // El socket necesita la sesión viva: canMessage también es true para una cerrada que se retoma.
  if (!canMessage(rec) || rec.ended || !rec.socket) return { ok: false, reason: "la sesión no acepta mensajes" };
  const r = await deliver(rec.socket!, rec.token ?? "", verified ? verified.issue(sessionId, t, now()) : t);
  if (!r.ok && r.reason === "sesión cerrada") { rec.ended = true; rec.endedAt = now().toISOString(); }
  rec.messages = [...rec.messages, { at: now().toISOString(), text: t, ok: r.ok, reason: r.ok ? undefined : r.reason }].slice(-5);
  state.save();
  return r;
}

/** Eventos de la sesión principal después de los cuales un diálogo pudo haberse cerrado. */
const DRAINS_QUEUE = new Set(["PostToolUse", "Stop", "StopFailure", "UserPromptSubmit"]);

const ENDS_TURN = new Set(["Stop", "StopFailure", "UserPromptSubmit", "SessionEnd"]);

/** Un evento de la sesión principal que prueba que el turno terminó: ningún pedido sigue abierto. */
function endsTurn(ev: HookEvent): boolean {
  return !ev.agent_id && ENDS_TURN.has(ev.hook_event_name); // los subagentes comparten session_id
}

/** Receptor de los hooks de esta máquina. Solo 127.0.0.1; no sirve tablero. */
export async function startAgentServer(o: AgentServerOpts) {
  const log = o.log ?? (() => {});
  const now = o.now ?? (() => new Date());
  let port = o.port ?? 13302;
  const send = (res: http.ServerResponse, code: number, body?: unknown) => {
    res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const notify = (sessionId: string) => {
    const rec = o.state.get(sessionId);
    if (rec) o.onChange(publicOf({ ...rec, pending: o.pending.current(sessionId), pendingCount: o.pending.count(sessionId) }, existsSync));
  };

  const parseHook = async (req: http.IncomingMessage): Promise<HookEvent | null> => {
    const raw = await readBody(req);
    let ev: HookEvent;
    try { ev = JSON.parse(raw ?? ""); } catch { return null; }
    if (!ev || typeof ev.session_id !== "string" || typeof ev.hook_event_name !== "string" || typeof ev.cwd !== "string") return null;
    ev.env ??= {};
    return ev;
  };

  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(String(req.headers.host))) return send(res, 403, { error: "host" });
    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true, hub: o.hubConnected ? o.hubConnected() : false });
    if (req.method !== "POST" || !["/events", "/decision", "/verify"].includes(url.pathname)) return send(res, 404);
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return send(res, 415);
    // Solo los hooks locales: un navegador siempre manda Origin.
    if (req.headers.origin) return send(res, 403);
    if (url.pathname === "/verify") {
      let b: { session_id?: unknown; prompt?: unknown };
      try { b = JSON.parse((await readBody(req)) ?? ""); } catch { return send(res, 400); }
      if (!b || typeof b.session_id !== "string" || typeof b.prompt !== "string") return send(res, 400);
      const c = o.verified?.inspect(b.session_id, b.prompt, now()) ?? null;
      if (!c) return send(res, 204);
      log(`verificación ${c.verdict} en ${b.session_id.slice(0, 8)}`);
      return send(res, 200, { verdict: c.verdict, context: verdictContext(c.verdict, c) });
    }
    const ev = await parseHook(req);
    if (!ev) return send(res, 400);

    if (url.pathname === "/events") {
      send(res, 202);
      try {
        if (endsTurn(ev)) o.pending.clear(ev.session_id);
        // Una pregunta que solo se mostraba (sin hook esperando) frena la sesión hasta que se contesta:
        // cualquier acción posterior de la sesión principal prueba que ya se contestó.
        // Los pedidos que esperan se limpian solos: por decisión, vencimiento o porque Claude cortó el hook.
        else if (ev.hook_event_name === "PostToolUse" && !ev.agent_id)
          for (const p of o.pending.list(ev.session_id)) if (!p.actionable) o.pending.cancel(p.requestId);
        handleEvent(ev, o.deps);
        notify(ev.session_id);
        if (!ev.agent_id && DRAINS_QUEUE.has(ev.hook_event_name)) void o.queue?.drain(ev.session_id);
        log(`${ev.agent} ${ev.hook_event_name}${(ev as any).tool_name ? ` ${String((ev as any).tool_name).slice(0, 60)}` : ""} ${ev.session_id.slice(0, 8)}`);
      } catch (err) { log(`evento con error (${ev.hook_event_name}): ${(err as Error).message}`); }
      return;
    }

    // /decision: el hook queda esperando la respuesta (o sale sin decisión con 204).
    if (!shouldTrack(ev)) return send(res, 204);
    if (o.hubConnected && !o.hubConnected()) return send(res, 204);
    const isQuestion = ev.hook_event_name === "PreToolUse";
    const waits = !isQuestion || o.getMode() === "away";
    const p = pendingFromHook(ev, now(), waits);
    if (!p) return send(res, 204);
    if (!o.state.get(ev.session_id)) { handleEvent({ ...ev, hook_event_name: "Notification" }, o.deps); }
    const wait = o.pending.wait(ev.session_id, p, waits ? o.waitAwayMs : 0);
    notify(ev.session_id);
    log(`pedido ${p.kind} ${p.tool} en ${ev.session_id.slice(0, 8)}${waits ? "" : " (sin espera)"}`);
    if (!waits) return send(res, 204);
    // Claude cancela el hook si contestaste en la sesión: el pedido deja de estar abierto.
    res.on("close", () => { if (!res.writableEnded) o.pending.cancel(p.requestId); });
    const d = await wait;
    notify(ev.session_id);
    void o.queue?.drain(ev.session_id); // el pedido se resolvió, venció o se canceló
    if (res.destroyed || res.writableEnded) return;
    if (!d) return send(res, 204);
    log(`pedido ${p.requestId.slice(0, 8)} contestado desde el tablero`);
    return send(res, 200, hookOutput(ev, d));
  });

  await new Promise<void>((ok) => srv.listen(port, "127.0.0.1", ok));
  const address = srv.address() as { address: string; port: number };
  port = address.port;
  return { address, close: () => new Promise<void>((ok) => { srv.close(() => ok()); srv.closeAllConnections(); }) };
}
