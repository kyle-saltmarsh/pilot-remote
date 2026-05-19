import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import type { AgentThread, ChatMessage, AgentStatus, NotificationEvent, ResponsePart } from "@pilot-remote/shared";

/**
 * Monitors GitHub Copilot agent conversations by reading VS Code's chatSessions
 * diff-based JSONL files, which contain the complete conversation state including
 * post-tool-result text that the transcript log drops during compaction.
 *
 * chatSessions file format:
 *   Each line is a JSON diff operation:
 *   - kind 0: Full snapshot { kind: 0, v: <full session state> }
 *   - kind 1: Set value    { kind: 1, k: [path], v: value }
 *   - kind 2: Push to array { kind: 2, k: [path], v: [items] }
 *   - kind 3: Delete key   { kind: 3, k: [path] }
 *
 * The reconstructed state has:
 *   state.requests[]: Array of user requests, each with:
 *     - message.text: User message text
 *     - response[]: Array of response parts (text, thinking, tools)
 *     - result: Metadata (timings, etc.)
 *     - timestamp: When the request was made
 */

interface SessionState {
  sessionId: string;
  fileOffset: number;
  lastModified: number;
  /** Reconstructed chatSession state from diff operations */
  state: Record<string, unknown> | null;
}

export class AgentMonitor {
  private threads = new Map<string, AgentThread>();
  private sessions = new Map<string, SessionState>();
  private changeListeners: Array<() => void> = [];
  private notificationListeners: Array<(event: NotificationEvent) => void> = [];
  private disposables: vscode.Disposable[] = [];
  private instanceId: string;
  private projectName: string;
  private workspacePath: string;
  private chatSessionsDir: string | undefined;
  private pollTimer: ReturnType<typeof setInterval> | undefined;
  private idleCheckTimer: ReturnType<typeof setInterval> | undefined;

  constructor(instanceId: string) {
    this.instanceId = instanceId;
    const folders = vscode.workspace.workspaceFolders;
    this.projectName = folders?.[0]?.name ?? "Unknown";
    this.workspacePath = folders?.[0]?.uri.fsPath ?? "";
  }

  start(context: vscode.ExtensionContext) {
    this.chatSessionsDir = this.findChatSessionsDir(context);

    if (this.chatSessionsDir) {
      console.log("[Pilot Remote] Watching chatSessions at:", this.chatSessionsDir);
      this.scanSessions();
      this.pollTimer = setInterval(() => this.scanSessions(), 500);
      this.disposables.push({ dispose: () => clearInterval(this.pollTimer!) });
      this.idleCheckTimer = setInterval(() => this.checkIdleState(), 5000);
      this.disposables.push({ dispose: () => clearInterval(this.idleCheckTimer!) });
    } else {
      console.warn("[Pilot Remote] Could not find chatSessions directory");
    }
  }

  private findChatSessionsDir(context: vscode.ExtensionContext): string | undefined {
    const storagePath = context.storageUri?.fsPath;
    if (!storagePath) return undefined;

    const workspaceStorageDir = path.dirname(storagePath);
    const chatSessionsDir = path.join(workspaceStorageDir, "chatSessions");

    if (fs.existsSync(chatSessionsDir)) {
      return chatSessionsDir;
    }

    return undefined;
  }

