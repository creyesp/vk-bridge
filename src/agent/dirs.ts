import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, sep } from "node:path";

export type DirList = { ok: true; path: string; parent?: string; dirs: { name: string; repo: boolean }[] } | { ok: false; reason: string };
const MAX = 500;

/** Las carpetas de una ruta, para elegir dónde crear una sesión. Solo dentro del home, sin ocultas ni archivos. */
export function listDirs(path: string, home: string): DirList {
  const realHome = realpathSync(home);
  const want = path ? path : realHome;
  if (!isAbsolute(want)) return { ok: false, reason: "la ruta tiene que ser absoluta" };
  let real: string;
  try { real = realpathSync(want); } catch { return { ok: false, reason: "la carpeta no existe" }; }
  if (real !== realHome && !real.startsWith(realHome + sep)) return { ok: false, reason: "la carpeta tiene que estar dentro del home" };
  if (!statSync(real).isDirectory()) return { ok: false, reason: "no es una carpeta" };
  const dirs: { name: string; repo: boolean }[] = [];
  let names: string[] = [];
  try { names = readdirSync(real); } catch { return { ok: false, reason: "no se puede leer la carpeta" }; }
  for (const name of names.sort((a, b) => a.localeCompare(b))) {
    if (name.startsWith(".")) continue;
    const p = join(real, name);
    try {
      if (!statSync(p).isDirectory()) continue;
      const rp = realpathSync(p); // un atajo que sale del home no se ofrece
      if (rp !== realHome && !rp.startsWith(realHome + sep)) continue;
    } catch { continue; }
    dirs.push({ name, repo: existsSync(join(p, ".git")) });
    if (dirs.length >= MAX) break;
  }
  return { ok: true, path: real, parent: real === realHome ? undefined : dirname(real), dirs };
}
