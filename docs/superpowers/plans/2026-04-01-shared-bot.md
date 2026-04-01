# Shared Telegram Bot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Single shared Telegram bot (`@startclaw_ai_bot`) serving all new subscribers with per-user isolation, replacing the 1-container-per-user pool bot system.

**Architecture:** ZeroClaw handles Telegram natively (polling). Redis gates auth per-message. NestJS API manages pairings and billing. ZeroClaw patched for Redis auth, sender-scoped memory/files, and `/start auth_` pairing.

**Tech Stack:** Rust (ZeroClaw patches), NestJS + Prisma + ioredis (API), React + TanStack Query (frontend), Redis 7, Docker Compose

**Spec:** `docs/superpowers/specs/2026-04-01-shared-bot-design.md`

---

## File Map

### New files
| File | Purpose |
|------|---------|
| `services/api/src/common/redis.service.ts` | Shared Redis client (ioredis) |
| `services/api/src/common/redis.module.ts` | Redis NestJS module |
| `services/api/src/modules/shared-bot/shared-bot.module.ts` | Module registration |
| `services/api/src/modules/shared-bot/shared-bot.service.ts` | Pairing tokens, Redis allowlist, deep links |
| `services/api/src/modules/shared-bot/shared-bot.controller.ts` | `/api/shared-bot/*` endpoints |
| `services/api/prisma/migrations/0017_add_telegram_pairings/migration.sql` | New table |
| `apps/web/src/components/dashboard/shared-bot-activation.tsx` | Post-checkout deep link polling |

### Modified files
| File | Change |
|------|--------|
| `docker-compose.yml` | Add `redis` + `shared-bot` services |
| `services/api/prisma/schema.prisma` | Add `TelegramPairing` model |
| `services/api/src/app.module.ts` | Import `RedisModule`, `SharedBotModule` |
| `services/api/src/config/configuration.ts` | Add `redisUrl`, `sharedBotToken`, `sharedBotUsername` |
| `services/api/src/billing/billing.service.ts` | Handle `type=shared` checkout + cancellation revoke |
| `apps/web/src/pages/activate.tsx` | Change checkout `type` from `pool` to `shared` |
| `apps/web/src/pages/dashboard.tsx` | Use `SharedBotActivation` instead of `PoolCheckoutSuccess` |
| `apps/web/src/lib/api-client.ts` | Add `sharedBotApi` namespace |
| `zeroclaw/Cargo.toml` | Add `redis` crate |
| `zeroclaw/src/config/schema.rs` | Add `ExternalAuthConfig` struct |
| `zeroclaw/src/channels/telegram.rs` | Redis auth check, `/start auth_` handler |
| `zeroclaw/src/agent/loop_.rs` | Add `SENDER_CONTEXT` task-local |
| `zeroclaw/src/channels/mod.rs` | Set sender context, namespace memory |
| `zeroclaw/src/tools/file_write.rs` | Scope paths by sender |
| `zeroclaw/src/tools/file_read.rs` | Scope paths by sender |
| `zeroclaw/src/tools/memory_store.rs` | Pass namespace |

---

## Task 1: Add Redis to Docker Compose

**Files:**
- Modify: `docker-compose.yml`

- [ ] **Step 1: Add redis service to docker-compose.yml**

Open `docker-compose.yml` and add the `redis` service after the existing `searxng` service:

```yaml
  redis:
    image: redis:7-alpine
    restart: always
    command: redis-server --appendonly yes --maxmemory 64mb --maxmemory-policy allkeys-lru
    volumes:
      - redis-data:/data
    networks:
      - zeroclaw-internal
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 3s
      retries: 3
```

Add `redis-data` to the `volumes:` section at the bottom of the file:

```yaml
volumes:
  # ... existing volumes
  redis-data:
```

- [ ] **Step 2: Start Redis locally and verify**

Run: `docker compose up -d redis`
Expected: Redis container starts successfully.

Run: `docker compose exec redis redis-cli ping`
Expected: `PONG`

- [ ] **Step 3: Commit**

```bash
git add docker-compose.yml
git commit -m "infra: add Redis service to docker-compose"
```

---

## Task 2: Prisma Migration — telegram_pairings Table

**Files:**
- Modify: `services/api/prisma/schema.prisma`
- Create: `services/api/prisma/migrations/0017_add_telegram_pairings/migration.sql`

- [ ] **Step 1: Add TelegramPairing model to Prisma schema**

Open `services/api/prisma/schema.prisma` and add after the `BotPoolEntry` model:

```prisma
model TelegramPairing {
  id       String   @id @default(dbgenerated("gen_random_uuid()"))
  userId   String   @map("user_id")
  chatId   String   @unique @map("chat_id")
  pairedAt DateTime @default(now()) @map("paired_at") @db.Timestamptz
  active   Boolean  @default(true)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId], map: "idx_telegram_pairings_user_id")
  @@map("telegram_pairings")
}
```

Also add the reverse relation to the `User` model:

```prisma
model User {
  // ... existing fields
  telegramPairings TelegramPairing[]
}
```

- [ ] **Step 2: Generate migration**

