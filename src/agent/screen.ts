/**
 * Lo que dice que en la pantalla de Claude Code hay un diálogo abierto (permiso, confianza de la carpeta, preguntas).
 * Distinguen mayúsculas: trabajando, el pie dice «esc to interrupt» en minúscula. Capturas: test/fixtures/claude-screens.
 */
export const DIALOG_MARKS: readonly string[] = ["Do you want to proceed?", "Esc to cancel", "Enter to confirm", "Enter to select"];

const isRule = (l: string | undefined) => !!l && /^─+$/.test(l.trim());

/** Si el cuadro de texto está libre para pegar: sin marcas de diálogo, y con la línea ❯ entre dos reglas. Ante la duda, no. */
export function screenIsFree(capture: string): boolean {
  const all = capture.split("\n");
  while (all.length && !all[all.length - 1].trim()) all.pop();
  const lines = all.slice(-30);
  if (lines.some((l) => DIALOG_MARKS.some((m) => l.includes(m)))) return false;
  // El cuadro: una línea ❯ con una regla justo arriba y otra más abajo (el texto ya escrito puede ocupar varias líneas).
  return lines.some((l, i) => l.trimStart().startsWith("❯") && isRule(lines[i - 1]) && lines.slice(i + 1).some(isRule));
}
