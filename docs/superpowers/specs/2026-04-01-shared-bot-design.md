# Shared Telegram Bot Architecture

**Date:** 2026-04-01
**Status:** Approved
**Goal:** Migrate from 1-container-per-user to a single shared Telegram bot with per-user isolation, while keeping existing user deployments untouched.

## Context

Current architecture allocates one ZeroClaw container (128MB, 0.25 CPU) and one Telegram bot token per user. This is wasteful — ZeroClaw natively supports multi-user sessions with per-sender isolation via composite session keys (`{channel}_{reply_target}_{sender}`).

The migration introduces a single shared Telegram bot (`@startclaw_ai_bot`) backed by one ZeroClaw container. All new $15/mo subscribers use this shared bot. Existing users keep their individual containers indefinitely.

## Architecture

```
                                      ┌──────────────────────┐
                                      │  Redis               │
                                      │  - allowed:{chat_id} │
                                      │  - pairing:{chat_id} │
                                      │  - sub:{user_id}     │
                                      │  - usage counters    │
                                      └──────────┬───────────┘
                                                 │
┌─────────────┐     webhook      ┌──────────────┤──────────┐    polling     ┌──────────────────┐
│  Telegram    │ ──────────────→ │  NestJS API  │          │ ◄───────────→ │  Shared ZeroClaw  │
│  (one bot)   │                  │  /start only │          │               │  Container        │
└─────────────┘                  └──────────────┼──────────┘               └────────┬─────────┘
                                                │                                    │
                                           ┌────▼─────┐                         ┌────▼─────┐
                                           │ PostgreSQL│                         │ SQLite   │
                                           │ pairings, │                         │ sessions │
                                           │ billing   │                         │ per-user │
                                           └──────────┘                         └──────────┘
```

**Message flow:** ZeroClaw handles everything via Telegram long polling (no webhook). `/start auth_{token}` is intercepted in the Telegram message handler — validated against Redis, pairing created. Regular messages proceed through normal ZeroClaw flow with Redis auth check.

## Data Model

### New table: `telegram_pairings` (PostgreSQL)

```sql
CREATE TABLE telegram_pairings (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     TEXT NOT NULL REFERENCES users(id),
  chat_id     TEXT NOT NULL UNIQUE,
  paired_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  active      BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX idx_telegram_pairings_chat_id ON telegram_pairings(chat_id);
CREATE INDEX idx_telegram_pairings_user_id ON telegram_pairings(user_id);
```

### Redis keys

| Key | Value | TTL | Purpose |
|-----|-------|-----|---------|
| `allowed:{chat_id}` | `1` | none | ZeroClaw auth check on every message |
| `pairing:{chat_id}` | `{userId, composioEntityId}` | 1h | Per-user context cache |
| `sub:{user_id}` | `active\|expired` | 5min | Subscription status cache |
| `pairing_token:{token}` | `{userId}` | 10min | One-time pairing tokens (no DB table) |
| `ratelimit:{chat_id}` | counter | 60s | Burst protection (max 10 msg/min) |
| `usage:{user_id}:{YYYY-MM-DD}` | counter | 24h | Daily message count |
| `composio:{chat_id}` | `{entityId}` | 1h | Composio entity mapping |

### No changes to existing tables

Deployments, bot_pool, subscriptions — untouched. Existing users unaffected.

## Pairing Flow

```
Web (after Stripe payment)              Telegram
──────────────────────────              ────────
1. Checkout completes (Stripe webhook)
2. API generates pairing token:
   Redis SET pairing_token:{random32} {userId} EX 600
3. Dashboard shows deep link:
   t.me/startclaw_ai_bot?start=auth_{token}
                                        4. User clicks link
                                        5. Telegram sends /start auth_{token}
                                        6. ZeroClaw receives via polling
7. ZeroClaw intercepts /start auth_*:
   Redis GET+DEL pairing_token:{token}
   - exists? not expired?
   - Redis SET allowed:{chat_id} 1
   - Redis SET pairing:{chat_id} {userId, composioEntityId}
8. API notified via HTTP callback (POST /api/shared-bot/paired):
   - Create telegram_pairing row (PostgreSQL)
9. ZeroClaw replies in Telegram:
   "You're all set! Just type anything to get started."
```

**Re-pairing:** If user already paired, update existing row + refresh Redis.
**Subscription expires:** Stripe webhook → `DEL allowed:{chat_id}` → ZeroClaw rejects next message.

## Message Flow (Every Message)

