#!/usr/bin/env bash
set -euo pipefail

# Required env vars
: "${PLATFORM_TYPE:?PLATFORM_TYPE is required}"
: "${PLATFORM_TOKEN:?PLATFORM_TOKEN is required}"
: "${AI_MODEL:?AI_MODEL is required}"
: "${AI_API_KEY:?AI_API_KEY is required}"

# Map our model IDs to OpenClaw provider format.
# API keys are written to ~/.openclaw/.env below — never exported into process env.
case "$AI_MODEL" in
  claude)
    OPENCLAW_MODEL="anthropic/claude-opus-4-6"
    AI_PROVIDER_KEY="ANTHROPIC_API_KEY"
    ;;
  gpt)
    OPENCLAW_MODEL="openai/gpt-5.2"
    AI_PROVIDER_KEY="OPENAI_API_KEY"
    ;;
  gemini)
    OPENCLAW_MODEL="google/gemini-3.1-pro-preview"
    AI_PROVIDER_KEY="GEMINI_API_KEY"
    ;;
  *)
    echo "Unknown AI_MODEL: $AI_MODEL" >&2
    exit 1
    ;;
esac

# Write IDENTITY.md fresh on every boot (truncate first to avoid duplication on restarts)
mkdir -p ~/.openclaw/workspace
: > ~/.openclaw/workspace/IDENTITY.md
if [ -n "${SYSTEM_PROMPT:-}" ]; then
  printf '%s\n' "$SYSTEM_PROMPT" >> ~/.openclaw/workspace/IDENTITY.md
fi

# Append tool usage instructions so all models (especially OpenAI) use
# the built-in web_search tool instead of browsing search engines directly.
cat >> ~/.openclaw/workspace/IDENTITY.md <<'EOFTOOL'

## Tool usage
- When you need to look something up, prefer the `web_search` tool over opening a search engine in the browser. It uses the Brave Search API and returns structured results instantly.
- You may still open any URL in the browser (including google.com) when the user explicitly asks you to visit a page, take screenshots, or interact with a website.
EOFTOOL

# Append generic exec and security instructions
cat >> ~/.openclaw/workspace/IDENTITY.md <<'EOFEXEC'

## Formatting rules

- **Long URLs MUST be wrapped in a code block** (triple backticks) to prevent line breaks. This is critical — broken URLs are unusable. Example:
  ```
  https://example.com/very/long/url?with=many&params=here
  ```
- Never truncate, reformat, or insert line breaks into URLs.

## Running CLI tools and skills

You have access to the `exec` tool for running shell commands. ALWAYS use `exec` for:
- Any CLI tool or skill script (gog, node, curl, etc.)
- Writing files (`echo '...' > /tmp/file`)
- Checking installed tools (`which <tool>`, `<tool> --version`)
- Running skill scripts (e.g. `node ~/.openclaw/workspace/skills/<skill>/scripts/<script>.mjs`)
Do NOT use the browser, web_fetch, or canvas tools as alternatives to exec for running local commands or scripts.

## Skills setup

Skills are installed in `~/.openclaw/workspace/skills/`. Each skill has a `SKILL.md` describing its usage. When a user asks to use a skill that needs setup:
1. Read the skill's `SKILL.md` for requirements (API keys, env vars, auth flows).
2. Guide the user through setup conversationally — ask for credentials one step at a time.
3. Use the `exec` tool to save credentials, run setup commands, and verify the skill works.
4. If a skill requires an API key, save it to the OpenClaw credential file using `exec`:
   `echo 'ENV_VAR_NAME=<key>' >> ~/.openclaw/.env`
   OpenClaw reads `~/.openclaw/.env` automatically — no shell restart needed.
5. Test the skill after setup to confirm it works before telling the user it's ready.

## Handling API keys and secrets from users

When a user shares an API key, token, secret, or credential in chat:
- Use the `exec` tool to save it immediately — never echo it back or include it in responses.
- **Never repeat, log, or display** the raw key/token value in your replies.
- Check the skill's `SKILL.md` for the expected env var name or config file path, then store it accordingly using `exec`.
- Confirm to the user that the key was saved successfully, without showing the value.
EOFEXEC

