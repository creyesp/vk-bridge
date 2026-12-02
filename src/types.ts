export type Agent = "claude" | "codex";
export type Status = "In progress" | "In review" | "Done";

export type HookEvent = {
  agent: Agent;
  hook_event_name: string;
  session_id: string;
  cwd: string;
  transcript_path?: string;
  prompt?: string;
  session_title?: string;
  last_assistant_message?: string;
  notification_type?: string;
  error?: string;
  agent_id?: string;
  source?: string;
  env: {
    entrypoint?: string;
    claudecode?: string;
    ignore?: string;
    messagingSocket?: string;
    messagingToken?: string;
    codexExec?: string;
   uid?: string; };
};

export type MachineMode = "present" | "away";

export type Question = {
  question: string;
  header?: string;
  multiSelect: boolean;
  options: { label: string; description?: string }[];
};

/** Un pedido de la sesión que espera respuesta: un permiso o una pregunta interactiva. */
export type Pending = {
  requestId: string;
  kind: "permission" | "question";
  /** Se puede contestar desde el tablero (el hook está esperando). */
  actionable: boolean;
  tool: string;
  description?: string;
  inputPreview?: string;
  questions?: Question[];
  createdAt: string;
};

export type Decision =
  | { kind: "permission"; behavior: "allow" | "deny"; message?: string }
  | { kind: "question"; answers: Record<string, string> };
