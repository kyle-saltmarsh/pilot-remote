import { useEffect, useRef, useCallback, useState } from "react";
import type {
  VSCodeInstance,
  AggregatorToPwaMessage,
  PwaToAggregatorMessage,
  NotificationEvent,
  AgentCommand,
} from "@pilot-remote/shared";

const RECONNECT_DELAYS = [1000, 2000, 5000, 10000];

interface UseAggregatorOptions {
  url: string;
  token: string;
  onNotification?: (event: NotificationEvent) => void;
}

export function useAggregator({ url, token, onNotification }: UseAggregatorOptions) {
  const [instances, setInstances] = useState<VSCodeInstance[]>([]);
  const [connected, setConnected] = useState(false);
  const [authFailed, setAuthFailed] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const connect = useCallback(() => {
    if (!token) return;

    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        // Authenticate immediately
        const msg: PwaToAggregatorMessage = { type: "subscribe", token };
        ws.send(JSON.stringify(msg));
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data) as AggregatorToPwaMessage;

        switch (msg.type) {
          case "auth-ok":
            setConnected(true);
            setAuthFailed(false);
            reconnectAttemptRef.current = 0;
            break;

          case "auth-fail":
            setAuthFailed(true);
            setConnected(false);
            ws.close();
            break;

          case "full-state":
            setInstances(msg.instances);
            break;

          case "instance-update":
            setInstances((prev) => {
              const idx = prev.findIndex((i) => i.instanceId === msg.instance.instanceId);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = msg.instance;
                return next;
              }
              return [...prev, msg.instance];
            });
            break;

          case "instance-disconnected":
            setInstances((prev) =>
              prev.map((i) =>
                i.instanceId === msg.instanceId ? { ...i, connected: false } : i
              )
            );
            break;

          case "notification":
            onNotification?.(msg.event);
            break;
        }
      };

      ws.onclose = () => {
        setConnected(false);
        wsRef.current = null;
        if (!authFailed) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // onclose will fire after this
      };
    } catch {
      scheduleReconnect();
    }
  }, [url, token, authFailed, onNotification]);

  const scheduleReconnect = useCallback(() => {
    const delay = RECONNECT_DELAYS[
      Math.min(reconnectAttemptRef.current, RECONNECT_DELAYS.length - 1)
    ];
    reconnectAttemptRef.current++;
    reconnectTimerRef.current = setTimeout(() => connect(), delay);
  }, [connect]);

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const sendReply = useCallback(
    (instanceId: string, threadId: string, content: string) => {
      const msg: PwaToAggregatorMessage = {
        type: "reply",
        instanceId,
        threadId,
        content,
      };
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
        console.log("[WS] Sent reply:", content.slice(0, 50));
      } else {
        console.error("[WS] Cannot send — WebSocket not open. State:", ws?.readyState);
      }
    },
    []
  );

  const sendCommand = useCallback(
    (instanceId: string, threadId: string, command: AgentCommand) => {
      const msg: PwaToAggregatorMessage = {
        type: "command",
        instanceId,
        threadId,
        command,
      };
      wsRef.current?.send(JSON.stringify(msg));
    },
    []
  );

  const registerPush = useCallback(
    (subscription: PushSubscriptionJSON) => {
      const msg: PwaToAggregatorMessage = {
        type: "push-subscription",
        subscription,
      };
      wsRef.current?.send(JSON.stringify(msg));
    },
    []
  );

  return {
    instances,
    connected,
    authFailed,
    sendReply,
    sendCommand,
    registerPush,
  };
}
