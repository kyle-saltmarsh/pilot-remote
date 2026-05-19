# Pilot Remote

Monitor and control multiple GitHub Copilot agent sessions across multiple VS Code instances from your iPhone.

## Architecture

```
VS Code #1 (extension) ─┐
VS Code #2 (extension) ─┼─► Aggregator (Node.js) ─► Tailscale HTTPS ─► iPhone PWA
VS Code #3 (extension) ─┘     └─► Web Push API ──────────────────────► iPhone notification
```

## Packages

| Package | Description |
|---------|-------------|
| `packages/shared` | Shared TypeScript types & WebSocket protocol |
| `packages/extension` | VS Code extension — monitors Copilot agent state |
| `packages/aggregator` | Node.js service — collects state, serves PWA, sends push notifications |
| `packages/pwa` | React PWA — dashboard + thread view + quick replies |

## Quick Start

### 1. Install dependencies

```bash
npm install
npm -w packages/shared run build
```

### 2. Start the aggregator

```bash
npm run dev:aggregator
```

On first run, it generates a `config.json` with your auth token. Copy the token from the terminal output.

### 3. Install the VS Code extension

```bash
cd packages/extension
npm run build
# Then: Cmd+Shift+P → "Developer: Install Extension from Location..." → select packages/extension
```

The extension auto-connects to `ws://localhost:9500` and registers the current workspace.

### 4. Open the PWA

```bash
npm run dev:pwa
```

Open `http://localhost:5173` on your phone (or via Tailscale). Paste the auth token to connect.

### 5. Tailscale setup (for remote access)

```bash
# Install Tailscale on Mac
brew install tailscale

# Install Tailscale on iPhone from App Store

# Expose the aggregator's PWA port via Tailscale HTTPS
tailscale serve --bg https+insecure://localhost:9501
```

Your PWA is now at `https://<your-mac>.tailnet-name.ts.net` — add it to your iPhone home screen.

## How It Works

1. **Extension** monitors Copilot agent conversations and reports state (idle/working/waiting/done/error) to the aggregator via WebSocket
2. **Aggregator** collects state from all VS Code instances, serves the PWA, and sends push notifications when agents need attention
3. **PWA** shows a dashboard of all projects and threads; lets you tap quick replies (Proceed/Stop/Retry) or type full responses
4. **Push notifications** alert you when an agent is waiting for input, completes a task, or errors out

## Status

MVP — core structure is in place. Key areas for iteration:

- [ ] Agent state detection: enhance the Copilot JSONL/Chat API hooks in the extension
- [ ] Service worker for push notifications in the PWA
- [ ] Tailscale HTTPS integration testing
- [ ] PWA "Add to Home Screen" flow
- [ ] Notification history / log view
- [ ] Voice-to-text replies
