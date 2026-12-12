# NewsLens REST API Documentation

All endpoints are hosted under `/api/*` and keep API keys strictly server-side.

## Health & Stock Master
- `GET /api/health` — Returns service health, active stock master count, live ingested article count, and whether `GEMINI_API_KEY` is configured.
- `GET /api/stocks?q=&exchange=ALL&sector=ALL&limit=120` — Dynamic search across all active NSE & BSE equities by ticker, company name, ISIN, BSE code, or alias.
- `POST /api/stocks/import` — Imports NSE `EQUITY_L.csv` or custom CSV equity rows (`{ csvText }`) into the dynamic stock master.

## Market Intelligence & Root Cause Analysis
- `GET /api/market/overview?mode=demo|public_live|private_local&dailyThreshold=2.0&suddenThreshold=1.0` — Returns market indices, top gainers/losers, stocks in focus, sector heatmap, and full equity scanner rows.
- `GET /api/market/stock/:ticker?mode=...&dailyThreshold=...&suddenThreshold=...` — Returns OHLCV bars, quote metadata, movement onset detection, NewsLens assessment, ranked news feed, and multi-factor root cause breakdown.

## Private Local Research Mode
- `POST /api/private/ohlcv` — Stores personal-use CSV OHLCV bars (`{ ticker, csvText, sourceLabel }`) up to 250 bars per ticker for Private Local Mode analysis.

## AI Summarization (Cached + Deterministic Fallback)
- `POST /api/ai/summarize` — Accepts `{ article }`. Checks server cache first; calls Gemini Free Tier (`gemini-4-hydrogen`) only for unique material events (`isMaterialEvent === true`). Falls back gracefully to deterministic rule-based summaries when unconfigured or rate-limited (`429` / `RESOURCE_EXHAUSTED`).

## Automated Pipeline & Telemetry
- `GET /api/pipeline/health` — Returns GDELT, permitted RSS, Stock Master, and Gemini quota/cache metrics.
- `POST /api/pipeline/ingest` — Triggers GDELT DOC 2.0 + permitted RSS headline collection, entity mapping, deduplication, and sentiment/catalyst classification. Supports `X-Cron-Secret` header for GitHub Actions.
- `GET /api/analytics` & `POST /api/analytics` — Logs and retrieves product analytics events (`widget_impression`, `widget_open`, `news_click`, `chart_interaction`, `watchlist_catalyst_click`, `feedback_submit`).
- `POST /api/feedback` — Records user helpfulness ratings on individual catalyst explanations.

## Optional Account & Watchlist Sync
- `POST /api/auth/register` — Creates user account with `scrypt` salted password hash and returns HMAC bearer token.
- `POST /api/auth/login` — Authenticates user and returns bearer token + synced watchlist.
- `GET /api/auth/me` — Returns authenticated user profile.
- `PUT /api/user/watchlist` — Persists authenticated user's watchlist server-side.
