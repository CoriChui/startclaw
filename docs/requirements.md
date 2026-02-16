# Requirements Traceability Matrix

## Coverage Summary

| Domain | Roadmap (docx) | Tech Decisions (notes) | Total | Covered | Uncovered | Superseded |
| --- | --- | --- | --- | --- | --- | --- |
| Infrastructure | 11 | 6 | 17 | 13 | 4 | 0 |
| Deployments | 9 | 0 | 9 | 9 | 0 | 0 |
| API | 3 | 6 | 9 | 8 | 0 | 1 |
| Auth | 2 | 0 | 2 | 2 | 0 | 0 |
| Frontend | 7 | 3 | 10 | 10 | 0 | 0 |
| Billing | 7 | 1 | 8 | 8 | 0 | 0 |
| Database | 1 | 2 | 3 | 2 | 0 | 1 |
| Security | 1 | 2 | 3 | 3 | 0 | 0 |
| Testing | 0 | 1 | 1 | 0 | 1 | 0 |
| Legal | 1 | 0 | 1 | 0 | 1 | 0 |
| Project | 1 | 0 | 1 | 0 | 1 | 0 |
| **Total** | **43** | **21** | **64** | **55** | **7** | **2** |

> 2 requirements from Roadmap were superseded by more precise versions from Tech Decisions. They are marked as "Superseded" in the tables below.
>
> 7 uncovered requirements are informational, operational, or deferred constraints (scaling, observability, TOS, testing, GitLab, email, budget).

### Coverage by Feature

```mermaid
pie title Requirement Coverage by Feature
    "01 Foundation" : 15
    "02 Auth" : 3
    "03 Billing" : 9
    "04 Deploy" : 10
    "05 Frontend" : 10
    "06 Docker" : 8
    "Uncovered" : 7
    "Superseded" : 2
```

| Feature | Requirements | Domains |
| --- | --- | --- |
| 01 Foundation | 15 | API, Infrastructure, Database |
| 02 Auth | 3 | Auth, Security |
| 03 Billing | 9 | Billing |
| 04 Deploy | 10 | Deployments, Security |
| 05 Frontend | 10 | Frontend |
| 06 Docker | 8 | Infrastructure, Security |
| Uncovered | 7 | Testing, Legal, Project, Infrastructure |
| Superseded | 2 | API, Database |

### Coverage Flow

```mermaid
graph LR
    subgraph Sources
        D[Roadmap<br/>43 reqs]
        N[Tech Decisions<br/>21 reqs]
    end

    subgraph Resolution
        S[Superseded: 2]
        A[Active: 62]
    end

    subgraph Coverage
        C[Covered: 55]
        U[Uncovered: 7]
    end

    D --> S
    D --> A
    N --> A
    A --> C
    A --> U

    style S fill:#991b1b,stroke:#fca5a5,color:#fca5a5
    style C fill:#065f46,stroke:#6ee7b7,color:#6ee7b7
    style U fill:#92400e,stroke:#fcd34d,color:#fcd34d
```

---

## Roadmap Requirements (43 total: 41 active, 2 superseded)

### Source: roadmap-40h.md — Phase 1: Infrastructure

| ID | Requirement | Domain | Feature | Status |
| --- | --- | --- | --- | --- |
| REQ-001 | Platform runs on a single DigitalOcean Droplet ($24/mo): Ubuntu 24.04, 2 vCPU, 4GB RAM, 80GB SSD | Infrastructure | 01 | Covered |
| REQ-002 | Platform services (API + Nginx + Postgres) run via Docker Compose | Infrastructure | 01 | Covered |
| REQ-003 | User bots run as individual Docker containers via docker run -d --restart=always | Deployments | 04 | Covered |
| REQ-004 | Single shared Docker image with OpenClaw baked in; user config injected as env vars at runtime | Deployments | 04 | Covered |
| REQ-005 | Container resource limits: --memory=256m --cpus=0.25 per user bot | Deployments | 04 | Covered |
| REQ-006 | Firewall: allow ports 80, 443, and 22 (admin IP only) via DO Cloud Firewall | Infrastructure | 06 | Covered |
| REQ-007 | Platform secrets stored in .env loaded by Docker Compose; user API keys stored encrypted in Postgres | Infrastructure | 06 | Covered |
| REQ-008 | PostgreSQL 16 via Docker Compose on same Droplet, volume-mounted for persistence | Infrastructure | 01 | Covered |
| REQ-009 | MVP database schema: 4 tables — users, deployments, api_keys, subscriptions | Database | — | **Superseded** → notes/REQ-003 |
| REQ-010 | Scale trigger: resize Droplet at 80% CPU or 50+ bots; add second Droplet at 100+ bots | Infrastructure | — | Uncovered (operational) |

