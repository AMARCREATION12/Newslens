# NewsLens — Contextual Stock News Intelligence (₹0 Architecture)

NewsLens helps Indian retail equity traders and researchers understand possible reasons behind NSE & BSE stock price movements without leaving their trading workflow. It provides contextual financial intelligence, strict temporal eligibility checks, and multi-factor root cause analysis—and **never** issues buy, sell, hold, or price prediction recommendations.

---

## 1. Zero-Cost Architecture (Strict ₹0 Budget)

| Layer | Technology | Budget | Role |
| :--- | :--- | :--- | :--- |
| Frontend | React, TypeScript, Tailwind CSS, Lightweight Charts | ₹0 | Mobile-first financial dashboard, interactive charts & clickable markers |
| App / Serverless API | Express (`server.ts`) + Python FastAPI (`backend/`) | ₹0 | API proxy, movement detection, ranking engine, rate limiting, auth |
| Hosting | Vercel Hobby | ₹0 | Frontend & serverless API hosting on free `.vercel.app` subdomain |
| Database & Auth | Supabase Free (`supabase/migrations/001_initial_schema.sql`) | ₹0 | PostgreSQL + Row-Level Security + retention-capped OHLCV storage |
| Scheduled Jobs | GitHub Actions (`.github/workflows/ingest_news.yml`) | ₹0 | Scheduled 30-minute market-hours GDELT + RSS collection & pytest CI |
| News Discovery | GDELT DOC 2.0 API + Permitted Public RSS Feeds | ₹0 | Open metadata discovery & licensed RSS headline links |
| Financial NLP | FinBERT / spaCy rules + deterministic TypeScript/Python rules | ₹0 | Company NER, Jaccard deduplication, sentiment & catalyst classification |
| AI Summaries | Gemini API Free Tier (`gemini-4-hydrogen`) + response cache | ₹0 | One-line summaries for unique material events + deterministic fallback |

---

## 2. Core Intelligence & Ranking Assumptions

### Relevance Score Formula
Every candidate article is scored from `0` to `100` using the weighted linear formula:

```
Relevance Score =
  0.35 × Company Relevance
+ 0.30 × Temporal Relevance
+ 0.20 × Source Credibility
+ 0.15 × Catalyst Significance
```

- **High Relevance**: `80` and above
- **Medium Relevance**: `60` to below `80`
- **Low Relevance**: below `60`

### Price Movement Detection
- **Daily threshold**: `±2.0%` vs previous close (configurable in Alerts & Pipeline settings)
- **Sudden intraday threshold**: `±1.0%` over a rolling 15-minute window (configurable)
- Records the exact **movement onset timestamp** and compares every news timestamp against onset.

### Hard Eligibility & Non-Fabrication Guardrails
1. **Verified Source Requirement**: Unverified sources (e.g., social rumors with credibility `< 55`) are excluded from primary catalyst attribution.
2. **Deduplication**: Near-identical syndicated headlines (`Jaccard >= 0.58`) are clustered, keeping the highest-credibility source.
3. **Temporal Causation Guard**: Articles published **after** movement onset are excluded from being presented as the cause of that earlier movement unless `earlierEvidenceVerified` is true.
4. **Explicit Non-Fabrication**: When no verified pre-onset evidence supports an abnormal move (e.g. `AXISBANK` or `WIPRO` post-onset coverage), NewsLens displays: `"No clear public news catalyst identified."`

---

## 3. Research Modes & Data Licensing Boundaries

NewsLens enforces strict separation between data modes and **never** silently substitutes fictional prices for unavailable real market data:

1. **Demo (Simulated) Mode**: Clearly labeled simulated intraday 5-minute OHLCV data, 4 benchmark indices, and ~55 sample news articles demonstrating all 10 PRD V1.0 scenarios (`TCS`, `RELIANCE`, `INFY`, `HDFCBANK`, `ITC`, `SBIN`, `TATAMOTORS`, `AXISBANK`, `WIPRO`, `NTPC`) across the 100+ stock master.
2. **Public Live Mode**: Queries only open GDELT DOC 2.0 and permitted RSS headline/link metadata. When no licensed public price feed is connected for an equity, price series are explicitly marked **Unavailable**.
3. **Private Local Mode**: Allows researchers to import personal-use authorized OHLCV CSV data locally for private analysis without public redistribution.

---

## 4. Project Structure

```
├── server.ts                          # Express + Vite server, API routes, rate limits, auth
├── server/
│   ├── store.ts                       # Persistent store, scrypt password hashing, HMAC sessions
│   ├── geminiService.ts               # Server-side Gemini free-tier summarizer + cache + fallback
│   └── ingestionService.ts            # GDELT DOC 2.0 + permitted RSS fetcher & SSRF allowlist
├── src/
│   ├── types/newslens.ts              # Shared TypeScript domain contracts
│   ├── data/stockMaster.ts            # 100+ NSE & BSE equity stock master + dynamic CSV support
│   ├── data/demoDataset.ts            # Internally consistent simulated OHLCV & 10 PRD scenarios
│   ├── engines/
│   │   ├── movementDetection.ts       # Configurable daily & 15m movement onset detector
│   │   ├── nlpEngine.ts               # Entity mapping, deduplication, sentiment & impact rules
│   │   └── rankingEngine.ts           # PRD V1.0 ranking, eligibility checks & V2.0 root cause
│   ├── services/apiClient.ts          # Frontend API service & localStorage persistence
│   └── components/                    # Lightweight Charts, NewsLensWidget, Scanner, Watchlist, Admin
├── backend/                           # Production Python FastAPI + pytest suite + Dockerfile
├── supabase/migrations/               # PostgreSQL schema & Row-Level Security policies
├── .github/workflows/ingest_news.yml  # Scheduled zero-cost GitHub Actions ingestion & CI
├── docs/API.md                        # REST endpoint documentation
└── vercel.json                        # Vercel Hobby deployment routing
```

---

## 5. Local Setup & Automated Tests

### Run the Full-Stack App Locally
```bash
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:3000`.

### Run TypeScript & Python Automated Tests
```bash
npm run lint
npm run build
cd backend && pip install -r requirements.txt && pytest -v
```

---

## 6. Step-by-Step Zero-Cost Production Deployment (₹0)

1. **Database (Supabase Free)**:
   - Create a free project at [supabase.com](https://supabase.com).
   - Open SQL Editor and run `supabase/migrations/001_initial_schema.sql`.
   - Copy `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. **Scheduled News Worker (GitHub Actions Free)**:
   - Push this repository to GitHub.
   - Add repository secrets `APP_URL` and `NEWS_INGEST_CRON_SECRET`.
   - `.github/workflows/ingest_news.yml` runs automatically during IST market hours at ₹0.
3. **Frontend & Serverless Backend (Vercel Hobby)**:
   - Import the GitHub repo at [vercel.com](https://vercel.com) using the Hobby plan.
   - Configure environment variables from `.env.example` (`GEMINI_API_KEY`, `SESSION_SECRET`, `NEWS_INGEST_CRON_SECRET`, and optional Supabase keys).
   - Deploy to receive a free `*.vercel.app` URL.
4. **Optional Dedicated Python FastAPI Worker (Render / Railway Free)**:
   - Deploy `/backend` using `backend/Dockerfile` (`uvicorn app.main:app --host 0.0.0.0 --port 8000`) if running heavier FinBERT/spaCy transformers separately from Vercel's 250MB serverless limit.

---

## 7. Prototype Limitations
- Public real-time NSE/BSE tick data requires commercial exchange licensing; therefore Public Live Mode avoids unauthorized scraping and pairs with EOD/delayed or user-imported CSV data.
- Gemini Free Tier API rate limits are protected via response caching, material-event gating, and deterministic fallback summaries.
