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
  };
};
