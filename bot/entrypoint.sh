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
    OPENCLAW_MODEL="anthropic/claude-opus-4-6"
    export ANTHROPIC_API_KEY="$AI_API_KEY"
    ;;
  gpt)
    OPENCLAW_MODEL="openai/gpt-5.1-codex"
    export OPENAI_API_KEY="$AI_API_KEY"
    ;;
  gemini)
    OPENCLAW_MODEL="google/gemini-3.1-pro-preview"
    export GEMINI_API_KEY="$AI_API_KEY"
    ;;
  *)
    echo "Unknown AI_MODEL: $AI_MODEL" >&2
    exit 1
    ;;
esac

# Write system prompt to workspace IDENTITY.md if provided
if [ -n "${SYSTEM_PROMPT:-}" ]; then
  mkdir -p ~/.openclaw/workspace
  printf '%s\n' "$SYSTEM_PROMPT" > ~/.openclaw/workspace/IDENTITY.md
fi

# Append tool usage instructions so all models (especially OpenAI) use
# the built-in web_search tool instead of browsing search engines directly.
mkdir -p ~/.openclaw/workspace
cat >> ~/.openclaw/workspace/IDENTITY.md <<'EOFTOOL'

## Tool usage
- For web searches, ALWAYS use the `web_search` tool. NEVER open Google, Bing, DuckDuckGo, or any search engine in the browser. The `web_search` tool uses the Brave Search API and returns structured results instantly.
- Use the browser only for visiting specific URLs (not search engines).
EOFTOOL

# Build channel config based on platform type
case "$PLATFORM_TYPE" in
  telegram)
    export TELEGRAM_TOKEN="$PLATFORM_TOKEN"
    CHANNELS_CONFIG="\"telegram\": {
      \"enabled\": true,
      \"botToken\": \"$PLATFORM_TOKEN\",
      \"dmPolicy\": \"open\",
      \"groupPolicy\": \"allowlist\",
      \"streaming\": true,
      \"allowFrom\": [\"*\"],
      \"replyToMode\": \"first\",
      \"mediaMaxMb\": 5,
      \"customCommands\": [
        { \"command\": \"start\", \"description\": \"Start a conversation\" }
      ]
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
      \"allowFrom\": [\"*\"],
      \"mediaMaxMb\": 5,
      \"activityType\": 2,
      \"activity\": \"your messages\",
      \"historyLimit\": 30
    }"
    PLUGINS_CONFIG="\"discord\": { \"enabled\": true }"
    ;;
  whatsapp)
    CHANNELS_CONFIG="\"whatsapp\": {
      \"dmPolicy\": \"open\",
      \"groupPolicy\": \"allowlist\",
      \"allowFrom\": [\"$PLATFORM_TOKEN\", \"*\"],
      \"mediaMaxMb\": 50,
      \"sendReadReceipts\": true,
      \"ackReaction\": { \"emoji\": \"\ud83d\udc40\", \"direct\": true, \"group\": \"mentions\" }
    }"
    PLUGINS_CONFIG="\"whatsapp\": { \"enabled\": true }"
    ;;
  slack)
    export SLACK_BOT_TOKEN="$PLATFORM_TOKEN"
    export SLACK_APP_TOKEN="${SLACK_APP_TOKEN:?SLACK_APP_TOKEN is required for Slack platform}"
    CHANNELS_CONFIG="\"slack\": {
      \"enabled\": true,
      \"mode\": \"socket\",
      \"botToken\": \"$PLATFORM_TOKEN\",
      \"appToken\": \"$SLACK_APP_TOKEN\",
      \"dmPolicy\": \"open\",
      \"groupPolicy\": \"open\",
      \"allowFrom\": [\"*\"]
    }"
    PLUGINS_CONFIG="\"slack\": { \"enabled\": true }"
    ;;
  *)
    echo "Unknown PLATFORM_TYPE: $PLATFORM_TYPE (expected 'telegram', 'discord', 'whatsapp', or 'slack')" >&2
    exit 1
    ;;
esac

# Create required directories
mkdir -p ~/.openclaw/agents/main/sessions ~/.openclaw/credentials ~/.openclaw/workspace/memory ~/.openclaw/cron
chmod 700 ~/.openclaw

# Clean stale state from previous runs (volumes are persistent)
# NOTE: sessions and device identity are intentionally preserved across restarts
rm -f ~/.openclaw/openclaw.json.bak
rm -f ~/.openclaw/devices/pending.json
rm -rf ~/.openclaw/browser
find ~/.openclaw/agents -name '*.lock' -delete 2>/dev/null || true

