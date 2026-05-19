import { useState } from "react";
import type { VSCodeInstance, AgentStatus } from "@pilot-remote/shared";

type FilterStatus = "all" | AgentStatus;

interface DashboardProps {
  instances: VSCodeInstance[];
  connected: boolean;
  viewedAt: Record<string, number>;
  notificationCount: number;
  onSelectThread: (instanceId: string, threadId: string) => void;
  onShowNotifications: () => void;
}

export function Dashboard({ instances, connected, viewedAt, notificationCount, onSelectThread, onShowNotifications }: DashboardProps) {
  const [filter, setFilter] = useState<FilterStatus>("all");
  const [search, setSearch] = useState("");

  const totalThreads = instances.reduce((sum, i) => sum + i.threads.length, 0);
  const workingCount = instances.reduce(
    (sum, i) => sum + i.threads.filter((t) => t.status === "working").length,
    0
  );
  const waitingCount = instances.reduce(
    (sum, i) => sum + i.threads.filter((t) => t.status === "waiting-for-input").length,
    0
  );
  const doneCount = instances.reduce(
    (sum, i) => sum + i.threads.filter((t) => t.status === "done").length,
    0
  );
  const idleCount = instances.reduce(
    (sum, i) => sum + i.threads.filter((t) => t.status === "idle").length,
    0
  );

  // Filter instances to only show those with matching threads (or all)
  const searchLower = search.toLowerCase();
  const filteredInstances = instances.map((instance) => ({
    ...instance,
    threads: instance.threads.filter((t) => {
      const statusMatch = filter === "all"
        ? t.status !== "idle" || t.messages.length > 0
        : t.status === filter;
      const searchMatch = !search || t.label.toLowerCase().includes(searchLower)
        || instance.projectName.toLowerCase().includes(searchLower);
      return statusMatch && searchMatch;
    }),
  })).filter((instance) => instance.threads.length > 0);

  return (
    <div style={styles.container}>
      {/* Header */}
      <header style={styles.header}>
        <div style={styles.headerLeft}>
          <div style={styles.logo}>⚡</div>
          <h1 style={styles.title}>Pilot Remote</h1>
        </div>
        <div style={styles.headerRight}>
          <button onClick={onShowNotifications} style={styles.bellButton}>
            🔔
            {notificationCount > 0 && <span style={styles.bellBadge}>{notificationCount > 99 ? "99+" : notificationCount}</span>}
          </button>
          <div style={styles.statusBadge}>
            <span
              style={{
                ...styles.dot,
                backgroundColor: connected ? "var(--green)" : "var(--red)",
              }}
            />
            {connected ? "Live" : "Offline"}
          </div>
        </div>
      </header>

      {/* Reconnection banner */}
      {!connected && (
        <div style={styles.reconnectBanner}>
          <span style={styles.reconnectDot} />
          Reconnecting to aggregator…
        </div>
      )}

      {/* Search bar */}
      <div style={styles.searchRow}>
        <input
          type="text"
          placeholder="Search threads…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={styles.searchInput}
        />
        {search && (
          <button onClick={() => setSearch("")} style={styles.searchClear}>✕</button>
        )}
      </div>

      {/* Filter tabs */}
      <div style={styles.filterRow}>
        <FilterTab label="All" count={totalThreads} active={filter === "all"} onClick={() => setFilter(filter === "all" ? "all" : "all")} />
        {workingCount > 0 && <FilterTab label="Active" count={workingCount} color="var(--accent)" active={filter === "working"} onClick={() => setFilter(filter === "working" ? "all" : "working")} />}
        {waitingCount > 0 && <FilterTab label="Waiting" count={waitingCount} color="var(--yellow)" active={filter === "waiting-for-input"} onClick={() => setFilter(filter === "waiting-for-input" ? "all" : "waiting-for-input")} />}
        {doneCount > 0 && <FilterTab label="Done" count={doneCount} color="var(--green)" active={filter === "done"} onClick={() => setFilter(filter === "done" ? "all" : "done")} />}
        {idleCount > 0 && <FilterTab label="Idle" count={idleCount} color="var(--text-dim)" active={filter === "idle"} onClick={() => setFilter(filter === "idle" ? "all" : "idle")} />}
      </div>

      {/* Instance list */}
      <div style={styles.list}>
        {filteredInstances.length === 0 ? (
          <div style={styles.empty}>
            <div style={styles.emptyIcon}>{filter === "all" ? "📡" : "🔍"}</div>
            <p style={styles.emptyTitle}>
              {filter === "all" ? "No instances connected" : `No ${filter} threads`}
            </p>
            <p style={styles.emptyHint}>
              {filter === "all"
                ? "Install the Pilot Remote extension in VS Code and reload"
                : "Try a different filter"}
            </p>
          </div>
        ) : (
          filteredInstances.map((instance) => (
            <InstanceCard
              key={instance.instanceId}
              instance={instance}
              viewedAt={viewedAt}
              onSelectThread={onSelectThread}
            />
          ))
        )}
      </div>
    </div>
  );
}

