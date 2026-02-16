# Roadmap

## Feature Dependencies

```mermaid
graph TD
    F01[01 Foundation<br/>Monorepo & Scaffold]
    F02[02 Auth<br/>Google OAuth + JWT]
    F03[03 Billing<br/>Stripe Integration]
    F04[04 Deploy<br/>Bot Deployment Engine]
    F05[05 Frontend<br/>Landing + Pricing + Dashboard]
    F06[06 Docker<br/>Production Config]

    F01 --> F02
    F01 --> F06
    F02 --> F03
    F02 --> F04
    F03 --> F05
    F04 --> F05

    style F01 fill:#1e293b,stroke:#3b82f6,color:#e2e8f0
    style F02 fill:#1e293b,stroke:#3b82f6,color:#e2e8f0
    style F03 fill:#1e293b,stroke:#3b82f6,color:#e2e8f0
    style F04 fill:#1e293b,stroke:#3b82f6,color:#e2e8f0
    style F05 fill:#1e293b,stroke:#3b82f6,color:#e2e8f0
    style F06 fill:#1e293b,stroke:#3b82f6,color:#e2e8f0
```

## Phase 1: Foundation & Monorepo Setup

- [x] pnpm workspaces monorepo (services/api, apps/web, packages/shared)
- [x] tsconfig.base.json + per-package TypeScript configs
- [x] ESLint + Prettier + lint-staged
- [x] docker-compose.yml (Postgres 16 + Nginx)
- [x] .env.example with all required variables
- [x] Prisma schema: users, deployments, api_keys, subscriptions
- [x] Initial migration + seed script
- [x] NestJS scaffold (app module, config, validation pipe)
- [x] Next.js scaffold (app router, Tailwind, shadcn/ui)
- [x] Shared package with Zod contracts

## Phase 2: Auth

- [x] Google OAuth integration (google-auth-library)
- [x] JWT session management (7-day expiry)
- [x] Auth guard for protected routes (@nestjs/passport + passport-jwt)
- [x] User creation on first login
- [x] Frontend sign-in/sign-out flow (@react-oauth/google + TanStack Query)

## Phase 3: Stripe Billing

- [ ] Stripe Checkout session creation (3 tiers: Free, Pro $19/mo, Enterprise $49/mo)
- [ ] Webhook endpoint: checkout.session.completed, subscription.updated, subscription.deleted
- [ ] Webhook signature verification
- [ ] Subscription status stored in Postgres
- [ ] Customer Portal integration (manage subscription)
- [ ] Plan enforcement middleware (Free=1, Pro=5, Enterprise=20 bots)

## Phase 4: Bot Deployment Engine

- [ ] Docker container management via dockerode (create, start, stop, remove)
- [ ] Deploy endpoint: docker run with env vars (MODEL, TELEGRAM_TOKEN, SYSTEM_PROMPT)
- [ ] Telegram webhook registration via Telegram Bot API
- [ ] Deployment status tracking (RUNNING, STOPPED, FAILED)
- [ ] Delete endpoint: container removal + webhook cleanup
- [ ] Rollback on failure (container cleanup)
- [ ] Resource limits: --memory=256m --cpus=0.25
- [ ] API key encryption for storage

## Phase 5: Frontend

- [ ] Landing page: hero section with deploy CTA
- [ ] Landing page: comparison table (models/features)
- [ ] Landing page: pricing cards linked to Stripe
- [ ] Landing page: footer
- [ ] Pricing page: 3 tiers with feature comparison
- [ ] Dashboard: deployment list (status badge, model, actions)
- [ ] Dashboard: deploy form (bot token, model, system prompt)
- [ ] Dashboard: subscription status + manage subscription link
- [ ] Dark theme (shadcn/ui)
- [ ] SEO: OG tags + Twitter cards
- [ ] GA4 tag (G-CMBEFV9ZW3) on all pages
- [ ] Meta Pixel (1644404593234503) on all pages
- [ ] Responsive landing, desktop-first dashboard

## Phase 6: Docker & Production Config

- [ ] Production Docker Compose (API + Postgres + Nginx)
- [ ] Nginx reverse proxy config + SSL termination
- [ ] Bot base Docker image (OpenClaw + env var entrypoint)
- [ ] Firewall documentation (DO Cloud Firewall rules)
- [ ] Backup strategy (DO Droplet backups + pg_dump cron)
- [ ] Security checklist (Helmet, CORS, rate limiting)

## Execution Order

```mermaid
gantt
    title Feature Execution Plan
    dateFormat X
    axisFormat %s

    section Level 0
    01 Foundation           :f01, 0, 5

    section Level 1 (parallel)
    02 Auth                 :f02, after f01, 4
    06 Docker Config        :f06, after f01, 4

    section Level 2 (parallel)
    03 Billing              :f03, after f02, 5
    04 Deploy Engine        :f04, after f02, 5

    section Level 3
    05 Frontend             :f05, after f03, 6
```

## Deferred (Post-MVP)

- Redis cache (sessions, rate limiting)
- WebSocket for real-time deployment status
- Health check endpoints per bot
- Cost tracking per user (token metering)
- Trial period (7-day Pro trial)
- Usage-based billing (Stripe Usage Records)
- Mobile-optimized dashboard
- Live server counter
- Centralized logging (Loki)
- Load testing at 50+ bots
- Automated E2E tests

## Cost at Launch

| Item                | Monthly |
| ------------------- | ------- |
| DO Droplet (2vCPU)  | $24     |
| DO Backups          | $4.80   |
| DO Spaces (DB dump) | $5      |
| **Total fixed**     | **~$29**|
| Stripe fees         | 2.9% + 30c/txn |