# Determine if this is a fresh boot or restart with existing identity.
# The gateway requires gateway.auth.token == device operator token in paired.json.
# On restart: reuse the existing token. On first boot: generate fresh.
if [ -f ~/.openclaw/identity/device.json ] && [ -f ~/.openclaw/identity/device-auth.json ] && [ -f ~/.openclaw/devices/paired.json ]; then
  NEEDS_BOOTSTRAP=false
  # Reuse the existing device token as the gateway config token (they must match)
  GW_CONFIG_TOKEN=$(jq -r '.[].tokens.operator.token // empty' ~/.openclaw/devices/paired.json 2>/dev/null | head -1)
  if [ -z "$GW_CONFIG_TOKEN" ]; then
    GW_CONFIG_TOKEN=$(jq -r '.tokens.operator.token // empty' ~/.openclaw/identity/device-auth.json 2>/dev/null)
  fi
  if [ -z "$GW_CONFIG_TOKEN" ]; then
    # Tokens are corrupt, force full re-bootstrap
    NEEDS_BOOTSTRAP=true
    GW_CONFIG_TOKEN=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
    rm -f ~/.openclaw/devices/paired.json ~/.openclaw/identity/device-auth.json
    echo "First boot — corrupt tokens, re-bootstrapping"
  else
    echo "Restart detected — reusing device token as gateway config (${GW_CONFIG_TOKEN:0:8}...)"
    # The gateway strips operator.read from paired.json during token rotation.
    # Without it, the embedded agent fails to connect back ("pairing required").
    # 2026.2.21 fixes scope preservation during rotation, but we keep this
    # patch as a safety net for containers that upgrade mid-run.
    # Ensure all required scopes are always present on restart.
    node -e "
      const fs = require('fs');
      const p = process.env.HOME + '/.openclaw/devices/paired.json';
      try {
        const d = JSON.parse(fs.readFileSync(p, 'utf-8'));
        const needed = ['operator.read', 'operator.admin', 'operator.approvals', 'operator.pairing'];
        let changed = false;
        for (const [id, dev] of Object.entries(d)) {
          const cur = new Set(dev.scopes || []);
          for (const s of needed) { if (!cur.has(s)) { cur.add(s); changed = true; } }
          dev.scopes = [...cur];
          if (dev.tokens?.operator) {
            const tCur = new Set(dev.tokens.operator.scopes || []);
            for (const s of needed) { if (!tCur.has(s)) { tCur.add(s); changed = true; } }
            dev.tokens.operator.scopes = [...tCur];
          }
        }
        if (changed) { fs.writeFileSync(p, JSON.stringify(d, null, 2)); console.log('Restored missing scopes in paired.json'); }
      } catch {}
    "
  fi
else
  NEEDS_BOOTSTRAP=true
  GW_CONFIG_TOKEN=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
  # Clean partial state on first boot
  rm -f ~/.openclaw/devices/paired.json ~/.openclaw/identity/device-auth.json
  echo "First boot — bootstrapping device identity"
fi

# Get OpenClaw version for meta block
OC_VERSION=$(openclaw --version 2>/dev/null || echo "2026.2.17")
NOW=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)

