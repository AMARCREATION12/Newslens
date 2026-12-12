import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { buildDemoSnapshot } from './src/data/demoDataset.ts';
import { detectPriceMovement } from './src/engines/movementDetection.ts';
import { evaluateStockCatalysts } from './src/engines/rankingEngine.ts';
import {
  MarketIndex,
  MarketQuote,
  NewsArticle,
  OhlcvBar,
  ResearchMode,
  SectorHeatmapItem,
  StockMaster,
} from './src/types/newslens.ts';
import { summarizeMaterialArticle } from './server/geminiService.ts';
import { runLiveNewsIngestion } from './server/ingestionService.ts';
import {
  getStore,
  hashPassword,
  saveStore,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from './server/store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Token-bucket style IP rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMinute: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    if (bucket.count >= maxPerMinute) {
      return res.status(429).json({
        error: 'Rate limit exceeded. Please wait before retrying.',
        retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000),
      });
    }
    bucket.count += 1;
    next();
  };
}

function parseMode(val: unknown): ResearchMode {
  if (val === 'public_live' || val === 'private_local' || val === 'demo') return val;
  return 'demo';
}

function parseThreshold(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val);
  if (Number.isFinite(num) && num >= min && num <= max) return num;
  return fallback;
}

function getAuthUserFromReq(req: Request) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return verifyAuthToken(token);
}

function buildLiveOrPrivateDataset(mode: ResearchMode) {
  const store = getStore();
  const stockMaster = store.stockMaster;
  const quotes: Record<string, MarketQuote> = {};
  const barsByTicker: Record<string, OhlcvBar[]> = {};
  const nowIso = new Date().toISOString();

  for (const stock of stockMaster) {
    const priv = store.privateOhlcv[stock.ticker];
    if (mode === 'private_local' && priv && priv.bars.length > 0) {
      const bars = priv.bars;
      const last = bars[bars.length - 1];
      const prevClose = priv.prevClose || bars[0].open;
      const change = Number((last.close - prevClose).toFixed(2));
      const changePct = prevClose > 0 ? Number(((change / prevClose) * 100).toFixed(2)) : 0;
      quotes[stock.ticker] = {
        ticker: stock.ticker,
        price: last.close,
        prevClose,
        change,
        changePct,
        open: bars[0].open,
        high: Math.max(...bars.map((b) => b.high)),
        low: Math.min(...bars.map((b) => b.low)),
        volume: bars.reduce((a, b) => a + b.volume, 0),
        dataSource: priv.sourceLabel || 'User Imported Local OHLCV',
        isSimulated: false,
        isDelayed: true,
        updatedAt: priv.importedAt,
        freshnessStatus: 'delayed',
      };
      barsByTicker[stock.ticker] = bars;
    } else {
      quotes[stock.ticker] = {
        ticker: stock.ticker,
        price: 0,
        prevClose: 0,
        change: 0,
        changePct: 0,
        open: 0,
        high: 0,
        low: 0,
        volume: 0,
        dataSource:
          mode === 'public_live'
            ? 'No licensed public market price feed connected'
            : 'No local OHLCV CSV imported for this ticker yet',
        isSimulated: false,
        isDelayed: true,
        updatedAt: nowIso,
        freshnessStatus: 'unavailable',
      };
      barsByTicker[stock.ticker] = [];
    }
  }

  const indices: MarketIndex[] = [
    { symbol: 'NIFTY 50', name: 'NIFTY 50', value: 0, change: 0, changePct: 0, isSimulated: false, updatedAt: nowIso },
    { symbol: 'SENSEX', name: 'BSE SENSEX', value: 0, change: 0, changePct: 0, isSimulated: false, updatedAt: nowIso },
    { symbol: 'NIFTY BANK', name: 'NIFTY BANK', value: 0, change: 0, changePct: 0, isSimulated: false, updatedAt: nowIso },
    { symbol: 'NIFTY IT', name: 'NIFTY IT', value: 0, change: 0, changePct: 0, isSimulated: false, updatedAt: nowIso },
  ];

  return {
    indices,
    quotes,
    barsByTicker,
    articles: store.liveArticles,
  };
}

