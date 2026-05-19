// ─── Agent & Session State ───────────────────────────────────────────────────

export type AgentStatus = "idle" | "working" | "waiting-for-input" | "error" | "done";

export interface AgentThread {
  /** Unique ID for this agent thread within a VS Code instance */
  threadId: string;
  /** Human-readable name (e.g. "Chat 1", or the first prompt truncated) */
  label: string;
  /** Current status */
  status: AgentStatus;
  /** The prompt/question the agent is waiting on (when status = waiting-for-input) */
  pendingQuestion?: string;
  /** Last N messages in the conversation */
  messages: ChatMessage[];
  /** When this thread was last updated */
  updatedAt: number;
  /** When this thread was created */
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  /** Plain text content (for user messages or assistant text segments) */
  content: string;
  timestamp: number;
  /** Rich response parts for assistant messages (tool calls, thinking, text) */
  parts?: ResponsePart[];
}

export type ResponsePart =
  | { kind: "text"; value: string }
  | { kind: "thinking"; value: string }
  | { kind: "tool"; toolId: string; label: string };

export interface VSCodeInstance {
  /** Unique ID for this VS Code instance (stable across restarts) */
  instanceId: string;
  /** Workspace folder name (e.g. "startup-advisor") */
  projectName: string;
  /** Full workspace path */
  workspacePath: string;
  /** All active agent threads in this instance */
  threads: AgentThread[];
  /** Connection status to the aggregator */
  connected: boolean;
  /** Last heartbeat timestamp */
  lastHeartbeat: number;
}

// ─── WebSocket Protocol ─────────────────────────────────────────────────────

/**
 * Messages sent FROM a VS Code extension instance TO the aggregator.
 */
export type ExtensionToAggregatorMessage =
  | { type: "register"; instanceId: string; projectName: string; workspacePath: string }
  | { type: "heartbeat"; instanceId: string }
  | { type: "state-update"; instanceId: string; threads: AgentThread[] }
  | { type: "notification"; instanceId: string; event: NotificationEvent };

/**
 * Messages sent FROM the aggregator TO a VS Code extension instance.
 */
export type AggregatorToExtensionMessage =
  | { type: "reply"; threadId: string; content: string }
  | { type: "command"; threadId: string; command: AgentCommand }
  | { type: "ack"; messageType: string };

/**
 * Messages sent FROM the PWA TO the aggregator.
 */
export type PwaToAggregatorMessage =
  | { type: "subscribe"; token: string }
  | { type: "reply"; instanceId: string; threadId: string; content: string }
  | { type: "command"; instanceId: string; threadId: string; command: AgentCommand }
  | { type: "push-subscription"; subscription: PushSubscriptionJSON };

/**
 * Messages sent FROM the aggregator TO the PWA.
 */
export type AggregatorToPwaMessage =
  | { type: "auth-ok" }
  | { type: "auth-fail"; reason: string }
  | { type: "full-state"; instances: VSCodeInstance[] }
  | { type: "instance-update"; instance: VSCodeInstance }
  | { type: "instance-disconnected"; instanceId: string }
  | { type: "notification"; event: NotificationEvent };

export type AgentCommand = "proceed" | "stop" | "retry";

// ─── Notifications ──────────────────────────────────────────────────────────

export interface NotificationEvent {
  instanceId: string;
  threadId: string;
  projectName: string;
  threadLabel: string;
  eventType: "waiting-for-input" | "task-completed" | "agent-error";
  message: string;
  timestamp: number;
}

// ─── Push Notification Payload ──────────────────────────────────────────────

export interface PushPayload {
  title: string;
  body: string;
  data: {
    instanceId: string;
    threadId: string;
    eventType: NotificationEvent["eventType"];
  };
}
