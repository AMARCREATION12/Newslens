import {
  AnalyticsEvent,
  AuthUser,
  MarketIndex,
  MarketQuote,
  NewsArticle,
  NewsLensAssessment,
  OhlcvBar,
  RankedNewsItem,
  ResearchMode,
  SectorHeatmapItem,
  SourceHealth,
  StockMaster,
  UserPreferences,
} from '../types/newslens.ts';

export interface OverviewResponse {
  mode: ResearchMode;
  isSimulated: boolean;
  simulateStale: boolean;
  indices: MarketIndex[];
  gainers: ScannerRow[];
  losers: ScannerRow[];
  stocksInFocus: ScannerRow[];
  scannerRows: ScannerRow[];
  sectorHeatmap: SectorHeatmapItem[];
  totalArticles: number;
  allArticles: NewsArticle[];
  geminiQuotaState: {
    quotaExhausted: boolean;
    callsToday: number;
    cacheHits: number;
    lastError?: string;
  };
  updatedAt: string;
}

export interface ScannerRow {
  stock: StockMaster;
  quote: MarketQuote;
  movement: {
    hasSignificantMove: boolean;
    dailyChangePct: number;
    sudden15mChangePct: number;
    movementDirection: 'up' | 'down' | 'flat';
    movementOnsetIso: string | null;
    movementOnsetTimeSec: number | null;
    triggerReason: string;
  };
  catalystState: NewsLensAssessment['state'];
  dynamicHeading: string;
  primaryCatalyst: RankedNewsItem | null;
  articleCount: number;
}

export interface StockDetailResponse {
  mode: ResearchMode;
  stock: StockMaster;
  quote: MarketQuote;
  bars: OhlcvBar[];
  assessment: NewsLensAssessment;
  geminiQuotaState: {
    quotaExhausted: boolean;
    callsToday: number;
    cacheHits: number;
    lastError?: string;
  };
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'dark',
  researchMode: 'demo',
  dailyThresholdPct: 2.0,
  sudden15mThresholdPct: 1.0,
  alertsEnabled: true,
  minAlertRelevance: 70,
  alertOnWatchlistOnly: false,
  simulateStaleData: false,
  simulateErrorState: false,
};

const PREFS_KEY = 'newslens_preferences_v1';
const WATCHLIST_KEY = 'newslens_watchlist_v1';
const LOCAL_ANALYTICS_KEY = 'newslens_analytics_v1';

export function loadPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function loadWatchlist(): string[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return ['TCS', 'RELIANCE', 'INFY', 'SBIN', 'TATAMOTORS', 'AXISBANK', 'WIPRO', 'NTPC'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return ['TCS', 'RELIANCE', 'INFY', 'SBIN', 'TATAMOTORS', 'AXISBANK'];
  }
}

export function saveWatchlistLocal(tickers: string[]): void {
  try {
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify(tickers));
  } catch {
    // Ignore
  }
}

export function loadLocalAnalytics(): AnalyticsEvent[] {
  try {
    const raw = localStorage.getItem(LOCAL_ANALYTICS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function logAnalyticsEvent(
  event: Omit<AnalyticsEvent, 'id' | 'timestamp'>
): Promise<AnalyticsEvent> {
  const full: AnalyticsEvent = {
    ...event,
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
  };

  try {
    const existing = loadLocalAnalytics();
    const updated = [full, ...existing].slice(0, 150);
    localStorage.setItem(LOCAL_ANALYTICS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }

  try {
    await fetch('/api/analytics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
    });
  } catch {
    // Non-blocking telemetry
  }

  return full;
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Ignore
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function fetchMarketOverview(prefs: UserPreferences): Promise<OverviewResponse> {
  const params = new URLSearchParams({
    mode: prefs.researchMode,
    dailyThreshold: String(prefs.dailyThresholdPct),
    suddenThreshold: String(prefs.sudden15mThresholdPct),
    simulateStale: String(prefs.simulateStaleData),
    simulateError: String(prefs.simulateErrorState),
  });
  const res = await fetch(`/api/market/overview?${params.toString()}`);
  return handleJson<OverviewResponse>(res);
}

export async function fetchStockDetail(
  ticker: string,
  prefs: UserPreferences
): Promise<StockDetailResponse> {
  const params = new URLSearchParams({
    mode: prefs.researchMode,
    dailyThreshold: String(prefs.dailyThresholdPct),
    suddenThreshold: String(prefs.sudden15mThresholdPct),
    simulateStale: String(prefs.simulateStaleData),
    simulateError: String(prefs.simulateErrorState),
  });
  const res = await fetch(`/api/market/stock/${encodeURIComponent(ticker)}?${params.toString()}`);
  return handleJson<StockDetailResponse>(res);
}

export async function searchStocks(
  query: string,
  exchange = 'ALL',
  sector = 'ALL'
): Promise<{ total: number; stocks: StockMaster[] }> {
  const params = new URLSearchParams({ q: query, exchange, sector, limit: '150' });
  const res = await fetch(`/api/stocks?${params.toString()}`);
  return handleJson<{ total: number; stocks: StockMaster[] }>(res);
}

export async function importStockMasterCsv(
  csvText: string
): Promise<{ added: number; updated: number; total: number }> {
  const res = await fetch('/api/stocks/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ csvText }),
  });
  return handleJson(res);
}

export async function importPrivateOhlcvCsv(
  ticker: string,
  csvText: string,
  sourceLabel?: string
): Promise<{ ticker: string; barsStored: number; importedAt: string }> {
  const res = await fetch('/api/private/ohlcv', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticker, csvText, sourceLabel }),
  });
  return handleJson(res);
}

export async function summarizeArticleWithAi(article: NewsArticle): Promise<{
  oneLineSummary: string;
  provider: 'gemini' | 'deterministic';
  cached: boolean;
  quotaExceeded: boolean;
  errorMessage?: string;
}> {
  const res = await fetch('/api/ai/summarize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ article }),
  });
  return handleJson(res);
}

export async function fetchPipelineHealth(): Promise<{
  sourceHealth: SourceHealth[];
  geminiQuotaState: {
    quotaExhausted: boolean;
    callsToday: number;
    cacheHits: number;
    lastError?: string;
  };
  liveArticlesCount: number;
  stockMasterCount: number;
  summaryCacheSize: number;
  privateOhlcvTickers: string[];
}> {
  const res = await fetch('/api/pipeline/health');
  return handleJson(res);
}

export async function runLivePipelineIngestion(): Promise<{
  fetchedRaw: number;
  matchedEquities: number;
  storedUnique: number;
  deduplicated: number;
  sourceHealth: SourceHealth[];
}> {
  const res = await fetch('/api/pipeline/ingest', { method: 'POST' });
  return handleJson(res);
}

export async function fetchServerAnalytics(): Promise<{
  events: AnalyticsEvent[];
  feedback: Array<{
    id: string;
    articleId: string;
    ticker: string;
    rating: string;
    note?: string;
    timestamp: string;
  }>;
}> {
  const res = await fetch('/api/analytics');
  return handleJson(res);
}

export async function submitArticleFeedback(payload: {
  articleId: string;
  ticker: string;
  rating: 'helpful' | 'not_helpful' | 'misleading';
  note?: string;
}): Promise<{ ok: boolean }> {
  const res = await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function authRegister(payload: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ token: string; user: AuthUser; watchlist: string[] }> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function authLogin(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: AuthUser; watchlist: string[] }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function saveServerWatchlist(
  token: string,
  watchlist: string[]
): Promise<{ watchlist: string[] }> {
  const res = await fetch('/api/user/watchlist', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ watchlist }),
  });
  return handleJson(res);
}
