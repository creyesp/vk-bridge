import http from "node:http";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readBody } from "../agent/server.ts";
import { answersFor } from "../agent/pending.ts";
import { boardView } from "../board-view.ts";
import { writeSse } from "../sse.ts";
import { machineForToken } from "./machines.ts";
import type { HubStore } from "./store.ts";
import type { CommandBus } from "./commands.ts";
import type { CommandResult } from "../agent/link.ts";
import type { PublicSession } from "../public-session.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_TEXT = 20_000;

export type HubServerOpts = {
  port?: number; store: HubStore; bus: CommandBus; allowedUsers: string[];
  /** Nombres con los que se llega al tablero detrás de «tailscale serve» (p. ej. maquina.tailnet.ts.net). */
  allowedHosts?: string[];
  now?: () => Date; log?: (m: string) => void;
};

/** Centro: tablero (detrás de tailscale serve) y rutas de los agentes (con token de máquina). Solo 127.0.0.1. */
export async function startHubServer(o: HubServerOpts) {
  const log = o.log ?? (() => {});
  const now = o.now ?? (() => new Date());
  let port = o.port ?? 13303;
  const allowed = new Set(o.allowedUsers.map((u) => u.trim().toLowerCase()).filter(Boolean));
  const allowedHosts = new Set((o.allowedHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean));
  const send = (res: http.ServerResponse, code: number, body?: unknown, type = "application/json") => {
    if (res.headersSent) return;
    res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
    res.end(body === undefined ? undefined : type === "application/json" ? JSON.stringify(body) : (body as string));
  };
  const json = async (req: http.IncomingMessage, limit = 2_000_000): Promise<any> => {
    try { return JSON.parse((await readBody(req, limit)) ?? ""); } catch { return undefined; }
  };

  // Una máquina revocada por el CLI se entera en el próximo latido.
  o.bus.onBeat = () => {
    o.store.reloadMachines();
    for (const m of o.bus.machines()) if (!o.store.machine(m)) { o.bus.detach(m); log(`máquina ${m} revocada: conexión cortada`); }
  };

  const agentRoute = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    o.store.reloadMachines();
    const token = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const m = machineForToken(o.store.machines(), token);
    if (!m) return send(res, 401, { error: "token" });
    o.store.touch(m.name, now());
    o.bus.touch(m.name);
    if (req.method === "GET" && url.pathname === "/agent/commands") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      o.bus.attach(m.name, res);
      writeSse(res, "hello", { machine: m.name });
      log(`máquina ${m.name} conectada`);
      res.on("close", () => log(`máquina ${m.name} desconectada`));
      return;
    }
    if (req.method !== "POST") return send(res, 404);
    const body = await json(req);
    if (body === undefined) return send(res, 400);
    if (url.pathname === "/agent/ping") return send(res, 200, { ok: true });
    if (url.pathname === "/agent/snapshot") {
      if (!Array.isArray(body.sessions)) return send(res, 400);
      o.store.applySnapshot(m.name, body.mode === "away" ? "away" : "present", body.sessions.map(clean), now());
      return send(res, 200, { ok: true });
    }
    if (url.pathname === "/agent/sessions") {
      if (!body.session || typeof body.session.sessionId !== "string") return send(res, 400);
      o.store.upsert(m.name, clean(body.session), now());
      return send(res, 200, { ok: true });
    }
    const r = url.pathname.match(/^\/agent\/commands\/([^/]+)\/result$/);
    if (r) return send(res, o.bus.settle(m.name, decodeURIComponent(r[1]), body.ok ? { ok: true } : { ok: false, reason: String(body.reason ?? "error") }) ? 200 : 404, {});
    return send(res, 404);
  };

  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    try {
      if (url.pathname.startsWith("/agent/")) return await agentRoute(req, res, url);
      if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true });

      // Tablero: solo personas que Tailscale identifica y que están en la lista.
      const user = String(req.headers["tailscale-user-login"] ?? "").toLowerCase();
      const host = String(req.headers.host ?? "");
      // El Host se valida siempre: con DNS rebinding una página podría mandar el header de Tailscale.
      const hostName = host.replace(/:443$/, "");
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) && !allowedHosts.has(hostName.toLowerCase())) return send(res, 403, { error: "host" });
      if (!user || !allowed.has(user)) return send(res, 403, { error: "usuario" });

      if (req.method === "GET" && url.pathname === "/") {
        return send(res, 200, readFileSync(join(HERE, "..", "board.html"), "utf8"), "text/html; charset=utf-8");
      }
      if (req.method === "GET" && url.pathname === "/api/board") {
        return send(res, 200, boardView(o.store.sessions(), o.store.machines(), (m) => o.bus.connected(m), now(), {
          project: url.searchParams.get("project") || undefined, agent: url.searchParams.get("agent") || undefined,
          machine: url.searchParams.get("machine") || undefined,
        }));
      }
      if (req.method !== "POST") return send(res, 404);
      if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return send(res, 415);
      const origin = req.headers.origin;
      if (origin) { try { if (new URL(origin).host !== host) return send(res, 403, { error: "origen" }); } catch { return send(res, 403); } }
      const body = await json(req, 100_000);
      if (body === undefined) return send(res, 400);

      const mm = url.pathname.match(/^\/api\/machines\/([^/]+)\/mode$/);
      if (mm) {
        const name = decodeURIComponent(mm[1]);
        if (body.mode !== "present" && body.mode !== "away") return send(res, 400);
        if (!o.store.machine(name)) return send(res, 404, { ok: false, reason: "máquina inexistente" });
        const r = await o.bus.send(name, { type: "set-mode", mode: body.mode });
        if (r.ok) o.store.setMode(name, body.mode);
        return send(res, 200, r);
      }

      const sm = url.pathname.match(/^\/api\/sessions\/([^/]+)\/([^/]+)\/(message|archive|decide|answer)$/);
      if (!sm) return send(res, 404);
      const [machine, sessionId, action] = [decodeURIComponent(sm[1]), decodeURIComponent(sm[2]), sm[3]];
      const s = o.store.get(machine, sessionId);
      if (!s) return send(res, 404, { ok: false, reason: "sesión inexistente" });

      if (action === "archive") { o.store.archive(machine, sessionId, now()); return send(res, 200, { ok: true }); }
      if (action === "message") {
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text || text.length > MAX_TEXT) return send(res, 400, { ok: false, reason: "mensaje vacío o demasiado largo" });
        const r = await o.bus.send(machine, { type: "message", sessionId, text });
        log(`mensaje a ${machine}/${sessionId.slice(0, 8)}: ${r.ok ? "entregado" : (r as any).reason}`);
        return send(res, 200, r);
      }
      // decide / answer: solo sobre el pedido abierto de ahora; el segundo intento llega tarde.
      const p = s.pending;
      if (!p || !p.actionable || p.requestId !== body.requestId) return send(res, 409, { ok: false, reason: "ya respondido" });
      let r: CommandResult;
      if (action === "decide") {
        if (p.kind !== "permission" || (body.behavior !== "allow" && body.behavior !== "deny")) return send(res, 400);
        o.store.clearPending(machine, sessionId);
        r = await o.bus.send(machine, { type: "decision", sessionId, requestId: p.requestId,
          decision: body.behavior === "deny" ? { kind: "permission", behavior: "deny", message: "Rechazado desde el tablero" } : { kind: "permission", behavior: "allow" } });
      } else {
        if (p.kind !== "question" || !body.chosen || typeof body.chosen !== "object") return send(res, 400);
        if (!Object.values(body.chosen).every((v) => Array.isArray(v) && v.every((x) => typeof x === "string"))) return send(res, 400);
        const answers = answersFor(p.questions ?? [], body.chosen);
        if (!Object.keys(answers).length) return send(res, 400, { ok: false, reason: "sin respuestas" });
        o.store.clearPending(machine, sessionId);
        r = await o.bus.send(machine, { type: "decision", sessionId, requestId: p.requestId, decision: { kind: "question", answers } });
      }
      // Si no llegó, el pedido vuelve al tablero para poder contestarlo de nuevo.
      if (!r.ok && !o.store.get(machine, sessionId)?.pending) o.store.setPending(machine, sessionId, p);
      log(`${action} en ${machine}/${sessionId.slice(0, 8)}: ${r.ok ? "ok" : (r as any).reason}`);
      return send(res, 200, r);
    } catch (err) {
      log(`error: ${(err as Error).message}`);
      return send(res, 500);
    }
  });

  await new Promise<void>((ok) => srv.listen(port, "127.0.0.1", ok));
  const address = srv.address() as { address: string; port: number };
  port = address.port;
  return { address, close: () => new Promise<void>((ok) => { o.bus.close(); srv.close(() => ok()); srv.closeAllConnections(); }) };
}

/** Defensa: aunque un agente mande socket o token, el centro no los guarda. */
function clean(s: any): PublicSession {
  const { socket: _s, token: _t, archived: _a, machine: _m, ...rest } = s ?? {};
  return { ...rest, canMessage: !!rest.canMessage };
}