  private scanSessions() {
    if (!this.chatSessionsDir) return;

    let changed = false;

    try {
      const files = fs.readdirSync(this.chatSessionsDir).filter((f) => f.endsWith(".jsonl"));

      for (const file of files) {
        const sessionId = file.replace(".jsonl", "");
        const filePath = path.join(this.chatSessionsDir, file);
        const stat = fs.statSync(filePath);

        const existing = this.sessions.get(sessionId);
        const offset = existing?.fileOffset ?? 0;

        if (stat.size <= offset) continue;

        // Read new content from the file
        const fd = fs.openSync(filePath, "r");
        const buffer = Buffer.alloc(stat.size - offset);
        fs.readSync(fd, buffer, 0, buffer.length, offset);
        fs.closeSync(fd);

        const newContent = buffer.toString("utf-8");
        const lines = newContent.split("\n").filter((l) => l.trim());

        let session: SessionState = existing ?? {
          sessionId,
          fileOffset: 0,
          lastModified: 0,
          state: null,
        };

        let needsFullReread = false;

        for (const line of lines) {
          try {
            const entry = JSON.parse(line) as { kind: number; k?: (string | number)[]; v?: unknown; i?: number };

            if (entry.kind === 0) {
              // Full snapshot — if we already had state and see another snapshot,
              // the file was rewritten (compaction). Re-read from scratch.
              if (session.state !== null && offset > 0) {
                needsFullReread = true;
                break;
              }
              session.state = entry.v as Record<string, unknown>;
            } else if (session.state !== null) {
              this.applyDiff(session.state, entry);
            }
          } catch {
            // Skip malformed lines
          }
        }

        if (needsFullReread) {
          // File was compacted — re-read from the beginning
          session.state = null;
          session.fileOffset = 0;
          const fullContent = fs.readFileSync(filePath, "utf-8");
          const allLines = fullContent.split("\n").filter((l) => l.trim());
          for (const line of allLines) {
            try {
              const entry = JSON.parse(line) as { kind: number; k?: (string | number)[]; v?: unknown; i?: number };
              if (entry.kind === 0) {
                session.state = entry.v as Record<string, unknown>;
              } else if (session.state !== null) {
                this.applyDiff(session.state, entry);
              }
            } catch { /* skip */ }
          }
          session.fileOffset = stat.size;
        } else {
          session.fileOffset = stat.size;
        }

        session.lastModified = stat.mtimeMs;
        this.sessions.set(sessionId, session);

        if (session.state) {
          const prevThread = this.threads.get(sessionId);
          const { thread, status } = this.buildThread(sessionId, session);
          const threadChanged =
            !prevThread ||
            prevThread.status !== status ||
            prevThread.updatedAt < thread.updatedAt ||
            prevThread.messages.length !== thread.messages.length ||
            (prevThread.messages.at(-1)?.content.length ?? 0) !== (thread.messages.at(-1)?.content.length ?? 0);
          this.threads.set(sessionId, thread);

          if (threadChanged) {
            changed = true;
          }
        }
      }
    } catch (error) {
      console.error("[Pilot Remote] Error scanning chatSessions:", error);
    }

    if (changed) {
      this.emitChange();
    }
  }

  private applyDiff(state: Record<string, unknown>, entry: { kind: number; k?: (string | number)[]; v?: unknown; i?: number }) {
    const keys = entry.k;
    if (!keys || keys.length === 0) return;

    if (entry.kind === 1) {
      // Set value at path
      let obj: unknown = state;
      for (let i = 0; i < keys.length - 1; i++) {
        obj = (obj as Record<string | number, unknown>)[keys[i]];
        if (obj === null || obj === undefined) return;
      }
      (obj as Record<string | number, unknown>)[keys[keys.length - 1]] = entry.v;
    } else if (entry.kind === 2) {
      // Push to array at path
      let obj: unknown = state;
      for (let i = 0; i < keys.length - 1; i++) {
        obj = (obj as Record<string | number, unknown>)[keys[i]];
        if (obj === null || obj === undefined) return;
      }
      const target = keys[keys.length - 1];
      const container = obj as Record<string | number, unknown>;
      let arr = container[target] as unknown[];
      if (!Array.isArray(arr)) {
        arr = [];
        container[target] = arr;
      }
      // If entry.i is set, truncate array to that length before pushing
      if (entry.i !== undefined) {
        arr.length = entry.i;
      }
      const items = entry.v as unknown[];
      if (Array.isArray(items)) {
        arr.push(...items);
      }
    } else if (entry.kind === 3) {
      // Delete key at path
      let obj: unknown = state;
      for (let i = 0; i < keys.length - 1; i++) {
        obj = (obj as Record<string | number, unknown>)[keys[i]];
        if (obj === null || obj === undefined) return;
      }
      delete (obj as Record<string | number, unknown>)[keys[keys.length - 1]];
    }
  }

