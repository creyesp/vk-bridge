import { randomUUID } from "node:crypto";
import { redact, redactInput } from "../redact.ts";
import type { Decision, Pending, Question } from "../types.ts";

/** Arma el pedido a partir del input de un hook síncrono; null si no es un permiso ni una pregunta. */
export function pendingFromHook(input: any, now: Date, actionable: boolean): Pending | null {
  const base = { requestId: randomUUID(), actionable, tool: String(input?.tool_name ?? ""), createdAt: now.toISOString() };
  if (input?.hook_event_name === "PermissionRequest" && input.tool_name !== "AskUserQuestion") {
    const ti = input.tool_input ?? {};
    return {
      ...base, kind: "permission",
      description: typeof ti.description === "string" ? redact(ti.description, 500) : undefined,
      inputPreview: redactInput(ti),
    };
  }
  if (input?.hook_event_name === "PreToolUse" && input.tool_name === "AskUserQuestion" && Array.isArray(input.tool_input?.questions)) {
    return { ...base, kind: "question", questions: input.tool_input.questions as Question[] };
  }
  return null;
}

/** El JSON que el hook imprime para que Claude Code tome la decisión. */
export function hookOutput(input: any, d: Decision): object {
  if (d.kind === "permission") {
    const decision: Record<string, unknown> = { behavior: d.behavior };
    if (d.behavior === "deny" && d.message) decision.message = d.message;
    return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision } };
  }
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse", permissionDecision: "allow",
      updatedInput: { ...(input?.tool_input ?? {}), answers: d.answers },
    },
  };
}

/** Las etiquetas elegidas por pregunta, en el formato de AskUserQuestion (multi-selección unida con coma). */
export function answersFor(questions: Question[], chosen: Record<string, string[]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of questions) {
    const labels = chosen[q.question];
    if (labels && labels.length) out[q.question] = labels.join(", ");
  }
  return out;
}

type Waiter = { sessionId: string; pending: Pending; done: (d: Decision | null) => void; timer?: NodeJS.Timeout };

/**
 * Pedidos abiertos por sesión, en cola: Claude puede pedir varios permisos a la vez (p. ej. leer 5 archivos).
 * El tablero ve el más viejo. Cada pedido se resuelve una sola vez: por decisión, vencimiento, cancelación o clear.
 */
export class PendingRegistry {
  private bySession = new Map<string, Waiter[]>();
  private byRequest = new Map<string, Waiter>();

  /** Registra el pedido y espera la decisión hasta `ms`; con ms <= 0 lo deja visible sin esperar. */
  wait(sessionId: string, p: Pending, ms: number): Promise<Decision | null> {
    return new Promise((resolve) => {
      const w: Waiter = { sessionId, pending: p, done: (d) => { this.drop(w); resolve(d); } };
      this.bySession.set(sessionId, [...(this.bySession.get(sessionId) ?? []), w]);
      this.byRequest.set(p.requestId, w);
      if (ms > 0) w.timer = setTimeout(() => w.done(null), ms);
      else resolve(null);
    });
  }
  resolve(requestId: string, d: Decision): "ok" | "unknown" {
    const w = this.byRequest.get(requestId);
    if (!w) return "unknown";
    w.done(d);
    return "ok";
  }
  cancel(requestId: string): void { this.byRequest.get(requestId)?.done(null); }
  /** El que ve el tablero: el primero que se puede contestar; si no hay, el primero que solo se muestra. */
  current(sessionId: string): Pending | undefined {
    const q = this.bySession.get(sessionId) ?? [];
    return (q.find((w) => w.pending.actionable) ?? q[0])?.pending;
  }
  count(sessionId: string): number { return this.bySession.get(sessionId)?.length ?? 0; }
  list(sessionId: string): Pending[] { return (this.bySession.get(sessionId) ?? []).map((w) => w.pending); }
  clear(sessionId: string): void { for (const w of [...(this.bySession.get(sessionId) ?? [])]) w.done(null); }
  private drop(w: Waiter): void {
    if (w.timer) clearTimeout(w.timer);
    const rest = (this.bySession.get(w.sessionId) ?? []).filter((x) => x !== w);
    if (rest.length) this.bySession.set(w.sessionId, rest); else this.bySession.delete(w.sessionId);
    this.byRequest.delete(w.pending.requestId);
  }
}
