/** Enmascara lo que parece un secreto y recorta, para que el pedido de permiso viaje al centro sin claves. */
const MASK = "•••";
const PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[abposr]-[A-Za-z0-9-]{8,}/g,
  /vkm_[A-Za-z0-9_-]{20,}/g,
];
// En JSON la clave va entre comillas: "token": "…", "messagingToken":"…".
const QUOTED_KEY = /("[A-Za-z_-]*(?:password|passwd|token|secret|api[_-]?key)"\s*:\s*")[^"]*/gi;
const AFTER_KEY = /((?:password|passwd|token|secret|api[_-]?key)\s*[=:]\s*)(["']?)[^\s"&'`]+/gi;
const BEARER = /(Authorization:\s*(?:Bearer|Basic|Token)\s+)[^\s"'`]+/gi;

export function redact(text: string, max = 2000): string {
  let out = text;
  for (const re of PATTERNS) out = out.replace(re, MASK);
  out = out.replace(BEARER, `$1${MASK}`).replace(QUOTED_KEY, `$1${MASK}`).replace(AFTER_KEY, `$1$2${MASK}`);
  return out.length > max ? out.slice(0, max - 1) + "…" : out;
}

const SECRET_KEY = /(pass(word|wd)?|token|secret|api[_-]?key|authorization|credential)/i;

/** Enmascara un input de herramienta antes de serializarlo: los strings y los valores de claves que suenan a secreto. */
export function redactInput(input: unknown, max = 2000): string {
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === "string") return key && SECRET_KEY.test(key) ? MASK : redact(v, Number.MAX_SAFE_INTEGER);
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  return redact(JSON.stringify(walk(input) ?? {}), max);
}
