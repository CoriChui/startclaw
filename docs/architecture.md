# Architecture

## Overview

StartClaw.ai is an AI bot deployment platform. Users sign in with Google, subscribe via Stripe, and deploy Telegram bots powered by Claude/GPT/Gemini in one click.

## System Diagram

```mermaid
graph TB
    subgraph Vercel
        FE[Next.js Frontend<br/>startclaw.ai]
    end

    subgraph DO[DigitalOcean Droplet]
        NG[Nginx<br/>SSL termination]
        API[NestJS API<br/>port 3000]
        PG[(PostgreSQL 16<br/>startclaw_db)]

        subgraph Bots[User Bot Containers]
            B1[bot_user1<br/>Claude]
            B2[bot_user2<br/>GPT]
            B3[bot_user3<br/>Gemini]
        end
    end

    STRIPE[Stripe API]
    TG[Telegram API]
    GOOGLE[Google OAuth]

    FE -->|HTTPS| NG
    NG --> API
    API --> PG
    API --> STRIPE
    API -->|dockerode| Bots
    API -->|webhook registration| TG
    TG -->|webhook calls| Bots
    FE -->|OAuth redirect| GOOGLE
    GOOGLE -->|callback| FE
```

## Monorepo Structure

```
start-claw-ai/
  services/
    api/                  NestJS 11 backend (port 3000)
      src/
        auth/             Google OAuth + JWT
          strategies/     JWT strategy for Passport
          guards/         JWT auth guard
          decorators/     @CurrentUser decorator
          dto/            Auth DTOs (GoogleAuthDto, AuthResponseDto)
        users/            User management
          users.service   Create/find users
        deployments/      Bot deployment engine
        billing/          Stripe integration
        docker/           Docker container management
        telegram/         Telegram webhook management
      prisma/
        schema.prisma     Database schema
  apps/
    web/                  Next.js frontend (port 3001)
      src/
        app/              Pages (landing, pricing, dashboard)
        components/       UI components (shadcn/ui)
        lib/              API client, utils
  packages/
    shared/               Shared types & Zod contracts
  docs/                   Documentation
  infra/                  Nginx, Dockerfiles
  docker-compose.yml      Dev environment (Postgres + Nginx)
  pnpm-workspace.yaml     Workspace config
  tsconfig.base.json      Shared TypeScript config
```

## Tech Stack

| Layer    | Technology                                    |
| -------- | --------------------------------------------- |
| Frontend | Next.js + Tailwind + shadcn/ui (dark theme)   |
| Backend  | NestJS 11 + Prisma + PostgreSQL 16            |
| Auth     | Google OAuth (google-auth-library + @react-oauth/google) + JWT (@nestjs/jwt + passport-jwt) |
| Payments | Stripe Checkout + Webhooks + Customer Portal   |
| Bots     | Docker containers (shared image, env var config)|
| Infra    | DO Droplet + Docker Compose + Nginx + SSL      |
| Monorepo | pnpm workspaces                                |

## Deployment Architecture

### Frontend (Vercel)
- startclaw.ai domain
- Next.js with SSR/SSG
- Automatic deployments from main branch

### Backend (DigitalOcean Droplet)
- api.startclaw.ai domain
- Ubuntu 24.04, 2 vCPU, 4GB RAM, 80GB SSD ($24/mo)
- Docker Compose orchestrates: NestJS API + Postgres 16 + Nginx
- Nginx handles SSL termination via Let's Encrypt (certbot)

### User Bot Containers
- Plain Docker (not Compose) — created/destroyed dynamically via API
- One shared base image with OpenClaw baked in
- Config injected as env vars: MODEL, TELEGRAM_TOKEN, SYSTEM_PROMPT
- Resource limits: --memory=256m --cpus=0.25 per container
- Auto-restart: --restart=always

### Scaling Strategy

```mermaid
graph LR
    A[1 Droplet<br/>2vCPU/4GB<br/>$24/mo] -->|80% CPU or 50+ bots| B[1 Droplet<br/>4vCPU/8GB<br/>$48/mo]
    B -->|100+ bots| C[2 Droplets<br/>load balanced]
```

## Security

