# Duluan Backend

Alert engine untuk pasar Indonesia — IDX (saham), crypto, forex, dan berita.

**Stack:** Node.js + TypeScript + Express + SQLite (Prisma)

## Quick Start

```bash
npm install
cp .env.example .env    # lalu edit .env
npx prisma generate
npx prisma db push
npm run dev
```

Server berjalan di `http://localhost:3000`.

## Setup

### 1. Environment Variables

Salin `.env.example` ke `.env` dan isi:

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Ya | `file:./prisma/duluan.db` | SQLite database path |
| `SLACK_WEBHOOK_URL` | Untuk notifikasi | — | Slack incoming webhook URL |
| `EXCHANGERATE_API_KEY` | Optional | — | Kunci API ExchangeRate-API (free: https://app.exchangerate-api.com/sign-up) |
| `PORT` | Tidak | `3000` | Port server |

### 2. Database

```bash
npx prisma db push    # sync schema → SQLite
npx prisma studio     # GUI explorer (opsional)
```

### 3. Slack Webhook

1. Buka https://api.slack.com/apps → Create New App → Incoming Webhooks
2. Aktifkan dan copy Webhook URL
3. Paste ke `.env` → `SLACK_WEBHOOK_URL`

## API Reference

### Health Check

```
GET /api/health
→ { "status": "ok", "timestamp": "..." }
```

### Alert Rules

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/rules` | List semua aturan |
| `GET` | `/api/rules/:id` | Detail aturan |
| `POST` | `/api/rules` | Buat aturan baru |
| `PUT` | `/api/rules/:id` | Update aturan |
| `DELETE` | `/api/rules/:id` | Hapus aturan |
| `GET` | `/api/rules/:id/logs` | Log untuk aturan tertentu |

#### POST /api/rules — Request Body

```json
{
  "name": "BBCA Naik 5%",
  "assetClass": "IDX",
  "symbol": "BBCA",
  "alertType": "percentage_change",
  "config": {
    "symbol": "BBCA",
    "operator": "above",
    "value": 5
  },
  "cooldownMin": 30,
  "enabled": true
}
```

**Alert Types & Config:**

| Type | Config Shape | Keterangan |
|---|---|---|
| `price_threshold` | `{ "symbol?": "...", "operator": "above"|"below", "value": 10000 }` | Harga di atas/bawah threshold |
| `percentage_change` | `{ "symbol?": "...", "operator": "above"|"below", "value": 5 }` | Perubahan persentase |
| `volume_spike` | `{ "symbol?": "...", "multiplier": 3 }` | Lonjakan volume (N× baseline) |
| `news_keyword` | `{ "keywords": ["suku bunga", "BI"] }` | Pencocokan kata kunci di judul berita |

**Asset Classes:** `IDX`, `CRYPTO`, `FOREX`, `NEWS`

### Alert Logs

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/logs?page=1&limit=20` | Riwayat alert (paginated) |
| `DELETE` | `/api/logs` | Hapus semua log |

### Dashboard Stats

```
GET /api/stats
→ {
    "totalRules": 5,
    "enabledRules": 4,
    "totalLogs": 143,
    "deliveredLogs": 140,
    "deliveryRate": "97.9%",
    "rulesByClass": { "IDX": 2, "CRYPTO": 1, "FOREX": 1, "NEWS": 1 },
    "recentAlerts": [...]
  }
```

## Architecture

```
src/
├── index.ts              # Entry point: Express + scheduler
├── lib/
│   └── prisma.ts         # Shared PrismaClient singleton
├── plugins/
│   ├── types.ts          # DataSourcePlugin interface
│   ├── idx.ts            # IDX (Yahoo Finance .JK)
│   ├── crypto.ts         # Crypto (CoinGecko)
│   ├── forex.ts          # Forex (ExchangeRate-API / open.er-api.com)
│   └── news.ts           # News (CNBC Indonesia RSS)
├── engine/
│   └── alertEngine.ts    # 4 evaluators + cooldown + dedup
├── scheduler/
│   └── index.ts          # setInterval poller + log/notify pipeline
├── notify/
│   └── slack.ts          # Slack Block Kit webhook
└── routes/
    ├── rules.ts          # Alert rule CRUD
    ├── logs.ts           # Alert log history
    └── stats.ts          # Dashboard statistics
```

## Data Sources

| Plugin | Source | Rate Limit |
|---|---|---|
| IDX | Yahoo Finance (free, `.JK` suffix) | ~60 req/hr per IP |
| Crypto | CoinGecko (free tier) | 10-30 req/min |
| Forex | ExchangeRate-API (free) / open.er-api.com (fallback) | 1500 req/mo / unlimited |
| News | CNBC Indonesia RSS | Tidak ada |

## Deploy

### Single VPS (contoh dengan PM2)

```bash
npm install -g pm2
npm run build
pm2 start dist/index.js --name duluan
pm2 save
pm2 startup
```

### Render / Railway

- Build command: `npm install && npx prisma generate && npm run build`
- Start command: `npm start`
- Add env vars di dashboard
- Volume mount untuk `prisma/duluan.db` (SQLite file)

## License

MIT
