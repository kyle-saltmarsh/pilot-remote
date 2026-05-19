import { useState, useCallback, useEffect, useRef } from "react";
import type { NotificationEvent, AgentCommand } from "@pilot-remote/shared";
import { useAggregator } from "./useAggregator";
import { Dashboard } from "./Dashboard";
import { ThreadView } from "./ThreadView";
import { LoginScreen } from "./LoginScreen";

function loadViewedThreads(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem("pilot-remote-viewed") ?? "{}");
  } catch {
    return {};
  }
}

// Connect to the aggregator WebSocket — auto-detects protocol and port
const WS_URL = window.location.protocol === "https:"
  ? `wss://${window.location.host}`
  : `ws://${window.location.hostname}:9501`;

export function App() {
  const [token, setToken] = useState(() => localStorage.getItem("pilot-remote-token") ?? "");
  const [selectedThread, setSelectedThread] = useState<{
    instanceId: string;
    threadId: string;
  } | null>(null);
  const viewedRef = useRef(loadViewedThreads());
  const [viewedAt, setViewedAt] = useState(viewedRef.current);

  const markViewed = useCallback((threadId: string) => {
    const now = Date.now();
    viewedRef.current[threadId] = now;
    localStorage.setItem("pilot-remote-viewed", JSON.stringify(viewedRef.current));
    setViewedAt({ ...viewedRef.current });
  }, []);

  const handleNotification = useCallback((event: NotificationEvent) => {
    console.log("[Notification]", event);
  }, []);

  const { instances, connected, authFailed, sendReply, sendCommand, registerPush } =
    useAggregator({
      url: WS_URL,
      token,
      onNotification: handleNotification,
    });

  // Register push notifications once connected
  useEffect(() => {
    if (!connected) return;
    subscribeToPush().then((sub) => {
      if (sub) registerPush(sub.toJSON());
    }).catch((err) => console.warn("[Push] Failed to subscribe:", err));
  }, [connected, registerPush]);

  const handleLogin = useCallback(
    (newToken: string) => {
      localStorage.setItem("pilot-remote-token", newToken);
      setToken(newToken);
    },
    []
  );

  if (!token || authFailed) {
    return <LoginScreen onLogin={handleLogin} error={authFailed ? "Invalid token" : undefined} />;
  }

  if (selectedThread) {
    const instance = instances.find((i) => i.instanceId === selectedThread.instanceId);
    const thread = instance?.threads.find((t) => t.threadId === selectedThread.threadId);

    if (instance && thread) {
      return (
        <ThreadView
          instance={instance}
          thread={thread}
          onBack={() => setSelectedThread(null)}
          onReply={(content) =>
            sendReply(selectedThread.instanceId, selectedThread.threadId, content)
          }
          onCommand={(cmd: AgentCommand) =>
            sendCommand(selectedThread.instanceId, selectedThread.threadId, cmd)
          }
        />
      );
    }
    // Thread not found — go back to dashboard
    setSelectedThread(null);
  }

  return (
    <Dashboard
      instances={instances}
      connected={connected}
      viewedAt={viewedAt}
      onSelectThread={(instanceId, threadId) => {
        markViewed(threadId);
        setSelectedThread({ instanceId, threadId });
      }}
    />
  );
}

async function subscribeToPush(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return null;
  }

  const registration = await navigator.serviceWorker.register("/sw-push.js");
  await navigator.serviceWorker.ready;

  // Get VAPID public key from aggregator
  const vapidUrl = window.location.protocol === "https:"
    ? `${window.location.origin}/api/vapid-key`
    : `http://${window.location.hostname}:9501/api/vapid-key`;
  const res = await fetch(vapidUrl);
  const { key } = await res.json();

  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(key) as BufferSource,
  });

  return subscription;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
