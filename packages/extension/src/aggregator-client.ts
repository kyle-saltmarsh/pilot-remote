import * as vscode from "vscode";
import WebSocket from "ws";
import type {
  AgentThread,
  ExtensionToAggregatorMessage,
  AggregatorToExtensionMessage,
  NotificationEvent,
} from "@pilot-remote/shared";
import type { AgentMonitor } from "./agent-monitor";

const RECONNECT_DELAYS = [1000, 2000, 5000, 10000, 30000];

export class AggregatorClient {
  private ws: WebSocket | undefined;
  private instanceId: string;
  private monitor: AgentMonitor;
  private context: vscode.ExtensionContext;
  private connected = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private replyListeners: Array<(threadId: string, content: string) => void> = [];
  private connectionListeners: Array<(connected: boolean) => void> = [];

  constructor(instanceId: string, monitor: AgentMonitor, context: vscode.ExtensionContext) {
    this.instanceId = instanceId;
    this.monitor = monitor;
    this.context = context;
  }

  connect() {
    if (this.ws?.readyState === WebSocket.OPEN) {
      return;
    }

    const config = vscode.workspace.getConfiguration("pilotRemote");
    const aggregatorUrl = config.get<string>("aggregatorUrl", "ws://localhost:9500");

    try {
      this.ws = new WebSocket(aggregatorUrl);

      this.ws.on("open", () => {
        this.connected = true;
        this.reconnectAttempt = 0;
        this.emitConnectionChange(true);

        // Register with aggregator
        this.send({
          type: "register",
          instanceId: this.instanceId,
          projectName: this.monitor.getProjectName(),
          workspacePath: this.monitor.getWorkspacePath(),
        });

        // Start heartbeat
        this.heartbeatTimer = setInterval(() => {
          this.send({ type: "heartbeat", instanceId: this.instanceId });
        }, 30_000);

        // Send current state
        this.sendStateUpdate(this.monitor.getThreads());

        console.log("[Pilot Remote] Connected to aggregator");
      });

      this.ws.on("message", (data) => {
        try {
          const msg = JSON.parse(data.toString()) as AggregatorToExtensionMessage;
          this.handleMessage(msg);
        } catch (error) {
          console.error("[Pilot Remote] Failed to parse message:", error);
        }
      });

      this.ws.on("close", () => {
        this.handleDisconnect();
      });

      this.ws.on("error", (error) => {
        console.error("[Pilot Remote] WebSocket error:", error.message);
      });
    } catch (error) {
      console.error("[Pilot Remote] Failed to connect:", error);
      this.scheduleReconnect();
    }
  }

  disconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = undefined;
    }
    this.connected = false;
    this.emitConnectionChange(false);
  }

  isConnected(): boolean {
    return this.connected;
  }

  sendStateUpdate(threads: AgentThread[]) {
    this.send({
      type: "state-update",
      instanceId: this.instanceId,
      threads,
    });
  }

  sendNotification(event: NotificationEvent) {
    this.send({
      type: "notification",
      instanceId: this.instanceId,
      event,
    });
  }

  onReply(listener: (threadId: string, content: string) => void) {
    this.replyListeners.push(listener);
  }

  onConnectionChange(listener: (connected: boolean) => void) {
    this.connectionListeners.push(listener);
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  private send(msg: ExtensionToAggregatorMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private handleMessage(msg: AggregatorToExtensionMessage) {
    switch (msg.type) {
      case "reply":
        for (const listener of this.replyListeners) {
          listener(msg.threadId, msg.content);
        }
        break;
      case "command":
        // Handle agent commands (proceed, stop, retry)
        this.handleCommand(msg.threadId, msg.command);
        break;
      case "ack":
        // Acknowledgment — no action needed
        break;
    }
  }

  private async handleCommand(threadId: string, command: string) {
    switch (command) {
      case "proceed":
        this.monitor.sendReply(threadId, "Yes, proceed.");
        break;
      case "stop":
        this.monitor.sendReply(threadId, "Stop. Do not continue.");
        break;
      case "retry":
        this.monitor.sendReply(threadId, "Try again with a different approach.");
        break;
    }
  }

  private handleDisconnect() {
    this.connected = false;
    this.emitConnectionChange(false);

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }

    console.log("[Pilot Remote] Disconnected from aggregator");
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    const delay = RECONNECT_DELAYS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS.length - 1)];
    this.reconnectAttempt++;

    console.log(`[Pilot Remote] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempt})`);
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delay);
  }

  private emitConnectionChange(connected: boolean) {
    for (const listener of this.connectionListeners) {
      listener(connected);
    }
  }
}