### Source: roadmap-40h.md — Phase 2: Backend API & Authentication

| ID | Requirement | Domain | Feature | Status |
| --- | --- | --- | --- | --- |
| REQ-011 | REST API with 7 endpoints: POST /auth/google, POST /deploy, GET /deployments, DELETE /deployments/:id, GET /status/:id, POST /stripe/checkout, POST /stripe/webhook | API | — | **Superseded** → notes/REQ-001 |
| REQ-012 | Authentication via Google OAuth using google-auth-library + @react-oauth/google | Auth | 02 | ✅ Implemented |
| REQ-013 | Single JWT with 7-day expiry for session management (stateless, no Redis) | Auth | 02 | ✅ Implemented |
| REQ-014 | Rate limiting via express-rate-limit (in-memory, no Redis) | API | — | Uncovered (infra concern) |
| REQ-015 | Model registry: hardcoded JSON config array of 3 models | API | — | Uncovered (minor config) |

### Source: roadmap-40h.md — Phase 3: Bot Deployment Engine

| ID | Requirement | Domain | Feature | Status |
| --- | --- | --- | --- | --- |
| REQ-016 | 3-step deploy pipeline: (1) docker run with env vars, (2) register Telegram webhook, (3) save deployment record to Postgres | Deployments | 04 | Covered |
| REQ-017 | Config injection via env vars only: MODEL, TELEGRAM_TOKEN, SYSTEM_PROMPT passed to docker run | Deployments | 04 | Covered |
| REQ-018 | User creates Telegram bot via @BotFather, pastes token in deploy form | Deployments | 04 | Covered |
| REQ-019 | Rollback: if container fails, docker rm -f; if webhook fails, remove container and return error | Deployments | 04 | Covered |
| REQ-020 | Auto-restart via docker run --restart=always flag | Deployments | 04 | Covered |
| REQ-021 | Deployment removal: docker rm -f + delete Telegram webhook | Deployments | 04 | Covered |

### Source: roadmap-40h.md — Phase 4: Frontend & Landing Page

| ID | Requirement | Domain | Feature | Status |
| --- | --- | --- | --- | --- |
| REQ-022 | Landing page: single page with 4 sections — Hero with deploy form, comparison table, pricing cards (Stripe-linked), footer | Frontend | 05 | Covered |
| REQ-023 | Frontend built with Next.js + shadcn/ui, dark theme | Frontend | 05 | Covered |
| REQ-024 | Dashboard: deployment list with status badge, model name, restart and delete buttons; polling for status updates | Frontend | 05 | Covered |
| REQ-025 | Dashboard must show subscription status badge (Free/Pro) and Manage Subscription link to Stripe Customer Portal | Frontend | 05 | Covered |
| REQ-026 | Pricing page: 2-3 tiers with feature comparison, each card links to Stripe Checkout | Frontend | 05 | Covered |
| REQ-027 | SEO: OG tags + Twitter cards via Next.js metadata API | Frontend | 05 | Covered |
| REQ-028 | Landing page must be responsive (Tailwind); dashboard is desktop-first | Frontend | 05 | Covered |

### Source: roadmap-40h.md — Phase 5: Stripe Integration

| ID | Requirement | Domain | Feature | Status |
| --- | --- | --- | --- | --- |
| REQ-029 | Stripe Checkout (hosted): redirect user to Stripe-hosted payment page via stripe.checkout.sessions.create() | Billing | 03 | Covered |
| REQ-030 | 3 pricing tiers: Free, Pro $19/mo, Enterprise $49/mo (Products + Prices created in Stripe Dashboard) | Billing | 03 | Covered |
| REQ-031 | Stripe webhook endpoint listens for checkout.session.completed, customer.subscription.updated, customer.subscription.deleted | Billing | 03 | Covered |
| REQ-032 | On payment success: update user's subscription status in Postgres and unlock deployment limits | Billing | 03 | Covered |
| REQ-033 | Stripe Customer Portal: users manage own subscription, payment method, invoices via portal session redirect | Billing | 03 | Covered |
| REQ-034 | Plan enforcement middleware: Free = 1 bot, Pro = 5 bots, Enterprise = 20 bots | Billing | 03 | Covered |
| REQ-035 | Webhook signature verification via stripe.webhooks.constructEvent() | Billing | 03 | Covered |

### Source: roadmap-40h.md — Phase 6: Testing, Hardening & Launch