  private buildThread(sessionId: string, session: SessionState): { thread: AgentThread; status: AgentStatus } {
    const state = session.state!;
    const requests = (state.requests ?? []) as Array<Record<string, unknown>>;
    const existing = this.threads.get(sessionId);
    const now = Date.now();

    // Build messages from requests
    const messages: ChatMessage[] = [];
    let lastTimestamp = 0;
    let lastUserPrompt = "";
    let lastAssistantContent = "";
    let hasActiveRequest = false;

    for (const req of requests) {
      const timestamp = (req.timestamp as number) ?? 0;
      if (timestamp > lastTimestamp) lastTimestamp = timestamp;

      // User message
      const msg = req.message as Record<string, unknown> | undefined;
      const userText = (msg?.text as string) ?? "";
      if (userText) {
        const isNoise = userText.startsWith("[Terminal ") || userText.startsWith("[File ");
        if (!isNoise) {
          lastUserPrompt = userText;
          messages.push({
            id: (req.requestId as string) ?? `user-${timestamp}`,
            role: "user",
            content: userText,
            timestamp,
          });
        }
      }

      // Assistant response — split into separate messages per group
      const response = (req.response ?? []) as Array<Record<string, unknown>>;
      const result = req.result as Record<string, unknown> | undefined;

      // Determine if this request has completed
      const hasResult = result !== undefined && result !== null && Object.keys(result).length > 0;
      if (!hasResult && response.length > 0) {
        hasActiveRequest = true;
      }

      // Get response timestamp from result timings or request timestamp
      const timings = result?.timings as Record<string, number> | undefined;
      const responseTs = timings?.lastRequestEnded ?? timestamp;
      if (responseTs > lastTimestamp) lastTimestamp = responseTs;

      // Group consecutive parts by kind, then emit one message per group
      const reqId = (req.requestId as string) ?? `req-${timestamp}`;
      let groupIdx = 0;
      let textAccum = "";
      let thinkingAccum: ResponsePart[] = [];
      let toolAccum: ResponsePart[] = [];

      const flushText = () => {
        const trimmed = textAccum.trim();
        if (trimmed) {
          lastAssistantContent = trimmed;
          messages.push({
            id: `${reqId}-${groupIdx++}`,
            role: "assistant",
            content: trimmed,
            timestamp: responseTs,
          });
        }
        textAccum = "";
      };

      const flushThinking = () => {
        if (thinkingAccum.length > 0) {
          messages.push({
            id: `${reqId}-${groupIdx++}`,
            role: "assistant",
            content: "",
            timestamp: responseTs,
            parts: [...thinkingAccum],
          });
          thinkingAccum = [];
        }
      };

      const flushTools = () => {
        if (toolAccum.length > 0) {
          messages.push({
            id: `${reqId}-${groupIdx++}`,
            role: "assistant",
            content: "",
            timestamp: responseTs,
            parts: [...toolAccum],
          });
          toolAccum = [];
        }
      };

      for (const part of response) {
        const kind = (part.kind as string) ?? "";
        const value = (part.value as string) ?? "";

        if (kind === "thinking" && value) {
          flushText();
          flushTools();
          thinkingAccum.push({ kind: "thinking", value });
        } else if (kind === "toolInvocationSerialized") {
          const toolId = part.toolId as string | undefined;
          if (!toolId) continue; // Skip incomplete tool parts (mid-stream)
          flushText();
          flushThinking();
          const invMsg = part.invocationMessage as Record<string, unknown> | undefined;
          const label = (invMsg?.value as string) ?? toolId;
          toolAccum.push({ kind: "tool", toolId, label });
        } else if (kind === "" && value.trim()) {
          flushThinking();
          flushTools();
          textAccum += value;
        }
      }

      // Flush remaining
      flushText();
      flushThinking();
      flushTools();
    }

    // Determine status
    let status: AgentStatus;
    const elapsed = now - lastTimestamp;

    if (hasActiveRequest) {
      status = elapsed > 120_000 ? "done" : "working";
    } else if (requests.length > 0) {
      status = elapsed > 120_000 ? "done" : "waiting-for-input";
    } else {
      status = "idle";
    }

    // Build label
    const label = lastUserPrompt
      ? lastUserPrompt.slice(0, 60).replace(/\n/g, " ").trim() || "Session " + sessionId.slice(0, 8)
      : "Session " + sessionId.slice(0, 8);

    // Keep last 200 messages (higher limit since responses are split into multiple messages)
    const trimmedMessages = messages.slice(-200);

    const thread: AgentThread = {
      threadId: sessionId,
      label,
      status,
      messages: trimmedMessages,
      pendingQuestion: status === "waiting-for-input" ? lastAssistantContent.slice(0, 500) : undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: lastTimestamp || now,
    };

    // Check for notification
    const previousStatus = existing?.status;
    if (previousStatus && previousStatus !== status) {
      this.checkForNotification(thread, previousStatus);
    }

    return { thread, status };
  }