function applySummaryCache(articles: NewsArticle[]): NewsArticle[] {
  const store = getStore();
  return articles.map((a) => {
    const cached = store.summaryCache[a.id];
    if (cached) {
      return {
        ...a,
        oneLineSummary: cached.oneLineSummary,
        aiSummaryProvider: cached.provider,
      };
    }
    return a;
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ---------------------------------------------------------------------------
  // Health Check
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    const store = getStore();
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      stockMasterCount: store.stockMaster.length,
      liveArticlesCount: store.liveArticles.length,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    });
  });

  // ---------------------------------------------------------------------------
  // Stock Master Search & Dynamic CSV Import
  // ---------------------------------------------------------------------------
  app.get('/api/stocks', (req, res) => {
    const store = getStore();
    const q = String(req.query.q || '').trim().toLowerCase();
    const exchange = String(req.query.exchange || 'ALL').toUpperCase();
    const sector = String(req.query.sector || 'ALL');
    const limit = Math.min(250, Math.max(1, Number(req.query.limit || 120)));

    let items = store.stockMaster;
    if (exchange === 'NSE' || exchange === 'BSE') {
      items = items.filter((s) => s.exchange === exchange);
    }
    if (sector !== 'ALL') {
      items = items.filter((s) => s.sector === sector);
    }
    if (q) {
      items = items.filter(
        (s) =>
          s.ticker.toLowerCase().includes(q) ||
          s.companyName.toLowerCase().includes(q) ||
          s.isin.toLowerCase().includes(q) ||
          (s.bseCode && s.bseCode.toLowerCase().includes(q)) ||
          s.aliases.some((alias) => alias.toLowerCase().includes(q))
      );
    }

    res.json({
      total: items.length,
      stocks: items.slice(0, limit),
    });
  });

  app.post('/api/stocks/import', rateLimit(15), (req, res) => {
    const { csvText } = req.body as { csvText?: string };
    if (!csvText || typeof csvText !== 'string' || csvText.length > 500_000) {
      return res.status(400).json({ error: 'Valid CSV text (max 500KB) is required.' });
    }

    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 2) {
      return res.status(400).json({ error: 'CSV must include header and at least one equity row.' });
    }

    const store = getStore();
    const existingByTicker = new Map(store.stockMaster.map((s) => [s.ticker.toUpperCase(), s]));
    let added = 0;
    let updated = 0;

    // Supports NSE EQUITY_L.csv format: SYMBOL,NAME OF COMPANY,SERIES,DATE OF LISTING,PAID UP VALUE,MARKET LOT,ISIN NUMBER,FACE VALUE
    // Or simplified: ticker,companyName,exchange,sector,isin
    const header = lines[0].toLowerCase().split(',').map((h) => h.trim().replace(/^"|"$/g, ''));

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 2) continue;

      const tickerIdx = header.findIndex((h) => h === 'symbol' || h === 'ticker');
      const nameIdx = header.findIndex((h) => h.includes('name') || h === 'company');
      const isinIdx = header.findIndex((h) => h.includes('isin'));
      const sectorIdx = header.findIndex((h) => h === 'sector');
      const exchIdx = header.findIndex((h) => h === 'exchange');

      const ticker = (cols[tickerIdx >= 0 ? tickerIdx : 0] || '').toUpperCase().replace(/[^A-Z0-9&-]/g, '');
      const companyName = cols[nameIdx >= 0 ? nameIdx : 1] || '';
      const isin = cols[isinIdx >= 0 ? isinIdx : 6] || `INE${ticker.padEnd(9, '0').slice(0, 9)}`;
      const sector = (sectorIdx >= 0 ? cols[sectorIdx] : '') || 'Diversified Equities';
      const exchangeRaw = (exchIdx >= 0 ? cols[exchIdx] : 'NSE').toUpperCase();
      const exchange = exchangeRaw === 'BSE' ? 'BSE' : 'NSE';

      if (!ticker || !companyName) continue;

      const existing = existingByTicker.get(ticker);
      if (existing) {
        existing.companyName = companyName;
        if (isin) existing.isin = isin;
        if (sectorIdx >= 0 && sector) existing.sector = sector;
        updated++;
      } else {
        const created: StockMaster = {
          ticker,
          isin,
          companyName,
          exchange,
          sector,
          industry: sector,
          aliases: [companyName.replace(/\s+Ltd\.?$/i, '')],
          listingStatus: 'ACTIVE',
        };
        store.stockMaster.push(created);
        existingByTicker.set(ticker, created);
        added++;
      }
    }

    const smHealth = store.sourceHealth.find((s) => s.id === 'stock-master');
    if (smHealth) {
      smHealth.itemsFetched = store.stockMaster.length;
      smHealth.lastRunAt = new Date().toISOString();
    }
    saveStore();

    res.json({
      added,
      updated,
      total: store.stockMaster.length,
    });
  });

  // ---------------------------------------------------------------------------
  // Private Research Mode: User-Imported Local CSV/JSON OHLCV Data
  // ---------------------------------------------------------------------------
  app.post('/api/private/ohlcv', rateLimit(20), (req, res) => {
    const { ticker, csvText, sourceLabel } = req.body as {
      ticker?: string;
      csvText?: string;
      sourceLabel?: string;
    };

    const cleanTicker = String(ticker || '').trim().toUpperCase().replace(/[^A-Z0-9&-]/g, '');
    if (!cleanTicker || !csvText || typeof csvText !== 'string') {
      return res.status(400).json({ error: 'Valid ticker and CSV OHLCV text are required.' });
    }

    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 3) {
      return res.status(400).json({ error: 'OHLCV CSV must include header and at least 2 price rows.' });
    }

    const bars: OhlcvBar[] = [];
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',').map((p) => p.trim());
      if (parts.length < 5) continue;
      const parsedDate = new Date(parts[0]);
      if (Number.isNaN(parsedDate.getTime())) continue;
      const open = Number(parts[1]);
      const high = Number(parts[2]);
      const low = Number(parts[3]);
      const close = Number(parts[4]);
      const volume = Number(parts[5] || 0);
      if ([open, high, low, close].some((v) => !Number.isFinite(v) || v <= 0)) continue;
      bars.push({
        time: Math.floor(parsedDate.getTime() / 1000),
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) ? volume : 0,
      });
    }

    if (bars.length < 2) {
      return res.status(400).json({ error: 'Could not parse at least 2 valid OHLCV rows (timestamp,open,high,low,close,volume).' });
    }

    bars.sort((a, b) => a.time - b.time);
    const store = getStore();
    store.privateOhlcv[cleanTicker] = {
      bars: bars.slice(-250), // Retention optimization
      prevClose: bars[0].open,
      sourceLabel: (sourceLabel || 'Personal Local OHLCV Import').slice(0, 80),
      importedAt: new Date().toISOString(),
    };
    saveStore();

    res.json({
      ticker: cleanTicker,
      barsStored: store.privateOhlcv[cleanTicker].bars.length,
      importedAt: store.privateOhlcv[cleanTicker].importedAt,
    });
  });

  // ---------------------------------------------------------------------------
  // Market Overview, Top Movers, Sector Heatmap & Scanner
  // ---------------------------------------------------------------------------
  app.get('/api/market/overview', (req, res) => {
    if (req.query.simulateError === 'true') {
      return res.status(503).json({ error: 'Simulated upstream data outage for state verification.' });
    }

    const store = getStore();
    const mode = parseMode(req.query.mode);
    const dailyThreshold = parseThreshold(req.query.dailyThreshold, 2.0, 0.25, 15);
    const suddenThreshold = parseThreshold(req.query.suddenThreshold, 1.0, 0.25, 10);
    const simulateStale = req.query.simulateStale === 'true';

    const dataset =
      mode === 'demo'
        ? buildDemoSnapshot(store.stockMaster)
        : buildLiveOrPrivateDataset(mode);

    const articles = applySummaryCache(dataset.articles);
    const niftyIndex = dataset.indices.find((i) => i.symbol === 'NIFTY 50');

    // Compute sector averages first
    const sectorBuckets = new Map<string, number[]>();
    for (const stock of store.stockMaster) {
      const q = dataset.quotes[stock.ticker];
      if (!q || q.freshnessStatus === 'unavailable') continue;
      const list = sectorBuckets.get(stock.sector) ?? [];
      list.push(q.changePct);
      sectorBuckets.set(stock.sector, list);
    }

    const sectorAvgMap = new Map<string, number>();
    for (const [sec, vals] of sectorBuckets.entries()) {
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      sectorAvgMap.set(sec, Number(avg.toFixed(2)));
    }

    const stocksWithSignals = store.stockMaster.map((stock) => {
      const quote = { ...dataset.quotes[stock.ticker] };
      if (simulateStale && quote.freshnessStatus !== 'unavailable') {
        quote.freshnessStatus = 'stale';
      }
      const bars = dataset.barsByTicker[stock.ticker] ?? [];
      const movement = detectPriceMovement(bars, quote.prevClose, {
        dailyPct: dailyThreshold,
        sudden15mPct: suddenThreshold,
      });
      const assessment = evaluateStockCatalysts({
        stock,
        quote,
        bars,
        movement,
        articles,
        sectorAvgPct: sectorAvgMap.get(stock.sector) ?? 0,
        niftyIndex,
      });

      return {
        stock,
        quote,
        movement,
        catalystState: assessment.state,
        dynamicHeading: assessment.dynamicHeading,
        primaryCatalyst: assessment.primaryCatalyst,
        articleCount: assessment.rankedFeed.length,
      };
    });

    const availableRows = stocksWithSignals.filter((r) => r.quote.freshnessStatus !== 'unavailable');
    const gainers = [...availableRows]
      .sort((a, b) => b.quote.changePct - a.quote.changePct)
      .slice(0, 8);
    const losers = [...availableRows]
      .sort((a, b) => a.quote.changePct - b.quote.changePct)
      .slice(0, 8);

    const stocksInFocus = stocksWithSignals
      .filter(
        (r) =>
          r.stock.scenarioTag ||
          r.catalystState === 'identified' ||
          r.catalystState === 'conflicting' ||
          r.catalystState === 'no_clear_catalyst'
      )
      .sort((a, b) => Math.abs(b.quote.changePct) - Math.abs(a.quote.changePct))
      .slice(0, 14);

    // Build Sector Heatmap
    const sectorMap = new Map<string, typeof stocksWithSignals>();
    for (const row of stocksWithSignals) {
      const arr = sectorMap.get(row.stock.sector) ?? [];
      arr.push(row);
      sectorMap.set(row.stock.sector, arr);
    }

    const sectorHeatmap: SectorHeatmapItem[] = Array.from(sectorMap.entries()).map(
      ([sector, rows]) => {
        const valid = rows.filter((r) => r.quote.freshnessStatus !== 'unavailable');
        const avgChangePct =
          valid.length > 0
            ? Number((valid.reduce((acc, r) => acc + r.quote.changePct, 0) / valid.length).toFixed(2))
            : 0;
        const advancers = valid.filter((r) => r.quote.changePct > 0).length;
        const decliners = valid.filter((r) => r.quote.changePct < 0).length;
        const activeCatalysts = rows.filter(
          (r) => r.catalystState === 'identified' || r.catalystState === 'conflicting'
        ).length;
        const sortedByAbs = [...valid].sort(
          (a, b) => Math.abs(b.quote.changePct) - Math.abs(a.quote.changePct)
        );
        const top = sortedByAbs[0];
        return {
          sector,
          avgChangePct,
          advancers,
          decliners,
          activeCatalysts,
          topMoverTicker: top ? top.stock.ticker : rows[0]?.stock.ticker ?? '-',
          topMoverPct: top ? top.quote.changePct : 0,
          stockCount: rows.length,
        };
      }
    );

    res.json({
      mode,
      isSimulated: mode === 'demo',
      simulateStale,
      indices: dataset.indices,
      gainers,
      losers,
      stocksInFocus,
      scannerRows: stocksWithSignals,
      sectorHeatmap,
      totalArticles: articles.length,
      allArticles: articles.slice(0, 100),
      geminiQuotaState: store.geminiQuotaState,
      updatedAt: new Date().toISOString(),
    });
  });

  // ---------------------------------------------------------------------------
  // Individual Stock Detail & NewsLens Assessment
  // ---------------------------------------------------------------------------
  app.get('/api/market/stock/:ticker', (req, res) => {
    if (req.query.simulateError === 'true') {
      return res.status(503).json({ error: 'Simulated upstream error for testing error UI.' });
    }

    const ticker = String(req.params.ticker || '').trim().toUpperCase();
    const store = getStore();
    const stock = store.stockMaster.find((s) => s.ticker === ticker);
    if (!stock) {
      return res.status(404).json({ error: `Ticker ${ticker} not found in active NSE/BSE stock master.` });
    }

    const mode = parseMode(req.query.mode);
    const dailyThreshold = parseThreshold(req.query.dailyThreshold, 2.0, 0.25, 15);
    const suddenThreshold = parseThreshold(req.query.suddenThreshold, 1.0, 0.25, 10);
    const simulateStale = req.query.simulateStale === 'true';

    const dataset =
      mode === 'demo'
        ? buildDemoSnapshot(store.stockMaster)
        : buildLiveOrPrivateDataset(mode);

    const quote = { ...dataset.quotes[stock.ticker] };
    if (simulateStale && quote.freshnessStatus !== 'unavailable') {
      quote.freshnessStatus = 'stale';
    }

    const bars = dataset.barsByTicker[stock.ticker] ?? [];
    const articles = applySummaryCache(dataset.articles);

    // Compute sector average
    const sectorPeers = store.stockMaster.filter((s) => s.sector === stock.sector);
    const peerChanges = sectorPeers
      .map((p) => dataset.quotes[p.ticker])
      .filter((q) => q && q.freshnessStatus !== 'unavailable')
      .map((q) => q.changePct);
    const sectorAvgPct =
      peerChanges.length > 0
        ? Number((peerChanges.reduce((a, b) => a + b, 0) / peerChanges.length).toFixed(2))
        : 0;

    const movement = detectPriceMovement(bars, quote.prevClose, {
      dailyPct: dailyThreshold,
      sudden15mPct: suddenThreshold,
    });

    const assessment = evaluateStockCatalysts({
      stock,
      quote,
      bars,
      movement,
      articles,
      sectorAvgPct,
      niftyIndex: dataset.indices.find((i) => i.symbol === 'NIFTY 50'),
    });

    res.json({
      mode,
      stock,
      quote,
      bars,
      assessment,
      geminiQuotaState: store.geminiQuotaState,
    });
  });

  // ---------------------------------------------------------------------------
  // Server-Side Gemini AI Summarization (Cached + Deterministic Fallback)
  // ---------------------------------------------------------------------------
  app.post('/api/ai/summarize', rateLimit(20), async (req, res) => {
    const { article } = req.body as { article?: NewsArticle };
    if (!article || !article.id || !article.title) {
      return res.status(400).json({ error: 'Valid article payload is required.' });
    }
    const result = await summarizeMaterialArticle(article);
    res.json(result);
  });

  // ---------------------------------------------------------------------------
  // Automated Pipeline Health & Manual Live Ingestion Trigger (GDELT + RSS)
  // ---------------------------------------------------------------------------
  app.get('/api/pipeline/health', (_req, res) => {
    const store = getStore();
    res.json({
      sourceHealth: store.sourceHealth,
      geminiQuotaState: store.geminiQuotaState,
      liveArticlesCount: store.liveArticles.length,
      stockMasterCount: store.stockMaster.length,
      summaryCacheSize: Object.keys(store.summaryCache).length,
      privateOhlcvTickers: Object.keys(store.privateOhlcv),
    });
  });

  app.post('/api/pipeline/ingest', rateLimit(6), async (req, res) => {
    const cronSecret = process.env.NEWS_INGEST_CRON_SECRET;
    if (cronSecret && req.headers['x-cron-secret'] && req.headers['x-cron-secret'] !== cronSecret) {
      return res.status(403).json({ error: 'Invalid cron secret.' });
    }
    const result = await runLiveNewsIngestion();
    res.json(result);
  });

  // ---------------------------------------------------------------------------
  // Analytics & Feedback Logging
  // ---------------------------------------------------------------------------
  app.get('/api/analytics', (_req, res) => {
    const store = getStore();
    res.json({
      events: store.analytics.slice(-150).reverse(),
      feedback: store.feedback.slice(-100).reverse(),
    });
  });

  app.post('/api/analytics', rateLimit(60), (req, res) => {
    const { eventType, ticker, articleId, metadata } = req.body as {
      eventType?: string;
      ticker?: string;
      articleId?: string;
      metadata?: Record<string, string | number | boolean>;
    };
    const allowed = new Set([
      'widget_impression',
      'widget_open',
      'news_click',
      'chart_interaction',
      'watchlist_catalyst_click',
      'feedback_submit',
    ]);
    if (!eventType || !allowed.has(eventType)) {
      return res.status(400).json({ error: 'Invalid analytics eventType.' });
    }
    const store = getStore();
    const item = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      eventType: eventType as any,
      ticker: ticker ? String(ticker).slice(0, 20) : undefined,
      articleId: articleId ? String(articleId).slice(0, 64) : undefined,
      metadata,
      timestamp: new Date().toISOString(),
    };
    store.analytics.push(item);
    if (store.analytics.length > 500) {
      store.analytics = store.analytics.slice(-500);
    }
    saveStore();
    res.json({ ok: true, event: item });
  });

  app.post('/api/feedback', rateLimit(30), (req, res) => {
    const { articleId, ticker, rating, note } = req.body as {
      articleId?: string;
      ticker?: string;
      rating?: 'helpful' | 'not_helpful' | 'misleading';
      note?: string;
    };
    if (!articleId || !ticker || !['helpful', 'not_helpful', 'misleading'].includes(String(rating))) {
      return res.status(400).json({ error: 'Invalid feedback payload.' });
    }
    const store = getStore();
    const entry = {
      id: `fb-${Date.now()}`,
      articleId: String(articleId).slice(0, 64),
      ticker: String(ticker).slice(0, 20),
      rating: rating!,
      note: note ? String(note).slice(0, 280) : undefined,
      timestamp: new Date().toISOString(),
    };
    store.feedback.push(entry);
    saveStore();
    res.json({ ok: true, entry });
  });

  // ---------------------------------------------------------------------------
  // Optional User Authentication & Server-Synced Watchlist
  // ---------------------------------------------------------------------------
  app.post('/api/auth/register', rateLimit(10), (req, res) => {
    const { email, password, displayName } = req.body as {
      email?: string;
      password?: string;
      displayName?: string;
    };
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    if (!password || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }
    const store = getStore();
    if (store.users.some((u) => u.email === cleanEmail)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const user = {
      id: `usr-${Date.now()}`,
      email: cleanEmail,
      displayName: String(displayName || cleanEmail.split('@')[0]).slice(0, 48),
      passwordHash: hashPassword(password),
      role: (store.users.length === 0 ? 'admin' : 'user') as 'admin' | 'user',
      watchlist: ['TCS', 'RELIANCE', 'INFY', 'SBIN', 'TATAMOTORS', 'AXISBANK', 'NTPC'],
      createdAt: new Date().toISOString(),
    };
    store.users.push(user);
    saveStore();
    const token = signAuthToken({ id: user.id, email: user.email, role: user.role });
    res.json({
      token,
      user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role },
      watchlist: user.watchlist,
    });
  });

  app.post('/api/auth/login', rateLimit(15), (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = String(email || '').trim().toLowerCase();
    const store = getStore();
    const user = store.users.find((u) => u.email === cleanEmail);
    if (!user || !password || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const token = signAuthToken({ id: user.id, email: user.email, role: user.role });
    res.json({
      token,
      user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role },
      watchlist: user.watchlist,
    });
  });

  app.get('/api/auth/me', (req, res) => {
    const claims = getAuthUserFromReq(req);
    if (!claims) return res.status(401).json({ error: 'Unauthorized' });
    const store = getStore();
    const user = store.users.find((u) => u.id === claims.id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    res.json({
      user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role },
      watchlist: user.watchlist,
    });
  });

  app.put('/api/user/watchlist', (req, res) => {
    const claims = getAuthUserFromReq(req);
    if (!claims) return res.status(401).json({ error: 'Unauthorized' });
    const { watchlist } = req.body as { watchlist?: string[] };
    if (!Array.isArray(watchlist)) {
      return res.status(400).json({ error: 'Watchlist must be an array of tickers.' });
    }
    const store = getStore();
    const user = store.users.find((u) => u.id === claims.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    user.watchlist = Array.from(
      new Set(watchlist.map((t) => String(t).toUpperCase().trim()).filter(Boolean))
    ).slice(0, 60);
    saveStore();
    res.json({ watchlist: user.watchlist });
  });

  // ---------------------------------------------------------------------------
  // Frontend Serving (Vite Dev Middleware or Static Prod)
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NewsLens server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NewsLens server:', err);
  process.exit(1);
});
