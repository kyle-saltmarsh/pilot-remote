#!/bin/bash
# Setup Tailscale for Pilot Remote iPhone access
# Run this after installing Tailscale from the Mac App Store or:
#   brew install --cask tailscale

set -e

echo "🔧 Pilot Remote — Tailscale Setup"
echo "=================================="
echo ""

# Check if Tailscale is installed
if ! command -v tailscale &>/dev/null && [ ! -d "/Applications/Tailscale.app" ]; then
  echo "❌ Tailscale not found. Install it first:"
  echo "   brew install --cask tailscale"
  echo "   OR download from: https://tailscale.com/download/mac"
  exit 1
fi

# Use the CLI path from the Mac app if needed
TAILSCALE="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
if command -v tailscale &>/dev/null; then
  TAILSCALE="tailscale"
fi

echo "✅ Tailscale found at: $TAILSCALE"
echo ""

# Check if logged in
if ! $TAILSCALE status &>/dev/null; then
  echo "⚠️  Tailscale not connected. Open the Tailscale app and sign in first."
  echo "   Then re-run this script."
  exit 1
fi

echo "✅ Tailscale is connected"
echo ""

# Get the Tailscale IP
TS_IP=$($TAILSCALE ip -4 2>/dev/null || echo "unknown")
echo "📍 Your Tailscale IP: $TS_IP"
echo ""

# Expose the aggregator via Tailscale Serve (HTTPS proxy)
echo "🔗 Setting up Tailscale Serve to proxy port 9501..."
$TAILSCALE serve --bg --https=443 http://localhost:9501

echo ""
echo "✅ Setup complete!"
echo ""
echo "📱 Access from your iPhone:"
echo "   1. Install Tailscale on your iPhone"
echo "   2. Sign in with the same account"
echo "   3. Open Safari and go to: https://$(hostname).tail1234.ts.net"
echo "      (Check your actual Tailscale hostname in the app)"
echo ""
echo "🔑 Your auth token is in: packages/aggregator/config.json"
echo ""
echo "💡 Tips:"
echo "   - Add to Home Screen from Safari for the full PWA experience"
echo "   - Push notifications will work over Tailscale (HTTPS required)"
echo "   - The aggregator WebSocket also goes through Tailscale Serve"
