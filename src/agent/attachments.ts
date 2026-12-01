import { mkdirSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { join } from "node:path";

const SID = /^[A-Za-z0-9_-]{1,100}$/;

/** Un nombre de archivo sin rutas ni caracteres raros, para guardarlo en la carpeta de adjuntos. */
export function safeName(name: string): string {
  const last = String(name).split(/[\\/]/).pop() ?? "";
  const clean = last.replace(/[^\p{L}\p{N} ._()-]/gu, "_").replace(/^[.\s]+/, "").trim();
  if (!clean) return "archivo";
  if (clean.length <= 120) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : "";
  return clean.slice(0, 120 - ext.length) + ext;
}

/** Guarda un adjunto en <dir>/<sesión>/<fecha>-<nombre>, permisos 600, sin pisar otro. */
export function saveAttachment(dir: string, sessionId: string, name: string, data: Buffer, now = new Date()): string {
  if (!SID.test(sessionId)) throw new Error("sesión inválida");
  const d = join(dir, sessionId);
  mkdirSync(d, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
  const base = safeName(name);
  let p = join(d, `${stamp}-${base}`);
  for (let i = 2; existsSync(p); i++) p = join(d, `${stamp}-${i}-${base}`);
  writeFileSync(p, data, { mode: 0o600, flag: "wx" });
  chmodSync(p, 0o600);
  return p;
}

export function withAttachments(text: string, paths: string[]): string {
  const lines = paths.map((p) => `Adjunto: ${p}`).join("\n");
  if (!lines) return text;
  return text ? `${text}\n\n${lines}` : lines;
}