| ID | Requirement | Domain | Feature | Status |
| --- | --- | --- | --- | --- |
| REQ-036 | Security checklist: Helmet.js, CORS, parameterized queries, rate limiting on auth | Security | 06 | Covered |
| REQ-037 | Observability: DO free monitoring + BetterUptime (free) + Sentry (free) for error tracking | Infrastructure | — | Uncovered (post-deploy) |
| REQ-038 | Backups: DO Droplet backups ($4.80/mo) + pg_dump cron to DO Spaces ($5/mo) | Infrastructure | 06 | Covered |
| REQ-039 | DNS: startclaw.ai A record to Droplet IP; SSL via Nginx + Let's Encrypt (certbot) | Infrastructure | 06 | Covered |
| REQ-040 | TOS and Privacy Policy generated via Termly.io, required before accepting payments | Legal | — | Uncovered (manual) |
| REQ-041 | Architecture: Frontend on Vercel (startclaw.ai), API on DO Droplet (api.startclaw.ai) behind Nginx | Infrastructure | 06 | Covered |
| REQ-042 | Monthly infrastructure cost target: ~$29/mo at launch ($24 Droplet + $5 backups/spaces) | Infrastructure | — | Uncovered (constraint) |
| REQ-043 | Total development budget: 40 hours across 6 phases | Project | — | Uncovered (constraint) |

---

## Tech Decision Requirements (21 total: 21 active)

### Source: tech-decisions.md