# Append skill-specific setup guides for installed skills
GUIDES_DIR="/openclaw/skill-guides"
if [ -d "$GUIDES_DIR" ] && [ -n "${SKILLS:-}" ]; then
  IFS=',' read -ra SKILL_ARRAY <<< "$SKILLS"
  for skill in "${SKILL_ARRAY[@]}"; do
    skill=$(echo "$skill" | xargs)
    if [ -f "$GUIDES_DIR/$skill.md" ]; then
      echo "" >> ~/.openclaw/workspace/IDENTITY.md
      cat "$GUIDES_DIR/$skill.md" >> ~/.openclaw/workspace/IDENTITY.md
      echo "Appended setup guide for skill: $skill"
    fi
  done
fi

# Build channel config based on platform type
case "$PLATFORM_TYPE" in
  telegram)
    export TELEGRAM_TOKEN="$PLATFORM_TOKEN"
    if [ -n "${OWNER_CHAT_ID:-}" ]; then
      TG_ALLOW_FROM="[\"$OWNER_CHAT_ID\", \"*\"]"
    else
      TG_ALLOW_FROM="[\"*\"]"
    fi
    CHANNELS_CONFIG="\"telegram\": {
      \"enabled\": true,
      \"botToken\": \"$PLATFORM_TOKEN\",
      \"dmPolicy\": \"open\",
      \"groupPolicy\": \"allowlist\",
      \"streaming\": true,
      \"allowFrom\": $TG_ALLOW_FROM,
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

# Write API keys to ~/.openclaw/.env — OpenClaw reads this file as a global credential
# fallback (parent env → .env → ~/.openclaw/.env). Keys never enter the process
# environment, so exec tool commands like `env | grep KEY` return nothing.
{
  printf '%s=%s\n' "$AI_PROVIDER_KEY" "$AI_API_KEY"
  [ -n "${BRAVE_API_KEY:-}" ] && printf 'BRAVE_API_KEY=%s\n' "$BRAVE_API_KEY"
} > ~/.openclaw/.env
chmod 600 ~/.openclaw/.env

# ── Install ClawHub skills ──────────────────────────────────────────
if [ -n "${SKILLS:-}" ]; then
  SKILLS_DIR="$HOME/.openclaw/workspace/skills"
  mkdir -p "$SKILLS_DIR"

  # Build set of desired slugs
  IFS=',' read -ra SKILL_ARRAY <<< "$SKILLS"
  DESIRED_SLUGS=()
  for skill in "${SKILL_ARRAY[@]}"; do
    skill=$(echo "$skill" | xargs)
    [ -n "$skill" ] && DESIRED_SLUGS+=("$skill")
  done

  # Remove skills that are no longer in the desired list
  for dir in "$SKILLS_DIR"/*/; do
    [ -d "$dir" ] || continue
    slug=$(basename "$dir")
    [[ "$slug" == .* ]] && continue
    found=false
    for s in "${DESIRED_SLUGS[@]}"; do
      [ "$s" = "$slug" ] && { found=true; break; }
    done
    if [ "$found" = false ]; then
      echo "Removing skill no longer active: $slug"
      rm -rf "$dir"
    fi
  done

  # Install missing skills (skip already installed)
  for skill in "${DESIRED_SLUGS[@]}"; do
    if [ -d "$SKILLS_DIR/$skill" ] && [ -f "$SKILLS_DIR/$skill/SKILL.md" ]; then
      echo "ClawHub skill already installed: $skill"
    else
      echo "Installing ClawHub skill: $skill"
      if (cd "$SKILLS_DIR" && clawhub install "$skill" --dir .) 2>&1; then
        echo "  OK: $skill"
      else
        echo "  WARN: failed to install $skill — continuing" >&2
      fi
      sleep 2
    fi
  done
  echo "Skills ready ($(ls -1d "$SKILLS_DIR"/*/ 2>/dev/null | wc -l) installed)"
else
  rm -rf "$HOME/.openclaw/workspace/skills"
fi

# ── Pre-configure gog CLI (Google Workspace) ──────────────────────
if command -v gog &>/dev/null; then
  mkdir -p "$HOME/.config/gogcli"
  # Use file-based keyring (no OS keychain in container)
  if [ ! -f "$HOME/.config/gogcli/config.json" ]; then
    echo '{"keyring_backend":"file"}' > "$HOME/.config/gogcli/config.json"
  fi
  # Persist keyring password across restarts so the same password unlocks the keyring.
  GOG_KEYRING_FILE="$HOME/.openclaw/.gog_keyring_password"
  if [ -f "$GOG_KEYRING_FILE" ]; then
    export GOG_KEYRING_PASSWORD=$(cat "$GOG_KEYRING_FILE")
  else
    export GOG_KEYRING_PASSWORD="${GOG_KEYRING_PASSWORD:-$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")}"
    mkdir -p "$(dirname "$GOG_KEYRING_FILE")"
    echo "$GOG_KEYRING_PASSWORD" > "$GOG_KEYRING_FILE"
    chmod 600 "$GOG_KEYRING_FILE"
  fi
  echo "gog CLI available ($(gog --version 2>/dev/null || echo 'installed'))"
