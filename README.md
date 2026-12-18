# StartClaw

One-click AI chat bots for Telegram, Discord, WhatsApp and Slack. Pick a model, connect a channel, and the bot runs in its own container.

## What it does

- **Five model providers:** Claude, GPT, Gemini, DeepSeek and MiniMax (Moonshot also supported). Anthropic is called directly so prompt caching works, and OpenRouter is the fallback for the rest.
- **Container per user:** each bot runs the open-source ZeroClaw agent runtime in its own Docker container, with its own memory, cron jobs and files. The runtime fork with per-sender isolation patches is not included in this repo.
- **Tools:** Composio for third-party actions, a Playwright sidecar for sites without an API, Groq Whisper for voice messages.
- **Billing and usage:** Stripe subscriptions and per-model usage metering that counts cached tokens.
- A shared Telegram bot pool, a playground, templates and skills, and a trend pipeline (GitHub, arXiv, Hugging Face, HN, Reddit, Product Hunt) feeding a Telegram digest.

## Stack

pnpm + Turborepo monorepo. `services/api`: NestJS 11, Prisma, PostgreSQL 16, Redis, Stripe. `apps/web`: React 19, Vite, React Router 7, Tailwind, shadcn/ui. `services/playwright-sidecar`, `services/trend-pipeline`.

## Run it

Needs Node 20+, pnpm 9 and Docker.

```bash
pnpm install
cp .env.example .env    # add your own API keys
docker compose up -d    # Postgres and Redis
pnpm dev
pnpm test
```

## Status

Built February to May 2026. Not running as a service now. Published as a code sample.
