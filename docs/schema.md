# Database Schema

PostgreSQL 16 via Docker Compose. Prisma ORM.

## Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ deployments : "has many"
    users ||--o{ api_keys : "has many"
    users ||--o| subscriptions : "has one"

    users {
        uuid id PK
        varchar email UK
        varchar name
        text avatar_url
        varchar google_id UK
        enum plan "FREE | PRO | ENTERPRISE"
        varchar stripe_customer_id
        timestamptz created_at
        timestamptz updated_at
    }

    deployments {
        uuid id PK
        uuid user_id FK
        varchar container_id
        varchar bot_name
        text telegram_token "encrypted"
        varchar model
        text system_prompt
        enum status "RUNNING | STOPPED | FAILED"
        text webhook_url
        timestamptz created_at
        timestamptz updated_at
    }

    api_keys {
        uuid id PK
        uuid user_id FK
        varchar provider "anthropic | openai | google"
        text encrypted_key "AES-256"
        varchar label
        timestamptz created_at
        timestamptz updated_at
    }

    subscriptions {
        uuid id PK
        uuid user_id FK
        varchar stripe_subscription_id
        varchar stripe_price_id
        varchar status "active | canceled | past_due"
        timestamptz current_period_start
        timestamptz current_period_end
        timestamptz created_at
        timestamptz updated_at
    }
```

## Tables

### users

| Column              | Type         | Notes                              |
| ------------------- | ------------ | ---------------------------------- |
| id                  | UUID (PK)    | v4, auto-generated                 |
| email               | VARCHAR(255) | unique, not null                   |
| name                | VARCHAR(255) | nullable                           |
| avatar_url          | TEXT         | nullable, from Google profile      |
| google_id           | VARCHAR(255) | unique, not null, from Google OAuth|
| plan                | ENUM         | FREE, PRO, ENTERPRISE (default FREE)|
| stripe_customer_id  | VARCHAR(255) | nullable, set on first checkout    |
| created_at          | TIMESTAMPTZ  | not null, default now()            |
| updated_at          | TIMESTAMPTZ  | not null, auto-updated             |

**Auth Implementation:** Users are created automatically on first sign-in via Google OAuth. The `google_id` is obtained from Google's token payload and used for uniqueness. JWT tokens (7-day expiry) are issued after successful authentication and contain the user's `id` for session management.

### deployments

| Column           | Type         | Notes                                  |
| ---------------- | ------------ | -------------------------------------- |
| id               | UUID (PK)    | v4, auto-generated                     |
| user_id          | UUID (FK)    | references users.id                    |
| container_id     | VARCHAR(255) | Docker container ID                    |
| bot_name         | VARCHAR(255) | Telegram bot display name              |
| telegram_token   | TEXT         | encrypted, Telegram bot token          |
| model            | VARCHAR(50)  | e.g., claude-opus-4-5, gpt-4o, gemini  |
| system_prompt    | TEXT         | nullable, custom system prompt         |
| status           | ENUM         | RUNNING, STOPPED, FAILED               |
| webhook_url      | TEXT         | nullable, registered Telegram webhook  |
| created_at       | TIMESTAMPTZ  | not null, default now()                |
| updated_at       | TIMESTAMPTZ  | not null, auto-updated                 |

### api_keys

| Column       | Type         | Notes                               |
| ------------ | ------------ | ----------------------------------- |
| id           | UUID (PK)    | v4, auto-generated                  |
| user_id      | UUID (FK)    | references users.id                 |
| provider     | VARCHAR(50)  | anthropic, openai, google           |
| encrypted_key| TEXT         | AES-256 encrypted API key           |
| label        | VARCHAR(255) | nullable, user-friendly name        |
| created_at   | TIMESTAMPTZ  | not null, default now()             |
| updated_at   | TIMESTAMPTZ  | not null, auto-updated              |

### subscriptions

| Column                | Type         | Notes                             |
| --------------------- | ------------ | --------------------------------- |
| id                    | UUID (PK)    | v4, auto-generated                |
| user_id               | UUID (FK)    | references users.id, unique       |
| stripe_subscription_id| VARCHAR(255) | Stripe subscription ID            |
| stripe_price_id       | VARCHAR(255) | Stripe price ID                   |
| status                | VARCHAR(50)  | active, canceled, past_due, etc.  |
| current_period_start  | TIMESTAMPTZ  | billing period start              |
| current_period_end    | TIMESTAMPTZ  | billing period end                |
| created_at            | TIMESTAMPTZ  | not null, default now()           |
| updated_at            | TIMESTAMPTZ  | not null, auto-updated            |

## Indexes

- users: unique on email, unique on google_id
- deployments: index on user_id, index on status
- api_keys: index on user_id
- subscriptions: unique on user_id, unique on stripe_subscription_id

## Naming

- All table names: snake_case (Prisma `@@map`)
- All column names: snake_case (Prisma `@map`)
- Prisma model names: PascalCase (e.g., `User`, `Deployment`)
- IDs: UUID v4
- Timestamps: TIMESTAMPTZ (UTC)

## Enums

```prisma
enum Plan {
  FREE
  PRO
  ENTERPRISE
}

enum DeploymentStatus {
  RUNNING
  STOPPED
  FAILED
}
```

## Deployment Lifecycle

```mermaid
stateDiagram-v2
    [*] --> RUNNING : deploy success
    RUNNING --> STOPPED : user stops / docker stop
    RUNNING --> FAILED : container crash / error
    STOPPED --> RUNNING : user restarts
    STOPPED --> [*] : user deletes
    FAILED --> [*] : user deletes
    FAILED --> RUNNING : user restarts
```

## Subscription Lifecycle

```mermaid
stateDiagram-v2
    [*] --> FREE : sign up (default)
    FREE --> active : checkout.session.completed
    active --> canceled : subscription.deleted
    active --> past_due : payment failed
    past_due --> active : payment retry success
    past_due --> canceled : subscription.deleted
    canceled --> active : new checkout
    canceled --> FREE : grace period ends
```
