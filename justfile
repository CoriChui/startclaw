# StartClaw development commands

# Start everything (Docker services + dev servers)
dev:
    docker compose up -d postgres playwright redis
    pnpm dev &
    @sleep 8
    docker compose up -d --force-recreate shared-bot
    @echo "✅ All services ready"
    wait

# Start only Docker services (PostgreSQL + Playwright sidecar + Redis + Shared bot)
up:
    docker compose up -d postgres playwright redis shared-bot

# Stop Docker services
down:
    docker compose down

# Restart shared bot (after config/env changes)
restart-shared-bot:
    docker compose up -d --force-recreate shared-bot

# Start only dev servers (API + web)
serve:
    pnpm dev

# Start only API dev server
api:
    pnpm --filter @startclaw/api dev

# Start only web dev server
web:
    pnpm --filter @startclaw/web dev

# Run all checks (lint + typecheck + test)
check:
    turbo run lint check-types test

# Typecheck all packages
types:
    turbo run check-types

# Lint all packages
lint:
    turbo run lint

# Run tests
test:
    turbo run test

# Format all files
fmt:
    pnpm format

# Generate Prisma client after schema changes
generate:
    pnpm --filter @startclaw/api exec prisma generate

# Run database migrations (local)
migrate:
    pnpm --filter @startclaw/api exec prisma migrate dev

# Apply migrations (production-style, no prompts)
migrate-deploy:
    pnpm --filter @startclaw/api exec prisma migrate deploy

# Open Prisma Studio (visual DB browser)
studio:
    pnpm --filter @startclaw/api exec prisma studio

# Build all packages
build:
    turbo build

# Stripe webhook listener (run in separate terminal)
stripe:
    stripe listen --forward-to localhost:3000/api/billing/webhook

# Build shared ZeroClaw image locally
build-shared-bot:
    cd zeroclaw && docker build -f Dockerfile.local --target runtime -t zeroclaw:local-dev -t zeroclaw:shared .

# ── Trend Pipeline ────────────────────────────────────────

# Run trend pipeline once (collect + digest preview)
trends:
    cd services/trend-pipeline && npx tsx src/index.ts --once

# Start trend pipeline as Docker service (runs every 6h)
trends-up:
    docker compose --profile trends up -d trend-pipeline

# Stop trend pipeline
trends-down:
    docker compose --profile trends stop trend-pipeline

# Rebuild trend pipeline Docker image
trends-build:
    docker compose --profile trends build trend-pipeline

# View trend pipeline logs
trends-logs:
    docker logs trend-pipeline -f --tail 50

# Run ideas pipeline once (scrape pain posts + score + digest)
ideas:
    cd services/trend-pipeline && npx tsx src/index.ts --ideas-once
