#!/usr/bin/env bash
set -euo pipefail

# Required env vars
: "${PLATFORM_TYPE:?PLATFORM_TYPE is required}"
: "${PLATFORM_TOKEN:?PLATFORM_TOKEN is required}"
: "${AI_MODEL:?AI_MODEL is required}"
: "${AI_API_KEY:?AI_API_KEY is required}"

# Map our model IDs to OpenClaw provider format and set provider-specific API key
case "$AI_MODEL" in
  claude)
    OPENCLAW_MODEL="anthropic/claude-sonnet-4-5"
    export ANTHROPIC_API_KEY="$AI_API_KEY"
    ;;
  gpt)
    OPENCLAW_MODEL="openai/gpt-4o-mini"
    export OPENAI_API_KEY="$AI_API_KEY"
    ;;
  gemini)
    OPENCLAW_MODEL="google/gemini-2.0-flash"
    export GOOGLE_API_KEY="$AI_API_KEY"
    ;;
  *)
    echo "Unknown AI_MODEL: $AI_MODEL" >&2
    exit 1
    ;;
esac

# Write system prompt to agent workspace IDENTITY.md if provided
if [ -n "${SYSTEM_PROMPT:-}" ]; then
  mkdir -p ~/.openclaw/agents/main
  printf '%s\n' "$SYSTEM_PROMPT" > ~/.openclaw/agents/main/IDENTITY.md
fi

# Build channel config based on platform type
case "$PLATFORM_TYPE" in
  telegram)
    export TELEGRAM_TOKEN="$PLATFORM_TOKEN"
    CHANNELS_CONFIG="\"telegram\": {
      \"enabled\": true,
      \"botToken\": \"$PLATFORM_TOKEN\",
      \"dmPolicy\": \"open\",
      \"groupPolicy\": \"allowlist\",
      \"streamMode\": \"partial\",
      \"allowFrom\": [\"*\"]
    }"
    PLUGINS_CONFIG="\"telegram\": { \"enabled\": true }"
    ;;
  discord)
    export DISCORD_BOT_TOKEN="$PLATFORM_TOKEN"
    CHANNELS_CONFIG="\"discord\": {
      \"enabled\": true,
      \"token\": \"$PLATFORM_TOKEN\",
      \"dmPolicy\": \"open\",
      \"groupPolicy\": \"open\",
      \"allowFrom\": [\"*\"]
    }"
    PLUGINS_CONFIG="\"discord\": { \"enabled\": true }"
    ;;
  *)
    echo "Unknown PLATFORM_TYPE: $PLATFORM_TYPE (expected 'telegram' or 'discord')" >&2
    exit 1
    ;;
esac

# Create required directories
mkdir -p ~/.openclaw/agents/main/sessions ~/.openclaw/credentials
chmod 700 ~/.openclaw

# Get OpenClaw version for meta block
OC_VERSION=$(openclaw --version 2>/dev/null || echo "2026.2.17")
NOW=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)

# Write full OpenClaw config with meta + channels pre-configured
# This prevents the gateway doctor from modifying the config on startup
cat > ~/.openclaw/openclaw.json <<EOF
{
  "meta": {
    "lastTouchedVersion": "$OC_VERSION",
    "lastTouchedAt": "$NOW"
  },
  "gateway": {
    "mode": "local"
  },
  "agents": {
    "defaults": {
      "model": {
        "primary": "$OPENCLAW_MODEL"
      },
      "compaction": {
        "mode": "safeguard"
      },
      "maxConcurrent": 1
    }
  },
  "channels": {
    ${CHANNELS_CONFIG}
  },
  "commands": {
    "native": "auto",
    "nativeSkills": "auto"
  },
  "plugins": {
    "entries": {
      ${PLUGINS_CONFIG}
    }
  }
}
EOF

chmod 600 ~/.openclaw/openclaw.json

echo "Starting OpenClaw gateway with model: $OPENCLAW_MODEL, platform: $PLATFORM_TYPE"

exec openclaw gateway run
