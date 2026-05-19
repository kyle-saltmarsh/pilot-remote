import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";
import { readFileSync, existsSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { randomBytes } from "crypto";
import type {
  VSCodeInstance,
  AgentThread,
  ExtensionToAggregatorMessage,
  AggregatorToExtensionMessage,
  PwaToAggregatorMessage,
  AggregatorToPwaMessage,
  NotificationEvent,
  PushPayload,
} from "@pilot-remote/shared";
import webpush from "web-push";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ─── Config ─────────────────────────────────────────────────────────────────

const EXTENSION_PORT = 9500; // Extensions connect here
const PWA_PORT = 9501;       // PWA connects here (also serves static files)
const HEARTBEAT_TIMEOUT = 60_000; // Consider instance dead after 60s without heartbeat

interface Config {
  authToken: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  vapidSubject: string;
}

// ─── State ──────────────────────────────────────────────────────────────────

const instances = new Map<string, VSCodeInstance>();
const extensionSockets = new Map<string, WebSocket>();
const pwaSockets = new Set<WebSocket>();
const pushSubscriptions: PushSubscriptionJSON[] = [];

// ─── Config Management ─────────────────────────────────────────────────────

function getConfigPath(): string {
  return join(__dirname, "..", "config.json");
}

function loadOrCreateConfig(): Config {
  const configPath = getConfigPath();

  if (existsSync(configPath)) {
    return JSON.parse(readFileSync(configPath, "utf-8")) as Config;
  }

  // Generate VAPID keys for web push
  const vapidKeys = webpush.generateVAPIDKeys();

  const config: Config = {
    authToken: randomBytes(32).toString("hex"),
    vapidPublicKey: vapidKeys.publicKey,
    vapidPrivateKey: vapidKeys.privateKey,
    vapidSubject: "mailto:pilot-remote@localhost",
  };

  writeFileSync(configPath, JSON.stringify(config, null, 2));
  console.log(`\n🔑 Auth token generated: ${config.authToken}`);
  console.log(`   Save this token — you'll enter it in the PWA to authenticate.\n`);

  return config;
}

// ─── Extension WebSocket Server ─────────────────────────────────────────────

function startExtensionServer(config: Config) {
  const wss = new WebSocketServer({ port: EXTENSION_PORT });

  wss.on("connection", (ws) => {
    console.log("[Extensions] New connection");

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as ExtensionToAggregatorMessage;
        handleExtensionMessage(ws, msg);
      } catch (error) {
        console.error("[Extensions] Failed to parse message:", error);
      }
    });

    ws.on("close", () => {
      // Find and remove this extension
      for (const [id, sock] of extensionSockets) {
        if (sock === ws) {
          extensionSockets.delete(id);
          const instance = instances.get(id);
          if (instance) {
            instance.connected = false;
            broadcastToPwa({ type: "instance-disconnected", instanceId: id });
          }
          console.log(`[Extensions] Instance ${id} disconnected`);
          break;
        }
      }
    });
  });

  console.log(`📡 Extension server listening on ws://localhost:${EXTENSION_PORT}`);
  return wss;
}