| ID | Requirement | Domain | Feature | Status |
| --- | --- | --- | --- | --- |
| REQ-001 | Backend must use NestJS 11 framework instead of plain Express | API | 01 | Covered |
| REQ-002 | Project must use pnpm workspaces monorepo structure with services/*, apps/*, packages/* | Infrastructure | 01 | Covered |
| REQ-003 | Database ORM must be Prisma with schema as single source of truth | Database | 01 | Covered |
| REQ-004 | Monorepo packages: services/api (port 3000), apps/web (port 3001), packages/shared | Infrastructure | 01 | Covered |
| REQ-005 | API must use Global ValidationPipe with whitelist, forbidNonWhitelisted, transform, forbidUnknownValues | API | 01 | Covered |
| REQ-006 | DTOs must use class-validator + class-transformer + @nestjs/swagger decorators | API | 01 | Covered |
| REQ-007 | Swagger docs at /api/docs in dev, disabled in prod | API | 01 | Covered |
| REQ-008 | API response format: { data, meta: { pagination: { total, offset, limit } } } | API | 01 | Covered |
| REQ-009 | API error format: { errors: [{ code, message, field? }] } with domain-prefixed codes (DOMAIN.ERROR_NAME) | API | 01 | Covered |
| REQ-010 | DB naming: snake_case via Prisma @@map / @map; UUIDs for IDs; TIMESTAMPTZ (UTC) for timestamps | Database | 01 | Covered |
| REQ-011 | Frontend state: TanStack Query (server) + React Context (client); forms: react-hook-form + Zod resolver | Frontend | 05 | Covered |
| REQ-012 | Security: Helmet, express-rate-limit (in-memory), Stripe webhook signature verification, CORS startclaw.ai only | Security | 02, 03 | Covered |
| REQ-013 | User API keys must be encrypted in Postgres, never stored in plaintext | Security | 04 | Covered |
| REQ-014 | Shared contracts via Zod schemas in packages/shared for API contracts and env variables | Infrastructure | 01 | Covered |
| REQ-015 | Testing: Jest + ts-jest (backend), Vitest + Testing Library (frontend), Supertest + real DB (integration) | Testing | — | Uncovered (cross-cutting) |
| REQ-016 | Google Analytics GA4 tag G-CMBEFV9ZW3 must be included on all pages via root layout | Frontend | 05 | Covered |
| REQ-017 | Meta Pixel ID 1644404593234503 must be included on all pages via root layout with PageView tracking | Frontend | 05 | Covered |
| REQ-018 | Source control uses GitLab (private repository) | Infrastructure | — | Uncovered (infra setup) |
| REQ-019 | Stripe starts in Sandbox mode; products/subscriptions migrate to production when ready | Billing | 03 | Covered |
| REQ-020 | Domain startclaw.ai is on DigitalOcean Networking panel; server provisioned on request | Infrastructure | 06 | Covered |
| REQ-021 | Email igor@startclaw.ai (Google Workspace) available for transactional emails if needed | Infrastructure | — | Uncovered (informational) |

---

## Resolved Conflicts

### 1. Backend Framework

- **Roadmap (docx/REQ-011):** Plain Express with 7 REST endpoints
- **Tech Decisions (notes/REQ-001):** NestJS 11 framework
- **Resolution:** Accepted notes/REQ-001 — NestJS provides structure, validation, Swagger, and guards out of the box

### 2. Project Structure

- **Roadmap (docx/REQ-002):** Docker Compose, flat project implied
- **Tech Decisions (notes/REQ-002):** pnpm workspaces monorepo with services/*, apps/*, packages/*
- **Resolution:** Accepted notes/REQ-002 — monorepo enables shared types and coordinated builds

### 3. Database Layer

- **Roadmap (docx/REQ-009):** 4 tables with implied raw SQL / simple queries
- **Tech Decisions (notes/REQ-003):** Prisma ORM as single source of truth
- **Resolution:** Accepted notes/REQ-003 — Prisma provides type safety, migrations, and query builder

---

## Uncovered Requirements

```mermaid
graph TD
    subgraph Uncovered[7 Uncovered Requirements]
        U1[docx/REQ-010<br/>Scaling trigger]
        U2[docx/REQ-014<br/>Rate limiting]
        U3[docx/REQ-015<br/>Model registry]
        U4[docx/REQ-037<br/>Observability]
        U5[docx/REQ-040<br/>TOS / Privacy]
        U6[docx/REQ-042<br/>Cost target]
        U7[docx/REQ-043<br/>40-hour budget]
    end

    subgraph Notes[Also Uncovered from Notes]
        N1[notes/REQ-015<br/>Testing setup]
        N2[notes/REQ-018<br/>GitLab repo]
        N3[notes/REQ-021<br/>Email]
    end

    U1 --> OP[Operational<br/>Post-deploy]
    U2 --> F06[Addressed in 06-docker<br/>security checklist]
    U3 --> MINOR[Minor config<br/>handled in 04-deploy]
    U4 --> OP
    U5 --> MANUAL[Manual task<br/>Termly.io]
    U6 --> CONST[Project constraint<br/>no feature needed]
    U7 --> CONST

    N1 --> CROSS[Cross-cutting<br/>each feature adds tests]
    N2 --> INFRA[Infrastructure setup<br/>not a feature]
    N3 --> INFO[Informational<br/>available if needed]

    style OP fill:#92400e,stroke:#fcd34d,color:#fcd34d
    style MINOR fill:#065f46,stroke:#6ee7b7,color:#6ee7b7
    style MANUAL fill:#92400e,stroke:#fcd34d,color:#fcd34d
    style CONST fill:#1e293b,stroke:#94a3b8,color:#94a3b8
    style CROSS fill:#065f46,stroke:#6ee7b7,color:#6ee7b7
    style INFRA fill:#1e293b,stroke:#94a3b8,color:#94a3b8
    style INFO fill:#1e293b,stroke:#94a3b8,color:#94a3b8
```

| ID | Requirement | Reason Not Covered |
| --- | --- | --- |
| docx/REQ-010 | Scaling trigger (resize at 80% CPU / 50+ bots) | Operational — post-deploy monitoring |
| docx/REQ-014 | Rate limiting (express-rate-limit) | Implicitly covered in 06-docker security checklist |
| docx/REQ-015 | Model registry (hardcoded JSON config) | Minor config — handled within 04-deploy |
| docx/REQ-037 | Observability (DO monitoring, BetterUptime, Sentry) | Operational — post-deploy setup |
| docx/REQ-040 | TOS and Privacy Policy (Termly.io) | Manual task, no code needed |
| docx/REQ-042 | Monthly cost target ~$29/mo | Project constraint, no feature needed |
| docx/REQ-043 | 40-hour development budget | Project constraint, no feature needed |
| notes/REQ-015 | Testing setup (Jest, Vitest, Supertest) | Cross-cutting — each feature adds its own tests |
| notes/REQ-018 | GitLab as source control | Infrastructure setup, not a code feature |
| notes/REQ-021 | Email igor@startclaw.ai available | Informational, available if needed |

---

## Feature ← Requirement Mapping

```mermaid
graph LR
    subgraph F01[01 Foundation]
        direction TB
        F01a[docx: 001, 002, 008]
        F01b[notes: 001-010, 014]
    end

    subgraph F02[02 Auth]
        direction TB
        F02a[docx: 012, 013]
        F02b[notes: 012]
    end

    subgraph F03[03 Billing]
        direction TB
        F03a[docx: 029-035]
        F03b[notes: 012, 019]
    end

    subgraph F04[04 Deploy]
        direction TB
        F04a[docx: 003-005, 016-021]
        F04b[notes: 013]
    end

    subgraph F05[05 Frontend]
        direction TB
        F05a[docx: 022-028]
        F05b[notes: 011, 016, 017]
    end

    subgraph F06[06 Docker]
        direction TB
        F06a[docx: 006, 007, 036,<br/>038, 039, 041]
        F06b[notes: 020]
    end

    F01 --> F02
    F01 --> F06
    F02 --> F03
    F02 --> F04
    F03 --> F05
    F04 --> F05
```