function FilterTab({ label, count, color, active, onClick }: {
  label: string;
  count: number;
  color?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        ...styles.filterTab,
        ...(active ? {
          background: `${color ?? "var(--accent)"}22`,
          borderColor: color ?? "var(--accent)",
          color: color ?? "var(--accent)",
        } : {}),
      }}
    >
      <span style={{ fontWeight: 700 }}>{count}</span> {label}
    </button>
  );
}

function InstanceCard({
  instance,
  viewedAt,
  onSelectThread,
}: {
  instance: VSCodeInstance;
  viewedAt: Record<string, number>;
  onSelectThread: (instanceId: string, threadId: string) => void;
}) {
  return (
    <div style={styles.card}>
      <div style={styles.cardHeader}>
        <span
          style={{
            ...styles.dot,
            backgroundColor: instance.connected ? "var(--green)" : "var(--text-dim)",
          }}
        />
        <span style={styles.projectName}>{instance.projectName}</span>
        {!instance.connected && <span style={styles.offlineBadge}>offline</span>}
      </div>

      {instance.threads.length === 0 ? (
        <div style={styles.noThreads}>No active agent threads</div>
      ) : (
        instance.threads
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((thread) => (
            <button
              key={thread.threadId}
              onClick={() => onSelectThread(instance.instanceId, thread.threadId)}
              style={styles.threadRow}
            >
              <StatusIndicator status={thread.status} viewed={thread.status === "done" && (viewedAt[thread.threadId] ?? 0) >= thread.updatedAt} />
              <div style={styles.threadInfo}>
                <span style={styles.threadLabel}>{thread.label}</span>
                <span style={styles.threadMeta}>
                  {thread.messages.length > 0 && `${thread.messages.length} msgs · `}
                  {formatTimeAgo(thread.updatedAt)}
                </span>
              </div>
              <span style={styles.chevron}>›</span>
            </button>
          ))
      )}
    </div>
  );
}