function handleExtensionMessage(ws: WebSocket, msg: ExtensionToAggregatorMessage) {
  switch (msg.type) {
    case "register": {
      extensionSockets.set(msg.instanceId, ws);
      const existing = instances.get(msg.instanceId);
      const instance: VSCodeInstance = {
        instanceId: msg.instanceId,
        projectName: msg.projectName,
        workspacePath: msg.workspacePath,
        threads: existing?.threads ?? [],
        connected: true,
        lastHeartbeat: Date.now(),
      };
      instances.set(msg.instanceId, instance);
      broadcastToPwa({ type: "instance-update", instance });
      console.log(`[Extensions] Registered: ${msg.projectName} (${msg.instanceId.slice(0, 8)})`);

      // Send ack
      sendToExtension(msg.instanceId, { type: "ack", messageType: "register" });
      break;
    }

    case "heartbeat": {
      const instance = instances.get(msg.instanceId);
      if (instance) {
        instance.lastHeartbeat = Date.now();
        if (!instance.connected) {
          instance.connected = true;
          broadcastToPwa({ type: "instance-update", instance });
          console.log(`[Heartbeat] Instance ${instance.projectName} reconnected`);
        }
      }
      break;
    }

    case "state-update": {
      const instance = instances.get(msg.instanceId);
      if (instance) {
        instance.threads = msg.threads;
        instance.lastHeartbeat = Date.now();
        broadcastToPwa({ type: "instance-update", instance });
      }
      break;
    }

    case "notification": {
      broadcastToPwa({ type: "notification", event: msg.event });
      sendPushNotification(msg.event);
      break;
    }
  }
}

// ─── PWA WebSocket Server + HTTP Static Files ───────────────────────────────

function startPwaServer(config: Config) {
  const httpServer = createServer((req, res) => {
    // CORS headers for PWA dev server
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    // Serve VAPID public key for push subscription
    if (req.url === "/api/vapid-key") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ key: config.vapidPublicKey }));
      return;
    }

    // Debug: show current instance state
    if (req.url === "/api/debug/state") {
      const state = Array.from(instances.values()).map((i) => ({
        instanceId: i.instanceId.slice(0, 8),
        projectName: i.projectName,
        connected: i.connected,
        threads: i.threads.length,
        lastHeartbeat: Math.floor((Date.now() - i.lastHeartbeat) / 1000) + "s ago",
        hasSocket: extensionSockets.has(i.instanceId),
      }));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ instances: state, pwaClients: pwaSockets.size }, null, 2));
      return;
    }

    // Serve auth token check
    if (req.url === "/api/auth" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        try {
          const { token } = JSON.parse(body) as { token: string };
          const valid = token === config.authToken;
          res.writeHead(valid ? 200 : 401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ valid }));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid request" }));
        }
      });
      return;
    }

    // Serve PWA static files (will be built into ../pwa/dist)
    const pwaDistPath = join(__dirname, "..", "..", "pwa", "dist");
    let filePath = join(pwaDistPath, req.url === "/" ? "index.html" : req.url!);

    // SPA fallback — serve index.html for non-file routes
    if (!existsSync(filePath)) {
      filePath = join(pwaDistPath, "index.html");
    }

    if (existsSync(filePath)) {
      const ext = filePath.split(".").pop();
      const contentTypes: Record<string, string> = {
        html: "text/html",
        js: "application/javascript",
        css: "text/css",
        json: "application/json",
        png: "image/png",
        svg: "image/svg+xml",
        ico: "image/x-icon",
      };
      res.writeHead(200, { "Content-Type": contentTypes[ext ?? "html"] ?? "text/plain" });
      res.end(readFileSync(filePath));
    } else {
      res.writeHead(404);
      res.end("Not found");
    }
  });

  const wss = new WebSocketServer({ server: httpServer });

  wss.on("connection", (ws) => {
    console.log("[PWA] New connection (awaiting auth)");
    let authenticated = false;

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as PwaToAggregatorMessage;

        if (msg.type === "subscribe") {
          if (msg.token === config.authToken) {
            authenticated = true;
            pwaSockets.add(ws);
            const response: AggregatorToPwaMessage = { type: "auth-ok" };
            ws.send(JSON.stringify(response));

            // Send full state immediately
            const fullState: AggregatorToPwaMessage = {
              type: "full-state",
              instances: Array.from(instances.values()),
            };
            ws.send(JSON.stringify(fullState));
            console.log("[PWA] Client authenticated");
          } else {
            const response: AggregatorToPwaMessage = { type: "auth-fail", reason: "Invalid token" };
            ws.send(JSON.stringify(response));
            console.log("[PWA] Auth failed — invalid token");
          }
          return;
        }

        if (!authenticated) {
          const response: AggregatorToPwaMessage = { type: "auth-fail", reason: "Not authenticated" };
          ws.send(JSON.stringify(response));
          return;
        }

        console.log(`[PWA] Received: ${msg.type}`, msg.type === "reply" ? `to ${msg.instanceId.slice(0,8)}` : "");
        handlePwaMessage(msg);
      } catch (error) {
        console.error("[PWA] Failed to parse message:", error);
      }
    });

    ws.on("close", () => {
      pwaSockets.delete(ws);
      console.log("[PWA] Client disconnected");
    });
  });

  httpServer.listen(PWA_PORT, "0.0.0.0", () => {
    console.log(`📱 PWA server listening on http://0.0.0.0:${PWA_PORT}`);
  });

  return wss;
}