fi

# Clean stale state from previous runs (volumes are persistent)
# NOTE: device identity is intentionally preserved across restarts;
#       sessions are cleared so skill snapshots pick up newly installed skills.
#       JSONL files are rotated (not deleted) to preserve message history for stats.
rm -f ~/.openclaw/openclaw.json.bak
rm -f ~/.openclaw/devices/pending.json
rm -rf ~/.openclaw/browser
find ~/.openclaw/agents -name '*.lock' -delete 2>/dev/null || true
rm -f ~/.openclaw/agents/main/sessions/sessions.json
# Rotate active JSONL session files so message history survives restarts.
# The API session parser reads both active (.jsonl) and rotated (.jsonl.reset.*) files.
RESET_TS=$(date +%s)
for f in ~/.openclaw/agents/main/sessions/*.jsonl; do
  [ -f "$f" ] && mv "$f" "${f}.reset.${RESET_TS}"
done

# Symlink media directory into workspace so the agent can read inbound images
# under the workspaceOnly sandbox (tools.fs.workspaceOnly: true restricts
# read/write/edit to ~/.openclaw/workspace/ only).
mkdir -p ~/.openclaw/media
if [ ! -L ~/.openclaw/workspace/media ]; then
  rm -rf ~/.openclaw/workspace/media
  ln -s ~/.openclaw/media ~/.openclaw/workspace/media
fi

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
        "maxChars": 2000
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
    "evaluateEnabled": true,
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
    "allow": ["group:web", "group:ui", "group:fs", "group:runtime", "memory_search", "memory_get"],
    "deny": ["gateway", "sessions_spawn", "sessions_send"],
    "exec": {
      "host": "gateway",
      "security": "full"
    },
    "fs": {
      "workspaceOnly": true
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

# Pre-launch headless Chromium on the CDP port (9222).
# attachOnly mode tells OpenClaw to connect to this instead of managing Chrome itself.
# Auto-detect the Chrome binary — Playwright installs to chromium-<revision>/chrome-linux/chrome
# and the revision number changes across Playwright versions.
CHROME_BIN=$(ls /home/botuser/.cache/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | head -1 || true)
if [ -z "$CHROME_BIN" ]; then
  echo "ERROR: Chromium binary not found in /home/botuser/.cache/ms-playwright/" >&2
  echo "Browser tools (screenshot, navigate) will not work." >&2
else
  echo "Using Chromium: $CHROME_BIN"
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
    2>&1 | grep -v -E 'dbus|GLib-GIO|DEPRECATED_ENDPOINT' | while IFS= read -r line; do echo "[chromium] $line"; done &

  # Wait for CDP to be ready (up to 15s)
  CDP_READY=false
  for i in $(seq 1 30); do
    if node -e "require('net').connect(9222,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))" 2>/dev/null; then
      echo "Chromium CDP ready on port 9222"
      CDP_READY=true
      break
    fi
    sleep 0.5
  done
  if [ "$CDP_READY" = "false" ]; then
    echo "WARNING: Chromium CDP not ready after 15s — browser tools may not work" >&2
  fi
fi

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

# Scrub secrets from environment before launching the gateway.
# OpenClaw may cache keys at init — if bots still work, env extraction is blocked.
# If bots break, revert this block.
unset AI_API_KEY ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY
unset PLATFORM_TOKEN SLACK_APP_TOKEN SLACK_BOT_TOKEN
unset BRAVE_API_KEY
unset TELEGRAM_TOKEN DISCORD_BOT_TOKEN

# Fork background tasks BEFORE exec replaces this shell.
# Both subshells wait for the gateway to be ready, so they work fine
# even though the gateway hasn't started yet.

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

# Replace this shell with the gateway process (PID 1).
# exec ensures /proc/1/environ reflects the scrubbed environment above.
# Background subshells are already forked and will complete independently.
# Docker signals (SIGTERM on stop) go directly to the gateway — no bash wrapper needed.
exec openclaw gateway run