- DO Cloud Firewall: ports 80, 443, 22 (admin IP only)
- Helmet.js for HTTP security headers
- CORS: startclaw.ai origin only
- Rate limiting: express-rate-limit (in-memory)
- User API keys encrypted in Postgres (AES-256)
- Stripe webhook signature verification
- JWT for stateless sessions (7-day expiry)
- Parameterized queries via Prisma (SQL injection safe)

## API Design

- Prefix: `/api`
- Auth: JWT Bearer token
- Response format: `{ data, meta: { pagination } }`
- Error format: `{ errors: [{ code, message, field? }] }`
- Error codes: domain-prefixed (e.g., `AUTH.INVALID_TOKEN`)
- Swagger docs: /api/docs (dev only)
- Health check: GET /api/health (returns uptime, Postgres status, memory usage)

### Auth Endpoints

- `POST /api/auth/google` - Sign in with Google OAuth token
  - Request: `{ credential: string }` (Google OAuth credential)
  - Response: `{ accessToken: string, user: { id, email, name, avatarUrl, plan } }`
  - Creates user on first sign-in
- `GET /api/auth/me` - Get current authenticated user
  - Requires: Authorization header with JWT
  - Response: `{ id, email, name, avatarUrl, plan, createdAt }`

## Key Flows

### Bot Deployment

```mermaid
sequenceDiagram
    actor User
    participant FE as Frontend
    participant API as NestJS API
    participant Docker
    participant TG as Telegram API
    participant DB as PostgreSQL

    User->>FE: Fill deploy form<br/>(token, model, prompt)
    FE->>API: POST /api/deployments
    API->>DB: Check subscription limits

    alt Limit exceeded
        API-->>FE: 403 BILLING.LIMIT_EXCEEDED
    end

    API->>Docker: docker run -d<br/>--memory=256m --cpus=0.25<br/>-e MODEL -e TELEGRAM_TOKEN -e SYSTEM_PROMPT
    Docker-->>API: container_id

    API->>TG: setWebhook(url, token)
    TG-->>API: ok

    API->>DB: INSERT deployment<br/>(status: RUNNING)
    API-->>FE: 201 { data: deployment }

    Note over API,Docker: On failure: rollback

    rect rgb(255, 230, 230)
        API->>Docker: docker rm -f container
        API->>TG: deleteWebhook(token)
        API-->>FE: 500 error
    end
```

### Stripe Subscription

```mermaid
sequenceDiagram
    actor User
    participant FE as Frontend
    participant API as NestJS API
    participant Stripe
    participant DB as PostgreSQL

    User->>FE: Click pricing tier
    FE->>API: POST /api/billing/checkout
    API->>Stripe: checkout.sessions.create()
    Stripe-->>API: session.url
    API-->>FE: redirect URL
    FE->>Stripe: Redirect to Checkout

    User->>Stripe: Complete payment
    Stripe->>API: webhook: checkout.session.completed
    API->>API: Verify signature
    API->>DB: Update subscription status
    API->>DB: Update user plan

    Stripe-->>User: Redirect to success page

    Note over User,Stripe: Manage subscription
    User->>FE: Click "Manage Subscription"
    FE->>API: POST /api/billing/portal
    API->>Stripe: billingPortal.sessions.create()
    Stripe-->>API: portal.url
    FE->>Stripe: Redirect to Portal
```

### Authentication

```mermaid
sequenceDiagram
    actor User
    participant FE as Frontend
    participant Google
    participant API as NestJS API
    participant DB as PostgreSQL

    User->>FE: Click "Sign in with Google"
    FE->>Google: OAuth redirect (react-oauth/google)
    User->>Google: Authorize
    Google-->>FE: Auth credential token
    FE->>API: POST /api/auth/google
    API->>Google: Verify token (google-auth-library)
    Google-->>API: User profile

    alt New user
        API->>DB: INSERT user (email, name, avatar_url, google_id)
    end

    API->>API: Sign JWT (7-day expiry, @nestjs/jwt)
    API-->>FE: { accessToken, user }
    FE->>FE: Store JWT in localStorage

    Note over FE,API: Protected requests
    FE->>API: GET /api/auth/me<br/>Authorization: Bearer {token}
    API->>API: Validate JWT (@nestjs/passport)
    API->>DB: Find user by ID
    API-->>FE: { user }
```

## Analytics & Tracking

- Google Analytics GA4: tag `G-CMBEFV9ZW3` on all pages (root layout)
- Meta Pixel: ID `1644404593234503` on all pages (root layout, PageView tracking)