function StatusIndicator({ status, viewed }: { status: AgentStatus; viewed?: boolean }) {
  const config: Record<AgentStatus, { color: string; label: string }> = {
    idle: { color: "var(--text-dim)", label: "Idle" },
    working: { color: "var(--accent)", label: "Working" },
    "waiting-for-input": { color: "var(--yellow)", label: "Waiting" },
    error: { color: "var(--red)", label: "Error" },
    done: { color: viewed ? "var(--text-dim)" : "var(--green)", label: viewed ? "Seen" : "Done" },
  };

  const { color, label } = config[status];

  return (
    <span
      style={{
        ...styles.statusIndicator,
        backgroundColor: color,
        ...(status === "working" ? { animation: "pulse 2s ease-in-out infinite" } : {}),
      }}
      title={label}
    />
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

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "16px 20px",
    borderBottom: "1px solid var(--border)",
    background: "var(--bg-surface)",
    flexShrink: 0,
  },
  headerLeft: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  logo: {
    fontSize: 22,
  },
  title: {
    fontSize: 20,
    fontWeight: 700,
    letterSpacing: -0.5,
  },
  statusBadge: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 13,
    color: "var(--text-dim)",
    fontWeight: 500,
  },
  headerRight: {
    display: "flex",
    alignItems: "center",
    gap: 12,
  },
  bellButton: {
    position: "relative" as const,
    background: "none",
    border: "none",
    fontSize: 20,
    cursor: "pointer",
    padding: 4,
  },
  bellBadge: {
    position: "absolute" as const,
    top: -2,
    right: -4,
    background: "var(--red)",
    color: "#fff",
    fontSize: 9,
    fontWeight: 700,
    borderRadius: 8,
    padding: "1px 4px",
    minWidth: 14,
    textAlign: "center" as const,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    display: "inline-block",
    flexShrink: 0,
  },
  reconnectBanner: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 20px",
    background: "var(--yellow)",
    color: "#0d1117",
    fontSize: 13,
    fontWeight: 600,
    flexShrink: 0,
  },
  reconnectDot: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: "#0d1117",
    animation: "pulse 1.5s ease-in-out infinite",
    flexShrink: 0,
  },
  searchRow: {
    display: "flex",
    gap: 8,
    padding: "8px 20px 0",
    flexShrink: 0,
  },
  searchInput: {
    flex: 1,
    padding: "8px 14px",
    borderRadius: 20,
    border: "1px solid var(--border)",
    background: "var(--bg)",
    color: "var(--text)",
    fontSize: 14,
    outline: "none",
    fontFamily: "inherit",
  },
  searchClear: {
    background: "none",
    border: "none",
    color: "var(--text-dim)",
    fontSize: 16,
    cursor: "pointer",
    padding: "4px 8px",
    fontFamily: "inherit",
  },
  filterRow: {
    display: "flex",
    gap: 8,
    padding: "12px 20px",
    overflowX: "auto",
    flexShrink: 0,
  },
  filterTab: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "8px 14px",
    borderRadius: 20,
    border: "1px solid var(--border)",
    background: "none",
    color: "var(--text-dim)",
    fontSize: 13,
    fontWeight: 500,
    cursor: "pointer",
    whiteSpace: "nowrap" as const,
    fontFamily: "inherit",
    minHeight: 36,
  },
  list: {
    flex: "1 1 0%" as unknown as number,
    padding: "0 20px 20px",
    overflowY: "scroll",
    minHeight: 0,
  },
  empty: {
    textAlign: "center" as const,
    padding: "60px 20px",
    color: "var(--text-dim)",
  },
  emptyIcon: {
    fontSize: 40,
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: 600,
    color: "var(--text)",
    marginBottom: 6,
  },
  emptyHint: {
    fontSize: 13,
    lineHeight: 1.5,
  },
  card: {
    background: "var(--bg-surface)",
    borderRadius: "var(--radius)",
    overflow: "hidden",
    border: "1px solid var(--border)",
    marginBottom: 12,
  },
  cardHeader: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "12px 16px",
    borderBottom: "1px solid var(--border)",
    fontWeight: 600,
    fontSize: 15,
  },
  projectName: {
    flex: 1,
  },
  offlineBadge: {
    fontSize: 11,
    color: "var(--text-dim)",
    background: "var(--bg)",
    padding: "2px 8px",
    borderRadius: 10,
  },
  noThreads: {
    padding: "12px 16px",
    color: "var(--text-dim)",
    fontSize: 13,
  },
  threadRow: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "16px",
    width: "100%",
    background: "none",
    border: "none",
    borderTop: "1px solid var(--border)",
    color: "var(--text)",
    textAlign: "left" as const,
    cursor: "pointer",
    fontSize: 14,
    minHeight: 56,
  },
  threadInfo: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: 3,
    overflow: "hidden",
  },
  threadLabel: {
    fontWeight: 500,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  threadMeta: {
    fontSize: 12,
    color: "var(--text-dim)",
  },
  statusIndicator: {
    width: 10,
    height: 10,
    borderRadius: "50%",
    flexShrink: 0,
  },
  chevron: {
    color: "var(--text-dim)",
    fontSize: 22,
    fontWeight: 300,
  },
};
