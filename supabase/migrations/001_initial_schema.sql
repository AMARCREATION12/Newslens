-- ============================================================================
-- NewsLens Zero-Cost PostgreSQL Schema & Row-Level Security (Supabase Free)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Authorized NSE & BSE Stock Master (dynamically synced, never hardcoded)
CREATE TABLE IF NOT EXISTS stock_master (
  ticker TEXT PRIMARY KEY,
  bse_code TEXT,
  isin TEXT UNIQUE NOT NULL,
  company_name TEXT NOT NULL,
  exchange TEXT NOT NULL CHECK (exchange IN ('NSE', 'BSE')),
  sector TEXT NOT NULL,
  industry TEXT NOT NULL,
  aliases TEXT[] NOT NULL DEFAULT '{}',
  listing_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (listing_status IN ('ACTIVE', 'SUSPENDED')),
  market_cap_cr NUMERIC,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_master_sector ON stock_master (sector);
CREATE INDEX IF NOT EXISTS idx_stock_master_exchange ON stock_master (exchange);

-- 2. Optimized EOD / Delayed / Private OHLCV Bars (retention capped to save Supabase Free storage)
CREATE TABLE IF NOT EXISTS ohlcv_bars (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticker TEXT NOT NULL REFERENCES stock_master(ticker) ON DELETE CASCADE,
  bar_time TIMESTAMPTZ NOT NULL,
  open NUMERIC(12, 2) NOT NULL,
  high NUMERIC(12, 2) NOT NULL,
  low NUMERIC(12, 2) NOT NULL,
  close NUMERIC(12, 2) NOT NULL,
  volume BIGINT NOT NULL DEFAULT 0,
  research_mode TEXT NOT NULL CHECK (research_mode IN ('public_live', 'private_local', 'demo')),
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  UNIQUE (ticker, bar_time, research_mode, owner_id)
);

CREATE INDEX IF NOT EXISTS idx_ohlcv_ticker_time ON ohlcv_bars (ticker, bar_time DESC);

-- Retention helper: keep max 90 days of intraday bars to stay well within Supabase 500MB free tier
CREATE OR REPLACE FUNCTION prune_old_ohlcv_bars() RETURNS void AS $$
BEGIN
  DELETE FROM ohlcv_bars WHERE bar_time < NOW() - INTERVAL '90 days';
END;
$$ LANGUAGE plpgsql;

-- 3. Processed News Metadata (stores metadata & cached summary, avoiding full article bodies)
CREATE TABLE IF NOT EXISTS news_articles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  one_line_summary TEXT NOT NULL,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_credibility_score SMALLINT NOT NULL CHECK (source_credibility_score BETWEEN 0 AND 100),
  is_verified_source BOOLEAN NOT NULL DEFAULT TRUE,
  published_at TIMESTAMPTZ NOT NULL,
  primary_ticker TEXT NOT NULL REFERENCES stock_master(ticker) ON DELETE CASCADE,
  tickers TEXT[] NOT NULL DEFAULT '{}',
  sector TEXT NOT NULL,
  category TEXT NOT NULL,
  sentiment TEXT NOT NULL CHECK (sentiment IN ('Positive', 'Negative', 'Neutral', 'Mixed')),
  potential_impact TEXT NOT NULL CHECK (potential_impact IN ('High', 'Medium', 'Low')),
  is_material_event BOOLEAN NOT NULL DEFAULT FALSE,
  ai_summary_provider TEXT NOT NULL DEFAULT 'deterministic' CHECK (ai_summary_provider IN ('gemini', 'deterministic')),
  duplicate_cluster_id TEXT,
  earlier_evidence_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_news_primary_ticker_pub ON news_articles (primary_ticker, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_news_published_at ON news_articles (published_at DESC);

-- 4. User Watchlists & Preferences (Row-Level Security Enforced)
CREATE TABLE IF NOT EXISTS user_watchlists (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ticker TEXT NOT NULL REFERENCES stock_master(ticker) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, ticker)
);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'dark',
  daily_threshold_pct NUMERIC(5, 2) NOT NULL DEFAULT 2.00,
  sudden_15m_threshold_pct NUMERIC(5, 2) NOT NULL DEFAULT 1.00,
  alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  min_alert_relevance SMALLINT NOT NULL DEFAULT 70,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Feedback, Analytics & Pipeline Health Logs
CREATE TABLE IF NOT EXISTS article_feedback (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  article_id TEXT NOT NULL,
  ticker TEXT NOT NULL,
  rating TEXT NOT NULL CHECK (rating IN ('helpful', 'not_helpful', 'misleading')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type TEXT NOT NULL,
  ticker TEXT,
  article_id TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pipeline_runs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  connector_id TEXT NOT NULL,
  status TEXT NOT NULL,
  items_fetched INTEGER NOT NULL DEFAULT 0,
  items_deduplicated INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Row-Level Security (RLS) Policies
-- ============================================================================
ALTER TABLE stock_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE ohlcv_bars ENABLE ROW LEVEL SECURITY;
ALTER TABLE news_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_watchlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE article_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pipeline_runs ENABLE ROW LEVEL SECURITY;

-- Public read access for authorized non-private metadata
CREATE POLICY "Public read stock_master" ON stock_master FOR SELECT USING (TRUE);
CREATE POLICY "Public read news_articles" ON news_articles FOR SELECT USING (TRUE);
CREATE POLICY "Public read pipeline_runs" ON pipeline_runs FOR SELECT USING (TRUE);

-- OHLCV bars: public modes readable by all; private_local restricted to owner
CREATE POLICY "Read public or own OHLCV" ON ohlcv_bars FOR SELECT
  USING (research_mode <> 'private_local' OR auth.uid() = owner_id);
CREATE POLICY "Insert own private OHLCV" ON ohlcv_bars FOR INSERT
  WITH CHECK (research_mode = 'private_local' AND auth.uid() = owner_id);

-- User-owned watchlist & preferences
CREATE POLICY "Own watchlist CRUD" ON user_watchlists
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Own preferences CRUD" ON user_preferences
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