Run: `cd services/api && pnpm exec prisma migrate dev --name add_telegram_pairings`
Expected: Migration created at `prisma/migrations/0017_add_telegram_pairings/migration.sql`

- [ ] **Step 3: Verify migration SQL**

Read the generated migration file. It should contain:

```sql
CREATE TABLE "telegram_pairings" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "user_id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "paired_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "telegram_pairings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "telegram_pairings_chat_id_key" ON "telegram_pairings"("chat_id");
CREATE INDEX "idx_telegram_pairings_user_id" ON "telegram_pairings"("user_id");
ALTER TABLE "telegram_pairings" ADD CONSTRAINT "telegram_pairings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

- [ ] **Step 4: Generate Prisma client**

Run: `pnpm --filter @startclaw/api exec prisma generate`
Expected: Prisma client generated with `TelegramPairing` type available.

- [ ] **Step 5: Commit**

```bash
git add services/api/prisma/
git commit -m "feat: add telegram_pairings migration"
```

---

## Task 3: Redis Service (NestJS)

**Files:**
- Create: `services/api/src/common/redis.service.ts`
- Create: `services/api/src/common/redis.module.ts`
- Modify: `services/api/src/config/configuration.ts`
- Modify: `services/api/src/app.module.ts`

- [ ] **Step 1: Add ioredis dependency**

Run: `pnpm --filter @startclaw/api add ioredis`
Run: `pnpm --filter @startclaw/api add -D @types/ioredis` (if types are separate; ioredis ships its own types, so skip if so)

- [ ] **Step 2: Add redisUrl to configuration**

Open `services/api/src/config/configuration.ts`. Add to the `AppConfig` interface:

```typescript
redisUrl: string;
sharedBotToken: string;
sharedBotUsername: string;
```

Add to the `configuration()` factory return object:

```typescript
redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
sharedBotToken: process.env.SHARED_BOT_TOKEN || '',
sharedBotUsername: process.env.SHARED_BOT_USERNAME || '',
```

- [ ] **Step 3: Add env vars to .env.example**

Add to `services/api/.env.example`:

```
REDIS_URL=redis://localhost:6379
SHARED_BOT_TOKEN=
SHARED_BOT_USERNAME=
```

Also add to env schema at `packages/shared/src/schemas/env.ts` if it validates API env vars:

```typescript
REDIS_URL: z.string().url().optional(),
SHARED_BOT_TOKEN: z.string().optional(),
SHARED_BOT_USERNAME: z.string().optional(),
```

- [ ] **Step 4: Create RedisService**

Create `services/api/src/common/redis.service.ts`:

```typescript
import { Injectable, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { AppConfig } from '../config/configuration.js';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    const url = this.configService.get('redisUrl', { infer: true });
    this.client = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 3 });
    this.client.on('error', (err) => this.logger.warn(`Redis error: ${err.message}`));
    void this.client.connect().catch((err) => {
      this.logger.warn(`Redis connect failed: ${err.message} — shared bot features disabled`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit().catch(() => {});
  }

  get raw(): Redis {
    return this.client;
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      await this.client.set(key, value, 'EX', ttlSeconds);
    } else {
      await this.client.set(key, value);
    }
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async exists(key: string): Promise<boolean> {
    return (await this.client.exists(key)) === 1;
  }

  async incr(key: string, ttlSeconds?: number): Promise<number> {
    const val = await this.client.incr(key);
    if (ttlSeconds && val === 1) {
      await this.client.expire(key, ttlSeconds);
    }
    return val;
  }

  /** Atomic GET + DEL (for one-time tokens). */
  async getdel(key: string): Promise<string | null> {
    return this.client.getdel(key);
  }
}
```

- [ ] **Step 5: Create RedisModule**

Create `services/api/src/common/redis.module.ts`:

```typescript
import { Global, Module } from '@nestjs/common';
import { RedisService } from './redis.service.js';

@Global()
@Module({
  providers: [RedisService],
  exports: [RedisService],
})
export class RedisModule {}
```

- [ ] **Step 6: Register in AppModule**

Open `services/api/src/app.module.ts`. Add import:

```typescript
import { RedisModule } from './common/redis.module.js';
```

Add `RedisModule` to the `imports` array (after `PrismaModule`).

- [ ] **Step 7: Verify compilation**

Run: `pnpm --filter @startclaw/api exec tsc --noEmit`
Expected: No errors.

- [ ] **Step 8: Commit**

```bash
git add services/api/src/common/redis.service.ts services/api/src/common/redis.module.ts \
  services/api/src/config/configuration.ts services/api/src/app.module.ts \
  services/api/.env.example services/api/package.json pnpm-lock.yaml
git commit -m "feat: add Redis service with ioredis"
```

---

## Task 4: SharedBot Module — Service + Controller

**Files:**
- Create: `services/api/src/modules/shared-bot/shared-bot.service.ts`
- Create: `services/api/src/modules/shared-bot/shared-bot.controller.ts`
- Create: `services/api/src/modules/shared-bot/shared-bot.module.ts`
- Modify: `services/api/src/app.module.ts`

- [ ] **Step 1: Create SharedBotService**

Create `services/api/src/modules/shared-bot/shared-bot.service.ts`:

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service.js';
import { RedisService } from '../../common/redis.service.js';
import type { AppConfig } from '../../config/configuration.js';

const PAIRING_TOKEN_TTL = 600; // 10 minutes

@Injectable()
export class SharedBotService {
  private readonly logger = new Logger(SharedBotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  private get botUsername(): string {
    return this.configService.get('sharedBotUsername', { infer: true });
  }

  /** Generate a one-time pairing token stored in Redis. */
  async generatePairingToken(userId: string): Promise<string> {
    const token = randomBytes(16).toString('hex');
    await this.redis.set(`pairing_token:${token}`, userId, PAIRING_TOKEN_TTL);
    this.logger.log(`Pairing token generated for user ${userId}`);
    return token;
  }

  /** Get deep link for a user. Generates token if needed. */
  async getDeepLink(userId: string): Promise<{ deepLink: string; token: string }> {
    const token = await this.generatePairingToken(userId);
    return {
      deepLink: `https://t.me/${this.botUsername}?start=auth_${token}`,
      token,
    };
  }

  /** Get pairing status for a user. */
  async getPairingStatus(userId: string): Promise<{
    paired: boolean;
    chatId: string | null;
  }> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    return {
      paired: !!pairing,
      chatId: pairing?.chatId ?? null,
    };
  }

  /**
   * Persist pairing from ZeroClaw callback.
   * Called when ZeroClaw validates /start auth_{token} and creates the Redis allowlist entry.
   */
  async persistPairing(userId: string, chatId: string): Promise<void> {
    await this.prisma.telegramPairing.upsert({
      where: { chatId },
      create: { userId, chatId },
      update: { userId, active: true, pairedAt: new Date() },
    });
    this.logger.log(`Pairing persisted: user ${userId} → chat ${chatId}`);
  }

  /**
   * Revoke pairing — called on subscription cancellation.
   * Removes Redis allowlist entry so ZeroClaw rejects next message.
   */
  async revokePairing(userId: string): Promise<void> {
    const pairing = await this.prisma.telegramPairing.findFirst({
      where: { userId, active: true },
    });
    if (!pairing) return;

    await this.redis.del(`allowed:${pairing.chatId}`);
    await this.redis.del(`pairing:${pairing.chatId}`);
    await this.prisma.telegramPairing.update({
      where: { id: pairing.id },
      data: { active: false },
    });
    this.logger.log(`Pairing revoked for user ${userId} (chat ${pairing.chatId})`);
  }
}
```

- [ ] **Step 2: Create SharedBotController**

Create `services/api/src/modules/shared-bot/shared-bot.controller.ts`:

```typescript
import {
  Controller,
  Get,
  Post,
  Body,
  HttpCode,
  UseGuards,
  Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { SharedBotService } from './shared-bot.service.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import type { User } from '@prisma/client';

@ApiTags('shared-bot')
@Controller('shared-bot')
export class SharedBotController {
  private readonly logger = new Logger(SharedBotController.name);

  constructor(private readonly sharedBotService: SharedBotService) {}

  /** Get deep link and pairing status for the current user. */
  @Get('my-link')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get shared bot deep link and pairing status' })
  @ApiResponse({ status: 200 })
  async getMyLink(@CurrentUser() user: User): Promise<ApiResponseDto<unknown>> {
    const status = await this.sharedBotService.getPairingStatus(user.id);
    if (status.paired) {
      return ApiResponseDto.ok({ paired: true, chatId: status.chatId });
    }
    const link = await this.sharedBotService.getDeepLink(user.id);
    return ApiResponseDto.ok({ paired: false, deepLink: link.deepLink });
  }

  /**
   * Callback from ZeroClaw after successful /start auth pairing.
   * ZeroClaw POSTs here to persist the pairing in PostgreSQL.
   */
  @Post('paired')
  @HttpCode(200)
  @ApiOperation({ summary: 'ZeroClaw pairing callback' })
  @ApiResponse({ status: 200 })
  async onPaired(
    @Body() body: { userId: string; chatId: string },
  ): Promise<{ ok: boolean }> {
    if (!body.userId || !body.chatId) {
      return { ok: false };
    }
    await this.sharedBotService.persistPairing(body.userId, body.chatId);
    return { ok: true };
  }
}
```

- [ ] **Step 3: Create SharedBotModule**

Create `services/api/src/modules/shared-bot/shared-bot.module.ts`:

```typescript
import { Module } from '@nestjs/common';
import { SharedBotService } from './shared-bot.service.js';
import { SharedBotController } from './shared-bot.controller.js';

@Module({
  providers: [SharedBotService],
  controllers: [SharedBotController],
  exports: [SharedBotService],
})
export class SharedBotModule {}
```

- [ ] **Step 4: Register in AppModule**

Open `services/api/src/app.module.ts`. Add import:

```typescript
import { SharedBotModule } from './modules/shared-bot/shared-bot.module.js';
```

Add `SharedBotModule` to the `imports` array.

- [ ] **Step 5: Verify compilation**

Run: `pnpm --filter @startclaw/api exec tsc --noEmit`
Expected: No errors.

- [ ] **Step 6: Commit**

```bash
git add services/api/src/modules/shared-bot/ services/api/src/app.module.ts
git commit -m "feat: add SharedBot module with pairing service and controller"
```

---

## Task 5: Billing Integration — Shared Checkout + Cancellation Revoke

**Files:**
- Modify: `services/api/src/billing/billing.service.ts`

- [ ] **Step 1: Handle type=shared in checkout completed**

Open `services/api/src/billing/billing.service.ts`. Find the section that handles `type === 'pool'` after checkout completion (search for `Pool check`). Add a parallel branch for `type === 'shared'` right after it:

```typescript
// After the existing pool flow block:
if (type === 'shared') {
  this.logger.log(`Shared bot flow: generating pairing token for user ${userId}`);
  try {
    const token = await this.sharedBotService.generatePairingToken(userId);
    this.logger.log(`Shared bot pairing token generated for user ${userId}`);
  } catch (e) {
    this.logger.error(
      `Failed to generate shared bot pairing token: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}
```

Note: Import `SharedBotService` at the top and inject it in the constructor. The billing module already imports `BotPoolService` — follow the same pattern with `forwardRef` if needed.

- [ ] **Step 2: Revoke pairing on subscription cancellation**

In the subscription cancellation handler (search for `Subscription canceled for deployment`), add after the pool bot release logic:

```typescript
// Revoke shared bot pairing if user has one
try {
  await this.sharedBotService.revokePairing(user.id);
} catch (e) {
  this.logger.warn(
    `Failed to revoke shared bot pairing for user ${user.id}: ${e instanceof Error ? e.message : String(e)}`,
  );
}
```

- [ ] **Step 3: Add SharedBotService injection**

Add to billing.service.ts constructor:

```typescript
private readonly sharedBotService: SharedBotService,
```

Add import at top:

```typescript
import { SharedBotService } from '../modules/shared-bot/shared-bot.service.js';
```

Update `billing.module.ts` to import `SharedBotModule` if not already global.

- [ ] **Step 4: Verify compilation**

Run: `pnpm --filter @startclaw/api exec tsc --noEmit`
Expected: No errors.

- [ ] **Step 5: Commit**

```bash
git add services/api/src/billing/
git commit -m "feat: handle type=shared checkout and revoke pairing on cancellation"
```

---

## Task 6: Frontend — Shared Bot Activation Component

**Files:**
- Create: `apps/web/src/components/dashboard/shared-bot-activation.tsx`
- Modify: `apps/web/src/lib/api-client.ts`
- Modify: `apps/web/src/pages/activate.tsx`
- Modify: `apps/web/src/pages/dashboard.tsx`

- [ ] **Step 1: Add sharedBotApi to api-client**

Open `apps/web/src/lib/api-client.ts`. Add after the existing `poolApi` object:

```typescript
export const sharedBotApi = {
  getMyLink: () => apiClient<{ paired: boolean; deepLink?: string; chatId?: string }>('/shared-bot/my-link'),
};
```

- [ ] **Step 2: Create SharedBotActivation component**

Create `apps/web/src/components/dashboard/shared-bot-activation.tsx`:

```tsx
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Loader2, CheckCircle2 } from 'lucide-react';
import { sharedBotApi } from '@/lib/api-client';

export function SharedBotActivation() {
  const { data, isLoading } = useQuery({
    queryKey: ['shared-bot-link'],
    queryFn: () => sharedBotApi.getMyLink(),
    refetchInterval: (query) => (query.state.data?.paired ? false : 3_000),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (data?.paired) {
    return (
      <div className="mx-auto max-w-md p-8 text-center space-y-4">
        <CheckCircle2 className="mx-auto h-12 w-12 text-green-500" />
        <h2 className="text-xl font-semibold">You're connected!</h2>
        <p className="text-muted-foreground">
          Open Telegram and chat with your AI assistant.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md p-8 text-center space-y-6">
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Open your bot in Telegram</h2>
        <p className="text-sm text-muted-foreground">
          Click the link below to connect your AI assistant.
        </p>
      </div>
      {data?.deepLink && (
        <a
          href={data.deepLink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <ExternalLink className="h-4 w-4" />
          Open in Telegram
        </a>
      )}
      <p className="text-xs text-muted-foreground">
        Waiting for you to press Start in Telegram...
      </p>
    </div>
  );
}
```

- [ ] **Step 3: Update activate.tsx checkout type**

Open `apps/web/src/pages/activate.tsx`. Find where `type: 'pool'` is passed to the checkout mutation and change it to `type: 'shared'`:

```typescript
// Before:
type: 'pool',
// After:
type: 'shared',
```

- [ ] **Step 4: Update dashboard.tsx to use SharedBotActivation**

Open `apps/web/src/pages/dashboard.tsx`. Replace the `PoolCheckoutSuccess` import:

```typescript
// Before:
import { PoolCheckoutSuccess } from '@/components/dashboard/pool-activation';
// After:
import { SharedBotActivation } from '@/components/dashboard/shared-bot-activation';
```

Replace usage in the JSX:

```tsx
// Before:
<PoolCheckoutSuccess />
// After:
<SharedBotActivation />
```

- [ ] **Step 5: Verify compilation**

Run: `pnpm --filter @startclaw/web exec tsc --noEmit`
Expected: No errors.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/dashboard/shared-bot-activation.tsx \
  apps/web/src/lib/api-client.ts \
  apps/web/src/pages/activate.tsx \
  apps/web/src/pages/dashboard.tsx
git commit -m "feat: shared bot activation flow in frontend"
```

---

## Task 7: ZeroClaw — Add Redis Dependency + Config

**Files:**
- Modify: `zeroclaw/Cargo.toml`
- Modify: `zeroclaw/src/config/schema.rs`

- [ ] **Step 1: Add redis crate to Cargo.toml**

Open `zeroclaw/Cargo.toml`. Add to `[dependencies]`:

```toml
redis = { version = "0.27", default-features = false, features = ["aio", "tokio-comp", "connection-manager"] }
```

- [ ] **Step 2: Add ExternalAuthConfig to schema.rs**

Open `zeroclaw/src/config/schema.rs`. Add the new struct near other config structs:

```rust
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, Default)]
pub struct ExternalAuthConfig {
    /// Redis URL for external user allowlist.
    #[serde(default)]
    pub redis_url: Option<String>,

    /// Base URL for API callbacks (e.g. pairing persistence).
    #[serde(default)]
    pub api_callback_url: Option<String>,

    /// In-memory cache TTL in seconds for Redis auth results.
    #[serde(default = "default_auth_cache_ttl")]
    pub cache_ttl_secs: u64,

    /// Message shown to unauthenticated users.
    #[serde(default = "default_unauth_message")]
    pub unauthorized_message: String,
}

fn default_auth_cache_ttl() -> u64 {
    300
}

fn default_unauth_message() -> String {
    "To use this bot, subscribe at https://startclaw.ai".to_string()
}
```

Add the field to the main `Config` struct:

```rust
#[serde(default)]
pub external_auth: ExternalAuthConfig,
```

- [ ] **Step 3: Verify compilation**

Run: `cd zeroclaw && cargo check`
Expected: Compiles without errors (may take a while first time for redis crate).

- [ ] **Step 4: Commit**

```bash
git add zeroclaw/Cargo.toml zeroclaw/src/config/schema.rs
git commit -m "feat(zeroclaw): add redis dependency and ExternalAuthConfig"
```

---

## Task 8: ZeroClaw — Redis Auth Check in Telegram Channel

**Files:**
- Modify: `zeroclaw/src/channels/telegram.rs`

- [ ] **Step 1: Add Redis client field to TelegramChannel struct**

Open `zeroclaw/src/channels/telegram.rs`. Add to the struct (around line 340):

```rust
/// Optional Redis connection for external auth checks.
redis_client: Option<redis::aio::ConnectionManager>,
/// In-memory cache of allowed chat IDs (TTL-based).
auth_cache: Arc<std::sync::Mutex<std::collections::HashMap<String, std::time::Instant>>>,
/// Cache TTL for auth results.
auth_cache_ttl: std::time::Duration,
/// Message to send to unauthorized users.
unauthorized_message: String,
/// API callback URL for pairing persistence.
api_callback_url: Option<String>,
```

In the constructor `new()`, initialize these fields:

```rust
redis_client: None,
auth_cache: Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
auth_cache_ttl: std::time::Duration::from_secs(300),
unauthorized_message: "To use this bot, subscribe at https://startclaw.ai".to_string(),
api_callback_url: None,
```

- [ ] **Step 2: Add initialization method for Redis**

Add a method to `impl TelegramChannel`:

```rust
/// Initialize Redis connection for external auth.
pub async fn init_external_auth(&mut self, config: &crate::config::ExternalAuthConfig) {
    if let Some(url) = &config.redis_url {
        match redis::Client::open(url.as_str()) {
            Ok(client) => match redis::aio::ConnectionManager::new(client).await {
                Ok(cm) => {
                    self.redis_client = Some(cm);
                    self.auth_cache_ttl = std::time::Duration::from_secs(config.cache_ttl_secs);
                    self.unauthorized_message = config.unauthorized_message.clone();
                    self.api_callback_url = config.api_callback_url.clone();
                    tracing::info!("Redis external auth initialized");
                }
                Err(e) => tracing::warn!("Failed to connect to Redis for auth: {e}"),
            },
            Err(e) => tracing::warn!("Invalid Redis URL for auth: {e}"),
        }
    }
}
```

- [ ] **Step 3: Replace is_user_allowed with Redis fallback**

Modify the `is_user_allowed` function (line ~772). The function is `fn` (sync), but Redis requires async. Create a new async method and use it:

```rust
/// Check if a user is allowed — local allowlist first, then Redis.
async fn is_user_allowed_async(&self, identity: &str) -> bool {
    let normalized = Self::normalize_identity(identity);

    // 1. Local allowlist (fast path)
    if let Ok(users) = self.allowed_users.read() {
        if users.iter().any(|u| u == "*" || u == &normalized) {
            return true;
        }
    }

    // 2. In-memory cache
    if let Ok(cache) = self.auth_cache.lock() {
        if let Some(cached_at) = cache.get(&normalized) {
            if cached_at.elapsed() < self.auth_cache_ttl {
                return true;
            }
        }
    }

    // 3. Redis check
    if let Some(ref redis) = self.redis_client {
        let mut conn = redis.clone();
        let key = format!("allowed:{}", normalized);
        let result: redis::RedisResult<bool> = redis::cmd("EXISTS")
            .arg(&key)
            .query_async(&mut conn)
            .await;

        if let Ok(true) = result {
            // Cache the result
            if let Ok(mut cache) = self.auth_cache.lock() {
                cache.insert(normalized, std::time::Instant::now());
            }
            return true;
        }
    }

    false
}
```

- [ ] **Step 4: Update parse_update_message to use async auth**

The current `parse_update_message` is sync. We need to make the auth check async. Find the call site in the polling loop (around line 2929-2945) where `parse_update_message` is called, and move the auth check there. Alternatively, split the parsing:

In `parse_update_message` (line ~1431), change the auth check:

```rust
// Replace:
// if !self.is_any_user_allowed(identities.iter().copied()) {
//     return None;
// }
// With: skip auth check here, do it in the caller
```

Then in the polling loop where `parse_update_message` is called, add async auth check after parsing:

```rust
if let Some(msg) = self.parse_update_message(&update) {
    // Async auth check
    let sender_id = &msg.sender;
    if !self.is_user_allowed_async(sender_id).await {
        // Send unauthorized message
        if let Some(chat_id) = update.get("message")
            .and_then(|m| m.get("chat"))
            .and_then(|c| c.get("id"))
            .and_then(|id| id.as_i64())
        {
            let _ = self.send_text_message(&chat_id.to_string(), &self.unauthorized_message, None).await;
        }
        continue;
    }
    // Process message normally...
}
```

- [ ] **Step 5: Verify compilation**

Run: `cd zeroclaw && cargo check`
Expected: Compiles without errors.

- [ ] **Step 6: Commit**

```bash
git add zeroclaw/src/channels/telegram.rs
git commit -m "feat(zeroclaw): Redis auth check for Telegram messages"
```

---

## Task 9: ZeroClaw — /start auth Pairing Handler

**Files:**
- Modify: `zeroclaw/src/channels/telegram.rs`

- [ ] **Step 1: Add /start auth interception in message parsing**

In the polling loop, after `parse_update_message` returns a message but before normal processing, add:

```rust
// Intercept /start auth_{token} for pairing
if msg.content.starts_with("/start auth_") {
    let token = msg.content.strip_prefix("/start auth_").unwrap().trim();
    let chat_id = msg.reply_target.clone();
    self.handle_auth_pairing(token, &chat_id).await;
    continue; // Don't process as normal message
}
```

- [ ] **Step 2: Implement handle_auth_pairing method**

Add to `impl TelegramChannel`:

```rust
/// Handle /start auth_{token} — validate token, set allowlist, notify API.
async fn handle_auth_pairing(&self, token: &str, chat_id: &str) {
    let Some(ref redis) = self.redis_client else {
        let _ = self.send_text_message(chat_id, "Bot is not configured for pairing.", None).await;
        return;
    };

    let mut conn = redis.clone();
    let key = format!("pairing_token:{}", token);

    // Atomic GET + DEL
    let user_id: redis::RedisResult<Option<String>> = redis::cmd("GETDEL")
        .arg(&key)
        .query_async(&mut conn)
        .await;

    match user_id {
        Ok(Some(user_id)) => {
            // Set allowlist entry (permanent — removed on subscription cancel)
            let _: redis::RedisResult<()> = redis::cmd("SET")
                .arg(format!("allowed:{}", chat_id))
                .arg("1")
                .query_async(&mut conn)
                .await;

            // Set pairing context
            let _: redis::RedisResult<()> = redis::cmd("SET")
                .arg(format!("pairing:{}", chat_id))
                .arg(&user_id)
                .arg("EX")
                .arg(3600)
                .query_async(&mut conn)
                .await;

            // Cache locally
            if let Ok(mut cache) = self.auth_cache.lock() {
                cache.insert(chat_id.to_string(), std::time::Instant::now());
            }

            // Notify API (async, non-blocking)
            if let Some(ref api_url) = self.api_callback_url {
                let url = format!("{}/api/shared-bot/paired", api_url);
                let client = self.client.clone();
                let user_id_c = user_id.clone();
                let chat_id_c = chat_id.to_string();
                tokio::spawn(async move {
                    let _ = client
                        .post(&url)
                        .json(&serde_json::json!({ "userId": user_id_c, "chatId": chat_id_c }))
                        .send()
                        .await;
                });
            }

            // Welcome message
            let welcome = "🚀 You're all set!\n\nI'm your personal AI assistant. Here's what I can do:\n\n🌐 Browse the web & research anything\n📧 Connect your apps (Gmail, Slack, etc.)\n🎨 Generate images\n📄 Create documents & presentations\n⏰ Schedule tasks\n\nJust type anything to get started!";
            let _ = self.send_text_message(chat_id, welcome, None).await;

            tracing::info!(user_id = %user_id, chat_id = %chat_id, "Auth pairing successful");
        }
        Ok(None) => {
            let _ = self.send_text_message(
                chat_id,
                "⚠️ This link has expired or was already used. Please go to https://startclaw.ai and try again.",
                None,
            ).await;
        }
        Err(e) => {
            tracing::error!("Redis error during pairing: {e}");
            let _ = self.send_text_message(chat_id, "Something went wrong. Please try again.", None).await;
        }
    }
}
```

- [ ] **Step 3: Verify compilation**

Run: `cd zeroclaw && cargo check`
Expected: Compiles without errors.

- [ ] **Step 4: Commit**

```bash
git add zeroclaw/src/channels/telegram.rs
git commit -m "feat(zeroclaw): /start auth pairing handler with Redis"
```

---

## Task 10: ZeroClaw — Sender Context Task-Local

**Files:**
- Modify: `zeroclaw/src/agent/loop_.rs`
- Modify: `zeroclaw/src/channels/mod.rs`

- [ ] **Step 1: Define SENDER_CONTEXT task-local**

Open `zeroclaw/src/agent/loop_.rs`. After the existing `TOOL_LOOP_COST_TRACKING_CONTEXT` task-local (line ~52), add:

```rust
// ── Sender context for per-user tool scoping ──

/// Context for per-user isolation within the tool call loop.
/// Provides sender identity to tools for namespaced memory/file operations.
#[derive(Clone, Debug)]
pub(crate) struct SenderContext {
    /// Unique sender identifier (e.g. Telegram chat_id).
    pub sender_id: String,
    /// Optional Composio entity ID for per-user integrations.
    pub composio_entity_id: Option<String>,
}

tokio::task_local! {
    pub(crate) static SENDER_CONTEXT: Option<SenderContext>;
}
```

- [ ] **Step 2: Set SENDER_CONTEXT in channels/mod.rs**

Open `zeroclaw/src/channels/mod.rs`. Find where `agent.turn()` (or the equivalent tool loop) is called for channel messages. Wrap it with the sender context scope. The pattern follows the cost tracking context:

```rust
// Before the tool loop / agent turn:
let sender_ctx = Some(crate::agent::loop_::SenderContext {
    sender_id: msg.sender.clone(),
    composio_entity_id: None, // TODO: load from Redis later
});

crate::agent::loop_::SENDER_CONTEXT.scope(sender_ctx, async {
    // existing agent.turn() / tool loop call
}).await;
```

- [ ] **Step 3: Verify compilation**

Run: `cd zeroclaw && cargo check`
Expected: Compiles without errors.

- [ ] **Step 4: Commit**

```bash
git add zeroclaw/src/agent/loop_.rs zeroclaw/src/channels/mod.rs
git commit -m "feat(zeroclaw): sender context task-local for per-user tool scoping"
```

---

## Task 11: ZeroClaw — Memory Namespace by Sender

**Files:**
- Modify: `zeroclaw/src/tools/memory_store.rs`

- [ ] **Step 1: Pass sender namespace to memory.store()**

Open `zeroclaw/src/tools/memory_store.rs`. In the `execute()` function (around line 82), replace the `memory.store()` call:

```rust
// Before:
match self.memory.store(key, content, category, None).await {

// After:
let namespace = crate::agent::loop_::SENDER_CONTEXT
    .try_with(|ctx| ctx.as_ref().map(|c| c.sender_id.clone()))
    .ok()
    .flatten();
match self.memory.store_with_metadata(key, content, category, None, namespace.as_deref(), None).await {
```

- [ ] **Step 2: Apply same pattern to memory recall**

Find `memory_recall.rs` (or wherever `recall` is called). Apply the same namespace filtering:

```rust
let namespace = crate::agent::loop_::SENDER_CONTEXT
    .try_with(|ctx| ctx.as_ref().map(|c| c.sender_id.clone()))
    .ok()
    .flatten();

let results = if let Some(ns) = &namespace {
    self.memory.recall_namespaced(ns, query, limit, session_id, since, until).await?
} else {
    self.memory.recall(query, limit, session_id, since, until).await?
};
```

- [ ] **Step 3: Verify compilation**

Run: `cd zeroclaw && cargo check`
Expected: Compiles without errors.

- [ ] **Step 4: Commit**

```bash
git add zeroclaw/src/tools/
git commit -m "feat(zeroclaw): namespace memory operations by sender"
```

---

## Task 12: ZeroClaw — File Path Scoping by Sender

**Files:**
- Modify: `zeroclaw/src/tools/file_write.rs`
- Modify: `zeroclaw/src/tools/file_read.rs`

- [ ] **Step 1: Scope file_write paths by sender**

Open `zeroclaw/src/tools/file_write.rs`. In the `execute()` function, after extracting the `path` argument but before `self.security.is_path_allowed(path)` (line ~90), add sender scoping:

```rust
// Scope file path to sender's subdirectory if sender context is available
let scoped_path = crate::agent::loop_::SENDER_CONTEXT
    .try_with(|ctx| {
        ctx.as_ref().map(|c| {
            let user_dir = format!("users/{}", c.sender_id);
            if path.starts_with('/') || path.starts_with("users/") {
                path.to_string()
            } else {
                format!("{}/{}", user_dir, path)
            }
        })
    })
    .ok()
    .flatten()
    .unwrap_or_else(|| path.to_string());

let path = &scoped_path;
```

- [ ] **Step 2: Apply same scoping to file_read**

Open `zeroclaw/src/tools/file_read.rs`. Apply the same path scoping logic before the path resolution step.

- [ ] **Step 3: Verify compilation**

Run: `cd zeroclaw && cargo check`
Expected: Compiles without errors.

- [ ] **Step 4: Commit**

```bash
git add zeroclaw/src/tools/file_write.rs zeroclaw/src/tools/file_read.rs
git commit -m "feat(zeroclaw): scope file operations to sender subdirectory"
```

---

## Task 13: Shared Bot Docker Service + Config

**Files:**
- Modify: `docker-compose.yml`
- Modify: `services/api/src/modules/deployments/zeroclaw-config.service.ts`

- [ ] **Step 1: Add shared-bot service to docker-compose.yml**

Open `docker-compose.yml`. Add after the `redis` service:

```yaml
  shared-bot:
    image: zeroclaw:shared
    container_name: shared-bot
    restart: always
    environment:
      - ZEROCLAW_WORKSPACE=/zeroclaw-data/workspace
      - ZEROCLAW_ALLOW_PUBLIC_BIND=true
    volumes:
      - shared-bot-data:/zeroclaw-data
      - ${SCREENSHOTS_PATH:-./data/screenshots}:/zeroclaw-data/workspace/screenshots
    networks:
      - zeroclaw-internal
    depends_on:
      redis:
        condition: service_healthy
    deploy:
      resources:
        limits:
          memory: 512M
          cpus: "1.0"
    profiles:
      - production
      - shared-bot
```

Add `shared-bot-data` to volumes section:

```yaml
volumes:
  # ... existing
  shared-bot-data:
```

- [ ] **Step 2: Add shared bot config generation to zeroclaw-config.service**

Open `services/api/src/modules/deployments/zeroclaw-config.service.ts`. Add a method for generating shared bot config:

```typescript
/** Generate config.toml for the shared bot container. */
buildSharedBotConfig(): string {
  const botToken = this.configService.get('sharedBotToken', { infer: true });
  const redisUrl = this.configService.get('redisUrl', { infer: true });

  const config: Record<string, unknown> = {
    model: {
      provider: 'anthropic',
      model_id: 'claude-haiku-4-5-20251001',
      temperature: 0.3,
      max_tokens: 8192,
    },
    channels: {
      telegram: [{
        bot_token: botToken,
        allowed_users: [], // Redis controls access
        stream_mode: 'edit',
      }],
    },
    external_auth: {
      redis_url: redisUrl,
      api_callback_url: 'http://api:3000',
      cache_ttl_secs: 300,
      unauthorized_message: 'To use this bot, subscribe at https://startclaw.ai',
    },
    gateway: { enabled: false },
    security: { workspace_only: false },
    observability: {
      metrics: true,
      runtime_trace: true,
      max_trace_entries: 5000,
    },
  };

  return toml.stringify(config as toml.JsonMap);
}
```

- [ ] **Step 3: Commit**

```bash
git add docker-compose.yml services/api/src/modules/deployments/zeroclaw-config.service.ts
git commit -m "feat: shared bot Docker service and config generation"
```

---

## Task 14: Build Shared ZeroClaw Image + Integration Test

- [ ] **Step 1: Build the patched ZeroClaw image locally**

```bash
cd zeroclaw && docker build -f Dockerfile.local --target runtime -t zeroclaw:shared .
```

Expected: Image builds successfully with all Rust patches compiled.

- [ ] **Step 2: Start all services**

```bash
docker compose --profile shared-bot up -d redis shared-bot
```

Verify Redis is healthy:
```bash
docker compose exec redis redis-cli ping
```
Expected: `PONG`

- [ ] **Step 3: Manually test the pairing flow**

```bash
# Set a test pairing token in Redis
docker compose exec redis redis-cli SET pairing_token:testtoken123 test-user-id EX 600

# Verify it exists
docker compose exec redis redis-cli GET pairing_token:testtoken123
# Expected: "test-user-id"
```

- [ ] **Step 4: Verify the API endpoints**

Start the API and test:

```bash
# Test my-link endpoint (requires auth — use curl with JWT)
curl -s http://localhost:3000/api/shared-bot/my-link -H "Authorization: Bearer <jwt>"

# Test paired callback
curl -s -X POST http://localhost:3000/api/shared-bot/paired \
  -H "Content-Type: application/json" \
  -d '{"userId":"test-user-id","chatId":"12345"}'
# Expected: {"ok":true}

# Verify pairing in DB
docker exec startclaw-postgres-1 psql -U startclaw -d startclaw_db \
  -c "SELECT * FROM telegram_pairings;"
```

- [ ] **Step 5: Commit any fixes**

```bash
git add -A
git commit -m "test: verify shared bot integration"
```