function handlePwaMessage(msg: PwaToAggregatorMessage) {
  switch (msg.type) {
    case "reply": {
      console.log(`[PWA] Forwarding reply to extension ${msg.instanceId.slice(0,8)}: "${msg.content.slice(0,50)}"`);
      // Forward reply to the correct VS Code instance
      sendToExtension(msg.instanceId, {
        type: "reply",
        threadId: msg.threadId,
        content: msg.content,
      });
      break;
    }

    case "command": {
      sendToExtension(msg.instanceId, {
        type: "command",
        threadId: msg.threadId,
        command: msg.command,
      });
      break;
    }

    case "push-subscription": {
      pushSubscriptions.push(msg.subscription);
      console.log(`[Push] Registered subscription (total: ${pushSubscriptions.length})`);
      break;
    }
  }
}

// ─── Broadcast / Send Helpers ───────────────────────────────────────────────

function broadcastToPwa(msg: AggregatorToPwaMessage) {
  const data = JSON.stringify(msg);
  for (const ws of pwaSockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  }
}

function sendToExtension(instanceId: string, msg: AggregatorToExtensionMessage) {
  const ws = extensionSockets.get(instanceId);
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  } else {
    console.warn(`[Extensions] Cannot send to ${instanceId} — not connected`);
  }
}

// ─── Push Notifications ─────────────────────────────────────────────────────

async function sendPushNotification(event: NotificationEvent) {
  const payload: PushPayload = {
    title: `${event.projectName} — ${event.threadLabel}`,
    body: event.message,
    data: {
      instanceId: event.instanceId,
      threadId: event.threadId,
      eventType: event.eventType,
    },
  };

  for (const sub of pushSubscriptions) {
    try {
      await webpush.sendNotification(sub as webpush.PushSubscription, JSON.stringify(payload));
    } catch (error: any) {
      if (error?.statusCode === 410) {
        // Subscription expired — remove it
        const idx = pushSubscriptions.indexOf(sub);
        if (idx >= 0) pushSubscriptions.splice(idx, 1);
      } else {
        console.error("[Push] Failed to send notification:", error);
      }
    }
  }
}

// ─── Heartbeat Checker ──────────────────────────────────────────────────────

function startHeartbeatChecker() {
  setInterval(() => {
    const now = Date.now();
    for (const [id, instance] of instances) {
      if (instance.connected && now - instance.lastHeartbeat > HEARTBEAT_TIMEOUT) {
        instance.connected = false;
        broadcastToPwa({ type: "instance-disconnected", instanceId: id });
        console.log(`[Heartbeat] Instance ${instance.projectName} timed out`);
      }
    }
  }, 15_000);
}

// ─── Main ───────────────────────────────────────────────────────────────────

function main() {
  console.log("🚀 Pilot Remote Aggregator starting...\n");

  const config = loadOrCreateConfig();

  webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);

  startExtensionServer(config);
  startPwaServer(config);
  startHeartbeatChecker();

  console.log("\n✅ Aggregator ready. Waiting for VS Code instances to connect...\n");
}

main();
