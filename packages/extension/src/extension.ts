import * as vscode from "vscode";
import { AgentMonitor } from "./agent-monitor";
import { AggregatorClient } from "./aggregator-client";

let aggregatorClient: AggregatorClient | undefined;
let agentMonitor: AgentMonitor | undefined;
let statusBarItem: vscode.StatusBarItem;

export function activate(context: vscode.ExtensionContext) {
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  statusBarItem.command = "pilot-remote.status";
  context.subscriptions.push(statusBarItem);

  const instanceId = getOrCreateInstanceId(context);

  agentMonitor = new AgentMonitor(instanceId);
  aggregatorClient = new AggregatorClient(instanceId, agentMonitor, context);

  context.subscriptions.push(
    vscode.commands.registerCommand("pilot-remote.start", () => {
      aggregatorClient?.connect();
      updateStatusBar("connecting");
    }),
    vscode.commands.registerCommand("pilot-remote.stop", () => {
      aggregatorClient?.disconnect();
      updateStatusBar("disconnected");
    }),
    vscode.commands.registerCommand("pilot-remote.status", () => {
      const state = aggregatorClient?.isConnected() ? "Connected" : "Disconnected";
      const threads = agentMonitor?.getThreads() ?? [];
      vscode.window.showInformationMessage(
        `Pilot Remote: ${state} | ${threads.length} thread(s) tracked`
      );
    })
  );

  // Auto-start if configured
  aggregatorClient.connect();
  updateStatusBar("connecting");

  // Start monitoring agent conversations
  agentMonitor.start(context);

  // Forward state changes to aggregator
  agentMonitor.onStateChange(() => {
    aggregatorClient?.sendStateUpdate(agentMonitor!.getThreads());
  });

  // Forward notification events (status transitions) to aggregator for push
  agentMonitor.onNotification((event) => {
    aggregatorClient?.sendNotification(event);
  });

  // Handle replies from phone
  aggregatorClient.onReply((threadId, content) => {
    agentMonitor?.sendReply(threadId, content);
  });

  aggregatorClient.onConnectionChange((connected) => {
    updateStatusBar(connected ? "connected" : "disconnected");
  });
}

export function deactivate() {
  aggregatorClient?.disconnect();
  agentMonitor?.dispose();
}

function getOrCreateInstanceId(context: vscode.ExtensionContext): string {
  // Use workspaceState so each VS Code window gets its own ID
  let id = context.workspaceState.get<string>("pilot-remote.instanceId");
  if (!id) {
    id = crypto.randomUUID();
    context.workspaceState.update("pilot-remote.instanceId", id);
  }
  return id;
}

function updateStatusBar(state: "connected" | "connecting" | "disconnected") {
  switch (state) {
    case "connected":
      statusBarItem.text = "$(radio-tower) Pilot Remote";
      statusBarItem.tooltip = "Connected to aggregator";
      statusBarItem.backgroundColor = undefined;
      break;
    case "connecting":
      statusBarItem.text = "$(sync~spin) Pilot Remote";
      statusBarItem.tooltip = "Connecting to aggregator...";
      statusBarItem.backgroundColor = undefined;
      break;
    case "disconnected":
      statusBarItem.text = "$(circle-slash) Pilot Remote";
      statusBarItem.tooltip = "Disconnected from aggregator";
      statusBarItem.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
      break;
  }
  statusBarItem.show();
}
