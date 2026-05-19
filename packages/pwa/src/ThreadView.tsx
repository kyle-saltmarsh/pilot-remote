import { useState, useRef, useEffect } from "react";
import type { VSCodeInstance, AgentThread, AgentCommand, ChatMessage } from "@pilot-remote/shared";
import { Markdown } from "./Markdown";

interface ThreadViewProps {
  instance: VSCodeInstance;
  thread: AgentThread;
  onBack: () => void;
  onReply: (content: string) => void;
  onCommand: (cmd: AgentCommand) => void;
}

export function ThreadView({ instance, thread, onBack, onReply, onCommand }: ThreadViewProps) {
  const [input, setInput] = useState("");
  const [pendingMessages, setPendingMessages] = useState<Array<{ id: string; content: string; timestamp: number }>>([]);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<unknown>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  const hasSpeech = typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  // Swipe-back gesture
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = Math.abs(e.changedTouches[0].clientY - touchStartY.current);
    // Swipe right from left edge, horizontal > vertical
    if (dx > 80 && dy < 100 && touchStartX.current < 50) {
      onBack();
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [thread.messages.length, pendingMessages.length]);

  // Clear pending messages once real messages arrive containing the same content
  useEffect(() => {
    if (pendingMessages.length === 0) return;
    const realContents = new Set(thread.messages.filter((m) => m.role === "user").map((m) => m.content));
    setPendingMessages((prev) => prev.filter((p) => !realContents.has(p.content)));
  }, [thread.messages, pendingMessages.length]);

  useEffect(() => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  }, []);

  const handleSend = () => {
    if (input.trim()) {
      const content = input.trim();
      setPendingMessages((prev) => [...prev, { id: `pending-${Date.now()}`, content, timestamp: Date.now() }]);
      onReply(content);
      setInput("");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const toggleVoice = () => {
    if (listening) {
      (recognitionRef.current as { stop: () => void } | null)?.stop();
      setListening(false);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRecognitionCtor = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;
    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = "en-AU";
    recognition.onresult = (event: { results: { 0: { 0: { transcript: string } } } }) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (transcript) setInput((prev) => (prev ? prev + " " : "") + transcript);
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
  };

  return (
    <div style={styles.container} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
      <header style={styles.header}>
        <button onClick={onBack} style={styles.backButton}>
          ‹ Back
        </button>
        <div style={styles.headerInfo}>
          <span style={styles.projectName}>{instance.projectName}</span>
          <span style={styles.threadLabel}>{thread.label}</span>
        </div>
        <StatusBadge status={thread.status} />
      </header>

      <div ref={messagesContainerRef} style={styles.messages}>
        {thread.messages.length === 0 ? (
          <div style={styles.empty}>No messages yet</div>
        ) : (
          thread.messages.map((msg) =>
            msg.role === "user" ? (
              <UserBubble key={msg.id} msg={msg} />
            ) : (
              <AssistantBubble key={msg.id} msg={msg} />
            )
          )
        )}

        {thread.pendingQuestion && (
          <div style={styles.pendingBanner}>
            <div style={styles.pendingLabel}>Agent is waiting for input:</div>
            <div style={styles.pendingText}>{thread.pendingQuestion}</div>
          </div>
        )}

        {pendingMessages.map((pm) => (
          <div key={pm.id} style={{ ...styles.message, ...styles.userMessage, opacity: 0.6 }}>
            <div style={styles.messageRole}>You</div>
            <div style={styles.messageContent}>{pm.content}</div>
            <div style={styles.messageTime}>Sending…</div>
          </div>
        ))}

        <div ref={messagesEndRef} />
      </div>

      {thread.status === "waiting-for-input" && (
        <div style={styles.quickActions}>
          <button onClick={() => onCommand("proceed")} style={styles.quickButton}>
            ✓ Proceed
          </button>
          <button onClick={() => onCommand("stop")} style={styles.quickButtonDanger}>
            ✕ Stop
          </button>
          <button onClick={() => onCommand("retry")} style={styles.quickButtonSecondary}>
            ↻ Retry
          </button>
        </div>
      )}

      <div style={styles.inputBar}>
        {hasSpeech && (
          <button
            type="button"
            onClick={toggleVoice}
            style={{
              ...styles.micButton,
              color: listening ? "var(--red)" : "var(--text-dim)",
              ...(listening ? { animation: "pulse 1s ease-in-out infinite" } : {}),
            }}
          >
            🎙
          </button>
        )}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a reply..."
          rows={1}
          style={styles.input}
        />
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            handleSend();
          }}
          disabled={!input.trim()}
          style={{
            ...styles.sendButton,
            opacity: input.trim() ? 1 : 0.4,
          }}
        >
          Send
        </button>
      </div>
    </div>
  );
}