  private checkIdleState() {
    const now = Date.now();
    let changed = false;

    for (const [sessionId] of this.sessions) {
      const thread = this.threads.get(sessionId);
      if (!thread) continue;

      const elapsed = now - thread.updatedAt;
      const isStale = elapsed > 120_000;

      if (isStale && (thread.status === "waiting-for-input" || thread.status === "working")) {
        thread.status = "done";
        thread.updatedAt = now;
        changed = true;
      }
    }

    if (changed) {
      this.emitChange();
    }
  }

  // Public API

  getThreads(): AgentThread[] {
    return Array.from(this.threads.values());
  }

  getProjectName(): string {
    return this.projectName;
  }

  getWorkspacePath(): string {
    return this.workspacePath;
  }

  private chatCommandsLogged = false;

  async sendReply(threadId: string, content: string) {
    const log = AgentMonitor.outputChannel;
    try {
      const thread = this.threads.get(threadId);
      const threadTitle = thread?.label ?? threadId.slice(0, 8);
      log.appendLine(`[sendReply] to="${threadTitle}" id=${threadId} content="${content.slice(0, 60)}"`);

      // Construct the VS Code internal session URI (vscode-chat-session://local/{base64url(sessionId)})
      // This matches LocalChatSessionUri.forSession() from VS Code source
      const encodedId = Buffer.from(threadId).toString("base64url");
      const sessionUri = vscode.Uri.from({
        scheme: "vscode-chat-session",
        authority: "local",
        path: `/${encodedId}`,
      });
      log.appendLine(`[sendReply] sessionUri=${sessionUri.toString()}`);

      // Open the session as a chat editor tab — this loads the correct session model
      await vscode.commands.executeCommand("vscode.open", sessionUri);
      log.appendLine(`[sendReply] vscode.open succeeded`);

      // Wait for the editor to resolve, render, and focus
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Focus the chat input in the now-active chat editor
      await vscode.commands.executeCommand("workbench.action.chat.focusInput");
      log.appendLine(`[sendReply] focusInput completed`);

      // Type the message into the focused chat input
      await vscode.commands.executeCommand("type", { text: content });
      log.appendLine(`[sendReply] typed message`);

      // Submit the message via the focused chat widget
      await vscode.commands.executeCommand("workbench.action.chat.submit");
      log.appendLine(`[sendReply] submit completed`);

      if (thread) {
        thread.status = "working";
        thread.pendingQuestion = undefined;
        thread.updatedAt = Date.now();
        this.emitChange();
      }
    } catch (error) {
      log.appendLine(`[sendReply] ERROR: ${error}`);
      vscode.window.showErrorMessage(`[Pilot Remote] sendReply failed: ${error}`);
    }
  }

  private static _outputChannel: vscode.OutputChannel | undefined;
  static get outputChannel(): vscode.OutputChannel {
    if (!AgentMonitor._outputChannel) {
      AgentMonitor._outputChannel = vscode.window.createOutputChannel("Pilot Remote");
    }
    return AgentMonitor._outputChannel;
  }

  onStateChange(listener: () => void): vscode.Disposable {
    this.changeListeners.push(listener);
    return { dispose: () => { this.changeListeners = this.changeListeners.filter((l) => l !== listener); } };
  }

  onNotification(listener: (event: NotificationEvent) => void): vscode.Disposable {
    this.notificationListeners.push(listener);
    return { dispose: () => { this.notificationListeners = this.notificationListeners.filter((l) => l !== listener); } };
  }

  dispose() {
    for (const d of this.disposables) { d.dispose(); }
    this.disposables = [];
    this.threads.clear();
    this.sessions.clear();
  }

  private emitChange() {
    for (const listener of this.changeListeners) { listener(); }
  }

  private checkForNotification(thread: AgentThread, previousStatus: AgentStatus) {
    let eventType: NotificationEvent["eventType"] | undefined;

    if (thread.status === "waiting-for-input" && previousStatus === "working") {
      eventType = "waiting-for-input";
    } else if (thread.status === "done" && previousStatus !== "done") {
      eventType = "task-completed";
    } else if (thread.status === "error") {
      eventType = "agent-error";
    }

    if (eventType) {
      const event: NotificationEvent = {
        instanceId: this.instanceId,
        threadId: thread.threadId,
        projectName: this.projectName,
        threadLabel: thread.label,
        eventType,
        message: thread.pendingQuestion ?? "Agent " + eventType.replace(/-/g, " "),
        timestamp: Date.now(),
      };
      for (const listener of this.notificationListeners) { listener(event); }
    }
  }
}
