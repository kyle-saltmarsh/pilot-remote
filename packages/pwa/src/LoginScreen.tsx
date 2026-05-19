import { useState } from "react";

interface LoginScreenProps {
  onLogin: (token: string) => void;
  error?: string;
}

export function LoginScreen({ onLogin, error }: LoginScreenProps) {
  const [input, setInput] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim()) {
      onLogin(input.trim());
    }
  };

  return (
    <div style={styles.container}>
      <div style={styles.card}>
        <div style={styles.icon}>⚡</div>
        <h1 style={styles.title}>Pilot Remote</h1>
        <p style={styles.subtitle}>Enter your auth token to connect</p>

        {error && <div style={styles.error}>{error}</div>}

        <form onSubmit={handleSubmit} style={styles.form}>
          <input
            type="password"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Paste token from aggregator..."
            autoFocus
            style={styles.input}
          />
          <button type="submit" style={styles.button} disabled={!input.trim()}>
            Connect
          </button>
        </form>

        <p style={styles.hint}>
          Find your token in the aggregator terminal output,
          or in <code style={styles.code}>config.json</code>
        </p>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    height: "100%",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 380,
    textAlign: "center",
  },
  icon: {
    width: 72,
    height: 72,
    margin: "0 auto 20px",
    borderRadius: 18,
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 36,
  },
  title: {
    fontSize: 26,
    fontWeight: 700,
    marginBottom: 8,
    letterSpacing: -0.5,
  },
  subtitle: {
    color: "var(--text-dim)",
    marginBottom: 28,
    fontSize: 14,
  },
  error: {
    background: "rgba(248,81,73,0.1)",
    color: "var(--red)",
    padding: "10px 14px",
    borderRadius: 8,
    marginBottom: 16,
    fontSize: 14,
    border: "1px solid rgba(248,81,73,0.3)",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  input: {
    width: "100%",
    padding: "14px 16px",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    color: "var(--text)",
    fontSize: 14,
    outline: "none",
    fontFamily: "monospace",
  },
  button: {
    padding: "14px 16px",
    borderRadius: "var(--radius-sm)",
    border: "none",
    background: "var(--accent)",
    color: "#0d1117",
    fontSize: 15,
    fontWeight: 600,
    cursor: "pointer",
  },
  hint: {
    color: "var(--text-dim)",
    fontSize: 12,
    marginTop: 24,
    lineHeight: 1.5,
  },
  code: {
    background: "var(--bg-surface)",
    padding: "2px 6px",
    borderRadius: 4,
    fontFamily: "monospace",
    fontSize: 12,
    border: "1px solid var(--border)",
  },
};