function UserBubble({ msg }: { msg: ChatMessage }) {
  return (
    <div style={{ ...styles.message, ...styles.userMessage }}>
      <div style={styles.messageRole}>You</div>
      <div style={styles.messageContent}>{msg.content}</div>
      <div style={styles.messageTime}>
        {new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      </div>
    </div>
  );
}

function AssistantBubble({ msg }: { msg: ChatMessage }) {
  const parts = msg.parts;

  // Tools-only message
  if (parts && parts.length > 0 && parts[0].kind === "tool") {
    const tools = parts as Array<{ kind: "tool"; toolId: string; label: string }>;
    return <CollapsibleTools items={tools} />;
  }

  // Thinking-only message
  if (parts && parts.length > 0 && parts[0].kind === "thinking") {
    const thinking = parts as Array<{ kind: "thinking"; value: string }>;
    return <CollapsibleThinking items={thinking} />;
  }

  // Text message (with or without parts) — collapsible if long
  const lineCount = msg.content.split("\n").length;
  const isLong = lineCount > 12 || msg.content.length > 800;

  return <CollapsibleText msg={msg} isLong={isLong} />;
}

function CollapsibleText({ msg, isLong }: { msg: ChatMessage; isLong: boolean }) {
  const [expanded, setExpanded] = useState(!isLong);

  const displayContent = expanded
    ? msg.content
    : msg.content.split("\n").slice(0, 8).join("\n");

  return (
    <div style={{ ...styles.message, ...styles.assistantMessage }}>
      <div style={styles.messageRole}>Agent</div>
      <Markdown content={displayContent} />
      {isLong && (
        <button onClick={() => setExpanded(!expanded)} style={styles.showMoreButton}>
          {expanded ? "▴ Show less" : `▾ Show more (${msg.content.split("\\n").length} lines)`}
        </button>
      )}
    </div>
  );
}

function CollapsibleThinking({ items }: { items: Array<{ value: string }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={styles.collapsibleBlock}>
      <button
        onClick={() => setOpen(!open)}
        style={{ ...styles.collapsibleHeader, ...styles.thinkingHeader }}
      >
        <span style={styles.collapsibleChevron}>{open ? "▾" : "▸"}</span>
        <span style={styles.thinkingIcon}>💭</span>
        <span style={styles.collapsibleLabel}>
          Reasoning ({items.length} block{items.length > 1 ? "s" : ""})
        </span>
      </button>
      {open && (
        <div style={styles.thinkingBody}>
          {items.map((item, i) => (
            <div key={i} style={styles.thinkingItem}>{item.value}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function CollapsibleTools({ items }: { items: Array<{ toolId: string; label: string }> }) {
  const [open, setOpen] = useState(false);

  const toolName = (id: string | undefined) => {
    if (!id) return "Tool";
    const short = id.replace(/^copilot_/, "").replace(/_/g, " ");
    return short.charAt(0).toUpperCase() + short.slice(1);
  };

  return (
    <div style={styles.collapsibleBlock}>
      <button
        onClick={() => setOpen(!open)}
        style={{ ...styles.collapsibleHeader, ...styles.toolHeader }}
      >
        <span style={styles.collapsibleChevron}>{open ? "▾" : "▸"}</span>
        <span style={styles.toolIcon}>🔧</span>
        <span style={styles.collapsibleLabel}>
          {items.length} tool call{items.length > 1 ? "s" : ""}
        </span>
        {!open && (
          <span style={styles.toolSummary}>
            {items.map(t => toolName(t.toolId)).join(", ")}
          </span>
        )}
      </button>
      {open && (
        <div style={styles.toolBody}>
          {items.map((item, i) => (
            <div key={i} style={styles.toolItem}>
              <span style={styles.toolItemName}>{toolName(item.toolId)}</span>
              <span style={styles.toolItemLabel}>{item.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colorMap: Record<string, string> = {
    idle: "var(--text-dim)",
    working: "var(--accent)",
    "waiting-for-input": "var(--yellow)",
    error: "var(--red)",
    done: "var(--green)",
  };

  return (
    <span
      style={{
        fontSize: 11,
        padding: "3px 8px",
        borderRadius: 10,
        background: `${colorMap[status] ?? "var(--text-dim)"}22`,
        color: colorMap[status] ?? "var(--text-dim)",
        fontWeight: 600,
        textTransform: "uppercase" as const,
        letterSpacing: 0.5,
      }}
    >
      {status.replace(/-/g, " ")}
    </span>
  );
}

const styles: Record<string, React.CSSProperties> = {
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
    padding: "12px 16px",
    borderBottom: "1px solid var(--border)",
    background: "var(--bg-surface)",
    flexShrink: 0,
    position: "sticky" as const,
    top: 0,
    zIndex: 10,
  },
  backButton: {
    background: "none",
    border: "none",
    color: "var(--accent)",
    fontSize: 18,
    cursor: "pointer",
    padding: "8px 12px",
    fontWeight: 600,
    minHeight: 44,
    minWidth: 44,
    display: "flex",
    alignItems: "center",
  },
  headerInfo: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  projectName: {
    fontSize: 11,
    color: "var(--text-dim)",
    textTransform: "uppercase" as const,
    letterSpacing: 0.5,
    fontWeight: 500,
  },
  threadLabel: {
    fontSize: 14,
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  messages: {
    flex: "1 1 0%" as unknown as number,
    overflow: "auto",
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: 16,
    minHeight: 0,
  },
  empty: {
    textAlign: "center" as const,
    color: "var(--text-dim)",
    paddingTop: 40,
    fontSize: 14,
  },
  message: {
    padding: "12px 16px",
    borderRadius: "var(--radius)",
    maxWidth: "88%",
    animation: "fadeIn 0.2s ease-out",
  },
  userMessage: {
    alignSelf: "flex-end",
    background: "var(--accent)",
    color: "#0d1117",
    borderBottomRightRadius: 4,
  },
  assistantMessage: {
    alignSelf: "flex-start",
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderBottomLeftRadius: 4,
  },
  messageRole: {
    fontSize: 10,
    fontWeight: 700,
    marginBottom: 4,
    opacity: 0.6,
    textTransform: "uppercase" as const,
    letterSpacing: 0.5,
  },
  messageContent: {
    fontSize: 14,
    lineHeight: 1.6,
    whiteSpace: "pre-wrap" as const,
    wordBreak: "break-word" as const,
  },
  messageTime: {
    fontSize: 10,
    opacity: 0.5,
    marginTop: 6,
    textAlign: "right" as const,
  },
  partsContainer: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  // Collapsible blocks (thinking + tools) — standalone messages
  collapsibleBlock: {
    borderRadius: "var(--radius-sm)",
    alignSelf: "flex-start",
    maxWidth: "88%",
  },
  collapsibleHeader: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "10px 14px",
    border: "1px solid",
    borderRadius: "var(--radius-sm)",
    fontSize: 13,
    cursor: "pointer",
    textAlign: "left" as const,
    fontFamily: "inherit",
    minHeight: 44,
  },
  thinkingHeader: {
    background: "rgba(163, 113, 247, 0.1)",
    borderColor: "rgba(163, 113, 247, 0.3)",
    color: "var(--purple)",
  },
  toolHeader: {
    background: "rgba(88, 166, 255, 0.1)",
    borderColor: "rgba(88, 166, 255, 0.3)",
    color: "var(--accent)",
  },
  collapsibleChevron: {
    fontSize: 10,
    width: 12,
    flexShrink: 0,
  },
  collapsibleLabel: {
    fontWeight: 600,
  },
  thinkingIcon: {
    fontSize: 12,
  },
  toolIcon: {
    fontSize: 12,
  },
  toolSummary: {
    fontSize: 11,
    color: "var(--text-dim)",
    opacity: 0.7,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
    marginLeft: 4,
    flex: 1,
  },
  // Thinking body
  thinkingBody: {
    padding: "8px 10px",
    borderLeft: "2px solid var(--purple)",
    marginLeft: 8,
    marginTop: 4,
  },
  thinkingItem: {
    fontSize: 12,
    lineHeight: 1.5,
    color: "var(--text-dim)",
    whiteSpace: "pre-wrap" as const,
    wordBreak: "break-word" as const,
    marginBottom: 6,
  },
  // Tool body
  toolBody: {
    padding: "6px 0",
    marginTop: 4,
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  toolItem: {
    padding: "6px 10px",
    marginLeft: 8,
    borderLeft: "2px solid var(--accent)",
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  toolItemName: {
    fontSize: 11,
    fontWeight: 600,
    color: "var(--accent)",
  },
  toolItemLabel: {
    fontSize: 11,
    color: "var(--text-dim)",
    lineHeight: 1.4,
    whiteSpace: "pre-wrap" as const,
    wordBreak: "break-word" as const,
  },
  pendingBanner: {
    background: "rgba(210,153,34,0.08)",
    border: "1px solid var(--yellow)",
    borderRadius: "var(--radius)",
    padding: "14px 16px",
    animation: "fadeIn 0.3s ease-out",
  },
  pendingLabel: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--yellow)",
    marginBottom: 6,
  },
  pendingText: {
    fontSize: 14,
    lineHeight: 1.5,
  },
  quickActions: {
    display: "flex",
    gap: 8,
    padding: "10px 16px",
    borderTop: "1px solid var(--border)",
    background: "var(--bg-surface)",
    flexShrink: 0,
  },
  quickButton: {
    flex: 1,
    padding: "12px 12px",
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "var(--green)",
    color: "#fff",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  quickButtonDanger: {
    flex: 1,
    padding: "12px 12px",
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "var(--red)",
    color: "#fff",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  quickButtonSecondary: {
    flex: 1,
    padding: "12px 12px",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
    color: "var(--text)",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  inputBar: {
    display: "flex",
    gap: 8,
    padding: "12px 16px",
    paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
    borderTop: "1px solid var(--border)",
    background: "var(--bg-surface)",
    flexShrink: 0,
  },
  input: {
    flex: 1,
    padding: "10px 14px",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border)",
    background: "var(--bg)",
    color: "var(--text)",
    fontSize: 15,
    outline: "none",
    resize: "none" as const,
    fontFamily: "inherit",
    minHeight: 42,
  },
  sendButton: {
    padding: "10px 20px",
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "var(--accent)",
    color: "#0d1117",
    fontSize: 15,
    fontWeight: 600,
    cursor: "pointer",
  },
  micButton: {
    background: "none",
    border: "none",
    fontSize: 20,
    cursor: "pointer",
    padding: "8px 4px",
    flexShrink: 0,
    fontFamily: "inherit",
  },
  showMoreButton: {
    background: "none",
    border: "none",
    color: "var(--accent)",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    padding: "6px 0 0",
    fontFamily: "inherit",
    textAlign: "left" as const,
  },
};
