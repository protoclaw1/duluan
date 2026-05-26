# Duluan Backend Implementation Plan v2

> Re-evaluated: 2026-05-26 — greenfield, no shared GeckoDive infra.

---

## 0. Stack Decision

### Verdict: Node.js/TypeScript + SQLite + in-process scheduler

| Layer | Choice | Why |
|-------|--------|-----|
| Runtime | Node.js + TypeScript | Satria knows it from GeckoDive |
| Framework | Express | Simpler, familiar |
| Database | SQLite via Prisma | Zero infra, zero cost |
| Queue/Scheduler | In-process `setInterval` loop | Single-user doesn't need distributed queue |
| Delivery | Slack Webhook (raw `fetch`) | No SDK dependency needed |

---

## 1. Database Schema

```prisma
// prisma/schema.prisma
datasource db {
  provider = "sqlite"
  url      = "file:./duluan.db"
}

generator client {
  provider = "prisma-client-js"
}

model AlertRule {
  id           String   @id @default(cuid())
  name         String
  assetClass   String   // IDX, CRYPTO, FOREX, NEWS
  symbol       String?  // null for NEWS
  alertType    String   // PRICE_THRESHOLD, PERCENTAGE_CHANGE, VOLUME_SPIKE, NEWS_KEYWORD
  config       String   // JSON blob
  enabled      Boolean  @default(true)
  cooldownMin  Int      @default(15)
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  logs         AlertLog[]

  @@index([assetClass])
  @@index([enabled])
}

model AlertLog {
  id           String   @id @default(cuid())
  ruleId       String
  rule         AlertRule @relation(fields: [ruleId], references: [id])
  triggeredAt  DateTime @default(now())
  message      String
  dataSnapshot String?  // JSON
  delivered    Boolean  @default(false)

  @@index([ruleId, triggeredAt])
}

model DataCache {
  id        String   @id @default(cuid())
  cacheKey  String   @unique
  data      String   // JSON blob
  updatedAt DateTime @default(now())

  @@index([cacheKey])
}
```

## 2. Plugin Architecture

```typescript
// src/plugins/types.ts
export interface DataPoint {
  symbol: string;
  assetClass: 'IDX' | 'CRYPTO' | 'FOREX' | 'NEWS';
  price?: number;
  volume?: number;
  changePercent?: number;
  headline?: string;
  timestamp: Date;
}

export interface DataSourcePlugin {
  readonly name: string;
  readonly assetClass: string;
  readonly pollIntervalMs: number;
  fetch(): Promise<DataPoint[]>;
  normalize(raw: unknown): DataPoint[];
}
```

| Plugin | assetClass | Interval | Source |
|--------|-----------|----------|--------|
| IDXPlugin | IDX | 60s | IDX public data or free API |
| CryptoPlugin | CRYPTO | 30s | Binance public API |
| ForexPlugin | FOREX | 900s | ExchangeRate-API free tier |
| NewsPlugin | NEWS | 300s | Indonesian news RSS/API |

## 3. Alert Engine

4 evaluator types (pure functions):
- **price_threshold**: symbol >= or <= value
- **percentage_change**: % change between current and cached
- **volume_spike**: volume vs cached average
- **news_keyword**: keyword match in headline

Dedup: check AlertLog for same rule within cooldownMin window

## 4. Notification Dispatch

Slack Block Kit via raw `fetch()` to SLACK_WEBHOOK_URL

## 5. REST API

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/rules | List all rules |
| GET | /api/rules/:id | Get one rule |
| POST | /api/rules | Create rule |
| PUT | /api/rules/:id | Update rule |
| DELETE | /api/rules/:id | Delete rule |
| GET | /api/rules/:id/logs | Alert history |
| GET | /api/health | Health check |

## 6. Project Structure

```
duluan-backend/
├── prisma/
│   └── schema.prisma
├── src/
│   ├── index.ts
│   ├── lib/
│   │   └── prisma.ts
│   ├── plugins/
│   │   ├── types.ts
│   │   ├── idx.ts
│   │   ├── crypto.ts
│   │   ├── forex.ts
│   │   └── news.ts
│   ├── engine/
│   │   ├── evaluators.ts
│   │   ├── dedup.ts
│   │   └── poller.ts
│   ├── dispatch/
│   │   └── slack.ts
│   └── routes/
│       └── rules.ts
├── .env.example
├── package.json
├── tsconfig.json
└── README.md
```

## 7. Environment Variables

```
DATABASE_URL="file:./prisma/duluan.db"
SLACK_WEBHOOK_URL="https://hooks.slack.com/services/..."
EXCHANGERATE_API_KEY=***
PORT=3000
```

## 8. Build Phases

1. Scaffold + DB + IDX Plugin
2. Remaining plugins + evaluators
3. Alert engine + Slack dispatch
4. Polish + deploy