```
User types in Telegram
  → ZeroClaw receives via long polling (getUpdates)
  → is_user_allowed() at telegram.rs:772
    → Redis EXISTS allowed:{chat_id}  (< 1ms)
    → If absent → reply "Subscribe at startclaw.ai"
    → If present → continue
  → conversation_history_key() → "telegram_{chat_id}_{sender}"
  → Load history from SQLite session backend (per-sender)
  → Agent::turn() with task-local SENDER_CONTEXT set
  → Tool calls execute with sender scoping:
      Memory: namespaced by sender_id
      Files: scoped to workspace/users/{chat_id}/
      Composio: entity from Redis composio:{chat_id}
  → ZeroClaw replies directly to Telegram via Bot API
```

## ZeroClaw Patches (Rust)

### Patch 1: Redis auth check

**File:** `src/channels/telegram.rs`, function `is_user_allowed()` (line 772)

Add Redis fallback after local allowlist check. When `allowed_users` is empty (no wildcard), query Redis for `allowed:{identity}`. Cache result in-memory with short TTL to avoid Redis round-trip on every message.

**Dependency:** Add `redis = { version = "0.25", features = ["aio", "tokio-comp", "connection-manager"] }` to `Cargo.toml`.

**Config:** New `[external_auth]` section in `src/config/schema.rs`:
```toml
[external_auth]
redis_url = "redis://redis:6379"
cache_ttl_secs = 3600
```

### Patch 2: Sender context via task-local

**File:** `src/agent/loop_.rs` (pattern already used for cost tracking at line 50-52)

```rust
tokio::task_local! {
    pub(crate) static SENDER_CONTEXT: Option<SenderContext>;
}

pub struct SenderContext {
    pub sender_id: String,
    pub composio_entity_id: Option<String>,
}
```

Set in `src/channels/mod.rs` before `agent.turn()`. All tools read from this task-local.

### Patch 3: Memory namespace by sender

**File:** `src/channels/mod.rs`, memory.store() calls (~line 1500)

Memory system already supports namespaces (`recall_namespaced()`, `store_with_metadata()` in `src/memory/traits.rs`). Pass `sender_id` from `SENDER_CONTEXT` as namespace instead of `"default"`.

SQLite backend already has namespace column + index (`src/memory/sqlite.rs`, line 214).

### Patch 4: File path scoping by sender

**File:** `src/tools/file_write.rs`, `execute()` function (line 103)

Read `SENDER_CONTEXT` from task-local. Prepend `users/{sender_id}/` to the resolved workspace path:
```
/zeroclaw-data/workspace/users/{chat_id}/myfile.txt
```

Same change in `src/tools/file_read.rs` to ensure users can only read their own files.

### Patch 5: /start auth pairing handler

**File:** `src/channels/telegram.rs`, in `parse_update_message()` (line ~1419)

Before the normal message flow, intercept `/start auth_{token}` messages:

```rust
if text.starts_with("/start auth_") {
    let token = text.strip_prefix("/start auth_").unwrap().trim();
    // Redis GET+DEL pairing_token:{token}
    // If valid: SET allowed:{chat_id}, SET pairing:{chat_id} {userId}
    // HTTP POST to API /api/shared-bot/paired {userId, chatId} (async, non-blocking)
    // Reply: welcome message
    // Return None (don't process as normal message)
}
```

This replaces the webhook-based pairing. ZeroClaw handles it natively during polling.

### What does NOT need patching

- **Session isolation** — already works via composite key `{channel}_{chat_id}_{sender}`
- **Conversation history** — SQLite/JSONL backend already per-sender
- **Telegram response routing** — ZeroClaw replies natively, no gateway proxy needed
- **Concurrency** — `Arc<Mutex<>>` guards already handle multiple users

## Infrastructure

### New Docker services

```yaml
redis:
  image: redis:7-alpine
  restart: always
  command: redis-server --appendonly yes
  volumes:
    - redis-data:/data
  networks:
    - zeroclaw-internal

shared-bot:
  image: zeroclaw:shared
  restart: always
  environment:
    - ZEROCLAW_WORKSPACE=/zeroclaw-data/workspace
    - ZEROCLAW_ALLOW_PUBLIC_BIND=true
  volumes:
    - shared-bot-data:/zeroclaw-data
    - screenshots:/zeroclaw-data/workspace/screenshots
  networks:
    - zeroclaw-internal
  depends_on:
    - redis
  deploy:
    resources:
      limits:
        memory: 512M
        cpus: "1.0"
```

### Shared bot config (`config.toml`)

Generated once by API, written to `shared-bot-data/.zeroclaw/config.toml`:

```toml
[channels.telegram]
bot_token = "SHARED_BOT_TOKEN"
allowed_users = []  # Empty — Redis controls access

[external_auth]
redis_url = "redis://redis:6379"
cache_ttl_secs = 3600

[model]
provider = "anthropic"
model = "claude-haiku-4-5-20251001"
temperature = 0.3

[observability]
metrics = true
runtime_trace = true
max_trace_entries = 5000
```

### Resource sizing

- **Shared bot container:** 512MB RAM, 1.0 CPU (serves all new users)
- **Redis:** 64MB RAM (key-value store, minimal data)
- **Scale path:** If shared bot hits limits, run multiple replicas behind a load balancer with shared Redis

## API Changes (NestJS)

### New module: `shared-bot`

**`SharedBotController`:**
- `POST /api/shared-bot/paired` — callback from ZeroClaw after successful pairing (creates PostgreSQL row)
- `GET /api/shared-bot/my-link` — returns deep link + pairing status for dashboard
- No Telegram webhook — ZeroClaw handles all Telegram communication via polling

**`SharedBotService`** — manages pairings and Redis:
- `generatePairingToken(userId)` → Redis SET with 10min TTL
- `persistPairing(userId, chatId)` → create telegram_pairing row in PostgreSQL
- `revokePairing(userId)` → DEL allowed from Redis, update DB
- `getDeepLink(userId)` → returns `t.me/startclaw_ai_bot?start=auth_{token}`
- `getPairingStatus(userId)` → check if user has active pairing

### Billing integration

**On Stripe checkout completed (type=shared):**
1. Generate pairing token in Redis
2. Create subscription row linked to user (no deployment)
3. Frontend shows deep link

**On subscription canceled:**
1. Look up `telegram_pairing` for user
2. `DEL allowed:{chat_id}` from Redis
3. Set `telegram_pairing.active = false`
4. Next message → ZeroClaw rejects with subscribe prompt

### Redis client

Add `ioredis` package to API. Create `RedisService` in common module, inject into SharedBotService and BillingService.

## Frontend Changes

### Activate page (`/activate`)

Unchanged — still shows "$15/mo" button. Stripe checkout metadata changes from `type: 'pool'` to `type: 'shared'`.

### Checkout success

Replace `PoolCheckoutSuccess` component with `SharedBotActivation`:
- Polls `GET /api/shared-bot/my-link` every 3 seconds
- Shows deep link: "Open your bot in Telegram" with `t.me/startclaw_ai_bot?start=auth_{token}`
- Once paired (API returns `paired: true`), shows "You're connected! Open Telegram to chat."

## Existing System — Zero Changes

| Component | Impact |
|-----------|--------|
| Individual bot containers (`bot_{id}`) | Continue running |
| Bot pool (`bot_pool` table) | Deprecated but not removed |
| Deployments table | No schema changes |
| Advanced setup flow (`/onboard`) | Still creates individual containers |
| Docker service | Unchanged |
| Playwright sidecar | Shared (already on zeroclaw-internal network) |

## Cache Invalidation

| Event | Redis action |
|-------|-------------|
| User pairs | `SET allowed:{chat_id}`, `SET pairing:{chat_id}` |
| Subscription canceled | `DEL allowed:{chat_id}`, `DEL pairing:{chat_id}` |
| Subscription renewed | `SET allowed:{chat_id}` |
| User unpairs manually | `DEL allowed:{chat_id}`, `DEL pairing:{chat_id}` |
| Cache miss on `pairing:{chat_id}` | Fetch from PostgreSQL, repopulate with 1h TTL |
| Cache miss on `sub:{user_id}` | Fetch from Stripe/PostgreSQL, repopulate with 5min TTL |

## Usage Tracking

- `INCR usage:{user_id}:{YYYY-MM-DD}` on every message (done by ZeroClaw or API)
- Cron job every 5 minutes: flush Redis counters to PostgreSQL `usage` table
- Dashboard reads from PostgreSQL for analytics
- Rate limit: `INCR ratelimit:{chat_id}` with 60s TTL, reject if > 10

## Migration from Pool Bots

Pool bots (`startclaw_p3v8_bot`, `startclaw_w6n1_bot`, `startclaw_m9f4_bot`) are deprecated once the shared bot is live. Steps:

1. Deploy shared bot system
2. New users go through shared bot flow
3. Pool bots remain in DB but no new reservations
4. Eventually retire pool bots via `status = 'RETIRED'`

No data migration needed — pool and shared bot are independent systems.