# Write full OpenClaw config with meta + channels pre-configured
cat > ~/.openclaw/openclaw.json <<EOF
{
  "meta": {
    "lastTouchedVersion": "$OC_VERSION",
    "lastTouchedAt": "$NOW"
  },
  "gateway": {
    "mode": "local",
    "auth": {
      "token": "$GW_CONFIG_TOKEN"
    }
  },
  "agents": {
    "defaults": {
      "model": {
        "primary": "$OPENCLAW_MODEL"
      },
      "thinkingDefault": "low",
      "compaction": {
        "mode": "safeguard",
        "memoryFlush": {
          "enabled": true,
          "softThresholdTokens": 6000
        }
      },
      "memorySearch": {
        "provider": "openai",
        "model": "text-embedding-3-small",
        "query": {
          "hybrid": {
            "enabled": true,
            "vectorWeight": 0.7,
            "mmr": {
              "enabled": true,
              "lambda": 0.7
            },
            "temporalDecay": {
              "enabled": true,
              "halfLifeDays": 30
            }
          }
        }
      },
      "contextPruning": {
        "mode": "cache-ttl"
      },
      "maxConcurrent": 1,
      "blockStreamingDefault": "on",
      "blockStreamingBreak": "text_end",
      "blockStreamingChunk": {
        "minChars": 600,
        "maxChars": 1000
      },
      "humanDelay": {
        "mode": "natural"
      }
    }
  },
  "channels": {
    ${CHANNELS_CONFIG}
  },
  "browser": {
    "enabled": true,
    "headless": true,
    "noSandbox": true,
    "attachOnly": true,
    "evaluateEnabled": false,
    "remoteCdpTimeoutMs": 5000,
    "remoteCdpHandshakeTimeoutMs": 10000,
    "defaultProfile": "openclaw",
    "profiles": {
      "openclaw": {
        "cdpUrl": "http://127.0.0.1:9222",
        "color": "#FF4500"
      }
    }
  },
  "tools": {
    "profile": "full",
    "allow": ["group:web", "group:ui", "memory_search", "memory_get"],
    "deny": ["group:runtime", "group:fs", "gateway", "sessions_spawn", "sessions_send"],
    "exec": {
      "security": "deny"
    },
    "elevated": {
      "enabled": false
    },
    "web": {
      "search": {
        "enabled": $([ -n "${BRAVE_API_KEY:-}" ] && echo "true" || echo "false"),
        "provider": "brave",
        "maxResults": 5,
        "cacheTtlMinutes": 15
      },
      "fetch": {
        "maxChars": 50000,
        "cacheTtlMinutes": 15
      }
    },
    "loopDetection": {
      "enabled": true,
      "warningThreshold": 8,
      "criticalThreshold": 15
    }
  },
  "cron": {
    "enabled": true,
    "maxConcurrentRuns": 1
  },
  "session": {
    "resetTriggers": ["/new", "/reset"]
  },
  "commands": {
    "native": "auto",
    "nativeSkills": "auto"
  },
  "skills": {
    "load": {
      "watch": true,
      "watchDebounceMs": 250
    }
  },
  "plugins": {
    "entries": {
      ${PLUGINS_CONFIG}
    }
  }
}
EOF

chmod 600 ~/.openclaw/openclaw.json

# Pre-launch headless Chromium on the default CDP port (18800).
# attachOnly mode tells OpenClaw to connect to this instead of managing Chrome itself.
CHROME_BIN="/home/botuser/.cache/ms-playwright/chromium-1208/chrome-linux/chrome"
rm -rf /tmp/chromium-data && mkdir -p /tmp/chromium-data
"$CHROME_BIN" \
  --headless=new \
  --no-sandbox \
  --disable-gpu \
  --disable-dev-shm-usage \
  --disable-software-rasterizer \
  --window-size=1280,720 \
  --remote-debugging-port=9222 \
  --remote-debugging-address=127.0.0.1 \
  --user-data-dir=/tmp/chromium-data \
  2>/dev/null &

# Wait for CDP to be ready (up to 10s)
for i in $(seq 1 20); do
  if node -e "require('net').connect(9222,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))" 2>/dev/null; then
    echo "Chromium CDP ready on port 9222"
    break
  fi
  sleep 0.5
done

echo "Starting OpenClaw gateway with model: $OPENCLAW_MODEL, platform: $PLATFORM_TYPE"

