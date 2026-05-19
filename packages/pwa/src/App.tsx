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

function loadNotificationLog(): NotificationEvent[] {
  try {
    return JSON.parse(localStorage.getItem("pilot-remote-notifications") ?? "[]");
  } catch {
    return [];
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
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<NotificationEvent[]>(loadNotificationLog);
  const [installPrompt, setInstallPrompt] = useState<Event | null>(null);
  const viewedRef = useRef(loadViewedThreads());
  const [viewedAt, setViewedAt] = useState(viewedRef.current);

  // Capture the beforeinstallprompt event for PWA install banner
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = useCallback(async () => {
    if (!installPrompt) return;
    const prompt = installPrompt as Event & { prompt: () => Promise<void> };
    await prompt.prompt();
    setInstallPrompt(null);
  }, [installPrompt]);

  const markViewed = useCallback((threadId: string) => {
    const now = Date.now();
    viewedRef.current[threadId] = now;
    localStorage.setItem("pilot-remote-viewed", JSON.stringify(viewedRef.current));
    setViewedAt({ ...viewedRef.current });
  }, []);

  const handleNotification = useCallback((event: NotificationEvent) => {
    console.log("[Notification]", event);
    setNotifications((prev) => {
      const next = [event, ...prev].slice(0, 100); // Keep last 100
      localStorage.setItem("pilot-remote-notifications", JSON.stringify(next));
      return next;
    });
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

  // Update app badge with unread done thread count
  useEffect(() => {
    const unreadCount = instances.reduce((sum, inst) =>
      sum + inst.threads.filter((t) =>
        t.status === "done" && (viewedAt[t.threadId] ?? 0) < t.updatedAt
      ).length, 0
    );
    if ("setAppBadge" in navigator) {
      if (unreadCount > 0) {
        (navigator as unknown as { setAppBadge: (n: number) => void }).setAppBadge(unreadCount);
      } else {
        (navigator as unknown as { clearAppBadge: () => void }).clearAppBadge();
      }
    }
  }, [instances, viewedAt]);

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

  if (showNotifications) {
    return (
      <NotificationLog
        notifications={notifications}
        onBack={() => setShowNotifications(false)}
        onClear={() => {
          setNotifications([]);
          localStorage.removeItem("pilot-remote-notifications");
        }}
        onSelect={(n) => {
          setShowNotifications(false);
          markViewed(n.threadId);
          setSelectedThread({ instanceId: n.instanceId, threadId: n.threadId });
        }}
      />
    );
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
    <>
      {installPrompt && (
        <div style={installBannerStyles.banner}>
          <span>📲 Add Pilot Remote to your home screen</span>
          <button onClick={handleInstall} style={installBannerStyles.button}>Install</button>
          <button onClick={() => setInstallPrompt(null)} style={installBannerStyles.dismiss}>✕</button>
        </div>
      )}
      <Dashboard
        instances={instances}
        connected={connected}
        viewedAt={viewedAt}
        notificationCount={notifications.length}
        onSelectThread={(instanceId, threadId) => {
          markViewed(threadId);
          setSelectedThread({ instanceId, threadId });
        }}
        onShowNotifications={() => setShowNotifications(true)}
      />
    </>
  );
}

// ─── Notification Log View ──────────────────────────────────────────────────

function NotificationLog({ notifications, onBack, onClear, onSelect }: {
  notifications: NotificationEvent[];
  onBack: () => void;
  onClear: () => void;
  onSelect: (n: NotificationEvent) => void;
}) {
  const eventIcon: Record<string, string> = {
    "waiting-for-input": "⏳",
    "task-completed": "✅",
    "agent-error": "❌",
  };

  return (
    <div style={logStyles.container}>
      <header style={logStyles.header}>
        <button onClick={onBack} style={logStyles.backButton}>‹ Back</button>
        <span style={logStyles.title}>Notifications</span>
        {notifications.length > 0 && (
          <button onClick={onClear} style={logStyles.clearButton}>Clear</button>
        )}
      </header>
      <div style={logStyles.list}>
        {notifications.length === 0 ? (
          <div style={logStyles.empty}>No notifications yet</div>
        ) : (
          notifications.map((n, i) => (
            <button key={`${n.threadId}-${n.timestamp}-${i}`} onClick={() => onSelect(n)} style={logStyles.item}>
              <span style={logStyles.icon}>{eventIcon[n.eventType] ?? "📢"}</span>
              <div style={logStyles.itemInfo}>
                <span style={logStyles.itemTitle}>{n.projectName} — {n.threadLabel}</span>
                <span style={logStyles.itemMessage}>{n.message}</span>
                <span style={logStyles.itemTime}>{formatTimeAgo(n.timestamp)}</span>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

function formatTimeAgo(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// ─── Styles ─────────────────────────────────────────────────────────────────

const installBannerStyles: Record<string, React.CSSProperties> = {
  banner: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 16px",
    background: "var(--accent)",
    color: "#fff",
    fontSize: 13,
    fontWeight: 500,
    flexShrink: 0,
  },
  button: {
    marginLeft: "auto",
    padding: "6px 14px",
    borderRadius: 16,
    border: "none",
    background: "#fff",
    color: "var(--accent)",
    fontWeight: 600,
    fontSize: 13,
    cursor: "pointer",
    fontFamily: "inherit",
  },
  dismiss: {
    background: "none",
    border: "none",
    color: "#fff",
    fontSize: 16,
    cursor: "pointer",
    padding: 4,
    fontFamily: "inherit",
  },
};

const logStyles: Record<string, React.CSSProperties> = {
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "16px 20px",
    borderBottom: "1px solid var(--border)",
    background: "var(--bg-surface)",
    flexShrink: 0,
  },
  backButton: {
    background: "none",
    border: "none",
    color: "var(--accent)",
    fontSize: 18,
    fontWeight: 600,
    cursor: "pointer",
    padding: "4px 8px",
    fontFamily: "inherit",
  },
  title: {
    fontSize: 17,
    fontWeight: 700,
    flex: 1,
  },
  clearButton: {
    background: "none",
    border: "1px solid var(--border)",
    color: "var(--text-dim)",
    fontSize: 12,
    borderRadius: 12,
    padding: "4px 12px",
    cursor: "pointer",
    fontFamily: "inherit",
  },
  list: {
    flex: "1 1 0%" as unknown as number,
    overflowY: "scroll",
    minHeight: 0,
    padding: "8px 0",
  },
  empty: {
    textAlign: "center" as const,
    padding: "60px 20px",
    color: "var(--text-dim)",
    fontSize: 14,
  },
  item: {
    display: "flex",
    alignItems: "flex-start",
    gap: 12,
    padding: "14px 20px",
    width: "100%",
    background: "none",
    border: "none",
    borderBottom: "1px solid var(--border)",
    color: "var(--text)",
    textAlign: "left" as const,
    cursor: "pointer",
    fontSize: 13,
    fontFamily: "inherit",
  },
  icon: {
    fontSize: 18,
    flexShrink: 0,
    paddingTop: 2,
  },
  itemInfo: {
    display: "flex",
    flexDirection: "column",
    gap: 3,
    overflow: "hidden",
    flex: 1,
  },
  itemTitle: {
    fontWeight: 600,
    fontSize: 14,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  itemMessage: {
    fontSize: 13,
    color: "var(--text-dim)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  itemTime: {
    fontSize: 11,
    color: "var(--text-dim)",
    marginTop: 2,
  },
};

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
