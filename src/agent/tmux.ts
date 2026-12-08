import { execFile } from "node:child_process";

/** Corre un programa sin shell: cada valor es un argumento, y `input` va por stdin. */
export type Run = (file: string, args: string[], input?: string) => Promise<{ code: number; stdout: string }>;

export const realRun: Run = (file, args, input) => new Promise((ok) => {
  const child = execFile(file, args, { timeout: 5000, maxBuffer: 1024 * 1024 }, (e, stdout) =>
    ok({ code: e ? (typeof (e as any).code === "number" ? (e as any).code : 1) : 0, stdout: String(stdout ?? "") }));
  child.stdin?.end(input ?? "");
});

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function tmuxAlive(run: Run, tmuxBin: string, target: string): Promise<boolean> {
  return (await run(tmuxBin, ["has-session", "-t", target])).code === 0;
}

export async function capture(run: Run, tmuxBin: string, target: string): Promise<string> {
  return (await run(tmuxBin, ["capture-pane", "-p", "-t", target])).stdout;
}

/** Pega el texto en el cuadro de la sesión, sin mandarlo: buffer por stdin y pegado como bloque. */
export async function paste(run: Run, tmuxBin: string, target: string, sessionId: string, text: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const buf = `vkb-${sessionId.slice(0, 8)}`;
  if ((await run(tmuxBin, ["load-buffer", "-b", buf, "-"], text)).code !== 0) return { ok: false, reason: "tmux no cargó el mensaje" };
  if ((await run(tmuxBin, ["paste-buffer", "-p", "-d", "-b", buf, "-t", target])).code !== 0) return { ok: false, reason: "tmux no pegó el mensaje" };
  return { ok: true };
}

export async function pressEnter(run: Run, tmuxBin: string, target: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  return (await run(tmuxBin, ["send-keys", "-t", target, "Enter"])).code === 0 ? { ok: true } : { ok: false, reason: "tmux no mandó Enter" };
}

/**
 * Pega el texto en la sesión como si se tipeara: buffer cargado por stdin, pegado como bloque (-p, para que
 * varias líneas no se manden de a una), y Enter aparte. La guardia de pantalla la hace quien llama, justo antes.
 */
export async function pasteAndSend(
  run: Run, tmuxBin: string, target: string, sessionId: string, text: string, sleep: (ms: number) => Promise<void> = sleepMs,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const buf = `vkb-${sessionId.slice(0, 8)}`;
  if ((await run(tmuxBin, ["load-buffer", "-b", buf, "-"], text)).code !== 0) return { ok: false, reason: "tmux no cargó el mensaje" };
  if ((await run(tmuxBin, ["paste-buffer", "-p", "-d", "-b", buf, "-t", target])).code !== 0) return { ok: false, reason: "tmux no pegó el mensaje" };
  await sleep(300);
  if ((await run(tmuxBin, ["send-keys", "-t", target, "Enter"])).code !== 0) return { ok: false, reason: "tmux no mandó Enter" };
  return { ok: true };
}
