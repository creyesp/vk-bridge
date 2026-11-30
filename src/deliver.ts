import net from "node:net";

export type DeliverResult = { ok: true } | { ok: false; reason: string };
export type DeliverFn = (socketPath: string, token: string, text: string) => Promise<DeliverResult>;

/**
 * Entrega un mensaje a una sesión viva de Claude Code por su socket de mensajería
 * (protocolo en docs/notes/messaging-socket.md). El socket no responde: éxito = conectar y escribir.
 */
export function deliverMessage(
  socketPath: string, token: string, text: string, timeoutMs = 2000,
  connect: (p: string) => net.Socket = (p) => net.createConnection(p),
): Promise<DeliverResult> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: DeliverResult) => { if (!done) { done = true; clearTimeout(timer); sock.destroy(); resolve(r); } };
    const sock = connect(socketPath);
    const timer = setTimeout(() => finish({ ok: false, reason: "sin respuesta" }), timeoutMs);
    sock.on("error", (e: NodeJS.ErrnoException) =>
      finish({ ok: false, reason: e.code === "ENOENT" || e.code === "ECONNREFUSED" ? "sesión cerrada" : `error de socket (${e.code ?? e.message})` }));
    sock.on("connect", () => {
      const payload = JSON.stringify({ type: "auth", token }) + "\n" + JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n";
      sock.end(payload, () => finish({ ok: true }));
    });
  });
}
