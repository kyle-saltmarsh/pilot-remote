import { useState, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import type { ComponentPropsWithoutRef } from "react";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [text]);
  return (
    <button onClick={handleCopy} style={styles.copyButton}>
      {copied ? "✓ Copied" : "Copy"}
    </button>
  );
}

export function Markdown({ content }: { content: string }) {
  return (
    <div style={styles.wrapper}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        children={content}
        components={{
          code({ className, children, ...props }: ComponentPropsWithoutRef<"code">) {
            const match = /language-(\w+)/.exec(className || "");
            const codeString = String(children).replace(/\n$/, "");

            if (match) {
              return (
                <div style={styles.codeBlockWrapper}>
                  <div style={styles.codeBlockHeader}>
                    <span style={styles.codeBlockLang}>{match[1]}</span>
                    <CopyButton text={codeString} />
                  </div>
                  <SyntaxHighlighter
                    style={oneDark}
                    language={match[1]}
                    PreTag="div"
                    customStyle={styles.codeBlock}
                  >
                    {codeString}
                  </SyntaxHighlighter>
                </div>
              );
            }
            return <code style={styles.inlineCode} {...props}>{children}</code>;
          },
          p({ children }) {
            return <p style={styles.paragraph}>{children}</p>;
          },
          ul({ children }) {
            return <ul style={styles.list}>{children}</ul>;
          },
          ol({ children }) {
            return <ol style={styles.list}>{children}</ol>;
          },
          li({ children }) {
            return <li style={styles.listItem}>{children}</li>;
          },
          h1({ children }) {
            return <h1 style={{ ...styles.heading, fontSize: 18 }}>{children}</h1>;
          },
          h2({ children }) {
            return <h2 style={{ ...styles.heading, fontSize: 16 }}>{children}</h2>;
          },
          h3({ children }) {
            return <h3 style={{ ...styles.heading, fontSize: 15 }}>{children}</h3>;
          },
          a({ href, children }) {
            return <a href={href} target="_blank" rel="noopener noreferrer" style={styles.link}>{children}</a>;
          },
          blockquote({ children }) {
            return <blockquote style={styles.blockquote}>{children}</blockquote>;
          },
          table({ children }) {
            return (
              <div style={styles.tableWrapper}>
                <table style={styles.table}>{children}</table>
              </div>
            );
          },
          th({ children }) {
            return <th style={styles.th}>{children}</th>;
          },
          td({ children }) {
            return <td style={styles.td}>{children}</td>;
          },
          hr() {
            return <hr style={styles.hr} />;
          },
          strong({ children }) {
            return <strong style={styles.strong}>{children}</strong>;
          },
        }}
      />
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  wrapper: {
    fontSize: 14,
    lineHeight: 1.6,
    wordBreak: "break-word",
    overflow: "hidden",
  },
  paragraph: {
    margin: "0 0 8px 0",
  },
  heading: {
    fontWeight: 700,
    margin: "12px 0 6px 0",
  },
  list: {
    margin: "4px 0 8px 0",
    paddingLeft: 20,
  },
  listItem: {
    margin: "2px 0",
  },
  inlineCode: {
    background: "rgba(255,255,255,0.1)",
    padding: "2px 6px",
    borderRadius: 4,
    fontSize: 13,
    fontFamily: "'SF Mono', 'Fira Code', 'Consolas', monospace",
  },
  codeBlockWrapper: {
    margin: "8px 0",
    borderRadius: 8,
    overflow: "hidden",
    border: "1px solid var(--border)",
  },
  codeBlockHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    background: "rgba(255,255,255,0.05)",
    padding: "4px 12px",
    borderBottom: "1px solid var(--border)",
  },
  copyButton: {
    background: "none",
    border: "1px solid var(--border)",
    color: "var(--text-dim)",
    fontSize: 11,
    borderRadius: 6,
    padding: "2px 8px",
    cursor: "pointer",
    fontFamily: "inherit",
  },
  codeBlockLang: {
    fontSize: 11,
    color: "var(--text-dim)",
    textTransform: "uppercase" as const,
    letterSpacing: 0.5,
    fontWeight: 600,
  },
  codeBlock: {
    margin: 0,
    padding: "12px !important",
    fontSize: 13,
    borderRadius: 0,
    background: "transparent !important",
  },
  link: {
    color: "var(--accent)",
    textDecoration: "none",
  },
  blockquote: {
    margin: "8px 0",
    paddingLeft: 12,
    borderLeft: "3px solid var(--border)",
    color: "var(--text-dim)",
  },
  tableWrapper: {
    overflowX: "auto",
    margin: "8px 0",
  },
  table: {
    borderCollapse: "collapse" as const,
    fontSize: 13,
    width: "100%",
  },
  th: {
    padding: "6px 10px",
    borderBottom: "2px solid var(--border)",
    textAlign: "left" as const,
    fontWeight: 600,
    fontSize: 12,
  },
  td: {
    padding: "6px 10px",
    borderBottom: "1px solid var(--border)",
  },
  hr: {
    border: "none",
    borderTop: "1px solid var(--border)",
    margin: "12px 0",
  },
  strong: {
    fontWeight: 700,
  },
};