# Bootstrap device identity + pairing BEFORE the gateway starts.
# Only needed on first boot — on restarts, identity files are preserved.
if [ "$NEEDS_BOOTSTRAP" = "true" ]; then
  # Generate device identity (Ed25519 key pair + device ID) directly via Node.js
  # instead of relying on the gateway doctor which may be too slow.
  mkdir -p ~/.openclaw/devices ~/.openclaw/identity
  node -e "
    const crypto = require('crypto');
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' });
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const deviceId = crypto.createHash('sha256').update(pubPem).digest('hex');
    const now = Date.now();
    const device = { version: 1, deviceId, publicKeyPem: pubPem, privateKeyPem: privPem, createdAtMs: now };
    require('fs').writeFileSync(process.env.HOME + '/.openclaw/identity/device.json', JSON.stringify(device, null, 2));
    // Output for shell: deviceId and base64 public key line
    const pubB64 = pubPem.split('\n')[1];
    console.log(deviceId + '|' + pubB64 + '|' + now);
  " > /tmp/device-info.txt
  chmod 600 ~/.openclaw/identity/device.json

  DEVICE_ID=$(cut -d'|' -f1 /tmp/device-info.txt)
  DEVICE_PUB=$(cut -d'|' -f2 /tmp/device-info.txt)
  NOW_MS=$(cut -d'|' -f3 /tmp/device-info.txt)
  ALL_SCOPES='["operator.read", "operator.admin", "operator.approvals", "operator.pairing"]'

  cat > ~/.openclaw/identity/device-auth.json <<EOFDA
{
  "version": 1,
  "deviceId": "$DEVICE_ID",
  "tokens": {
    "operator": {
      "token": "$GW_CONFIG_TOKEN",
      "role": "operator",
      "scopes": $ALL_SCOPES,
      "updatedAtMs": $NOW_MS
    }
  }
}
EOFDA
  chmod 600 ~/.openclaw/identity/device-auth.json

  cat > ~/.openclaw/devices/paired.json <<EOFDP
{
  "$DEVICE_ID": {
    "deviceId": "$DEVICE_ID",
    "publicKey": "$DEVICE_PUB",
    "platform": "linux",
    "clientId": "gateway-client",
    "clientMode": "backend",
    "role": "operator",
    "roles": ["operator"],
    "scopes": $ALL_SCOPES,
    "tokens": {
      "operator": {
        "token": "$GW_CONFIG_TOKEN",
        "role": "operator",
        "scopes": $ALL_SCOPES,
        "createdAtMs": $NOW_MS
      }
    },
    "createdAtMs": $NOW_MS,
    "approvedAtMs": $NOW_MS,
    "displayName": "agent"
  }
}
EOFDP
  chmod 600 ~/.openclaw/devices/paired.json
  rm -f /tmp/device-info.txt
  echo "Device identity and auth bootstrapped (pre-start)"
else
  echo "Skipping bootstrap — device identity preserved from previous run"
fi

# Now start the gateway for real — it will load paired.json from disk
openclaw gateway run &
GW_PID=$!

# Restore missing scopes in paired.json after gateway starts.
# The gateway overwrites paired.json at boot, often dropping operator.read.
# 2026.2.21 fixes scope preservation during rotation, but we keep this
# post-boot patch as a safety net until confirmed stable in production.
# We patch it back in after the gateway is listening, then the gateway picks
# up the updated file on the next RPC connection.
(
  # Wait for gateway to be ready
  for i in $(seq 1 60); do
    if node -e "require('net').connect(18789,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))" 2>/dev/null; then
      break
    fi
    sleep 1
  done
  # Give the gateway a moment to finalize paired.json
  sleep 3
  node -e "
    const fs = require('fs');
    const p = process.env.HOME + '/.openclaw/devices/paired.json';
    try {
      const d = JSON.parse(fs.readFileSync(p, 'utf-8'));
      const needed = ['operator.read', 'operator.admin', 'operator.approvals', 'operator.pairing'];
      let changed = false;
      for (const [id, dev] of Object.entries(d)) {
        const cur = new Set(dev.scopes || []);
        for (const s of needed) { if (!cur.has(s)) { cur.add(s); changed = true; } }
        dev.scopes = [...cur];
        if (dev.tokens?.operator) {
          const tCur = new Set(dev.tokens.operator.scopes || []);
          for (const s of needed) { if (!tCur.has(s)) { tCur.add(s); changed = true; } }
          dev.tokens.operator.scopes = [...tCur];
        }
      }
      if (changed) { fs.writeFileSync(p, JSON.stringify(d, null, 2)); console.log('Post-boot: restored missing scopes in paired.json'); }
    } catch {}
  "
) &

# Warm up Playwright by triggering a browser snapshot through the gateway.
# The first Playwright connectOverCDP call takes ~20-35s in Docker due to
# cold-start overhead. Warming up here prevents the user's first browser
# tool call from timing out.
(
  # Wait for gateway to be fully ready (accepting WebSocket connections)
  for i in $(seq 1 60); do
    if node -e "require('net').connect(18789,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))" 2>/dev/null; then
      echo "Gateway ready, warming up Playwright browser connection..."
      break
    fi
    sleep 1
  done

  # Use openclaw browser snapshot to trigger Playwright module loading
  # and CDP connection inside the gateway process. The snapshot command
  # requires Playwright (unlike screenshot which uses raw CDP), so this
  # warms up the cached Playwright connection for subsequent browser tool calls.
  openclaw browser snapshot --timeout 60000 2>/dev/null \
    && echo "Playwright warmup complete" \
    || echo "Playwright warmup: snapshot returned error (non-critical, connection cached)"
) &

# Wait for gateway process (PID 1 forwarding)
wait $GW_PID
