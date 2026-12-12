import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  AnalyticsEvent,
  NewsArticle,
  OhlcvBar,
  SourceHealth,
  StockMaster,
} from '../src/types/newslens.ts';
import { INITIAL_STOCK_MASTER } from '../src/data/stockMaster.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'newslens-store.json');

export interface StoredUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: 'user' | 'admin';
  watchlist: string[];
  createdAt: string;
}

export interface SummaryCacheEntry {
  articleId: string;
  oneLineSummary: string;
  provider: 'gemini' | 'deterministic';
  model: string;
  cachedAt: string;
}

export interface PersistedStore {
  stockMaster: StockMaster[];
  liveArticles: NewsArticle[];
  privateOhlcv: Record<string, { bars: OhlcvBar[]; prevClose: number; sourceLabel: string; importedAt: string }>;
  summaryCache: Record<string, SummaryCacheEntry>;
  sourceHealth: SourceHealth[];
  analytics: AnalyticsEvent[];
  feedback: Array<{
    id: string;
    articleId: string;
    ticker: string;
    rating: 'helpful' | 'not_helpful' | 'misleading';
    note?: string;
    timestamp: string;
  }>;
  users: StoredUser[];
  geminiQuotaState: {
    quotaExhausted: boolean;
    lastError?: string;
    callsToday: number;
    cacheHits: number;
    lastResetDate: string;
  };
}

function defaultSourceHealth(): SourceHealth[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'gdelt-doc',
      name: 'GDELT DOC 2.0 Global News API',
      type: 'GDELT',
      status: 'standby',
      lastRunAt: now,
      itemsFetched: 0,
      itemsDeduplicated: 0,
      licenseNote: 'Open public metadata index (₹0 · no API key required).',
    },
    {
      id: 'rss-et',
      name: 'Economic Times Markets RSS',
      type: 'RSS',
      status: 'standby',
      lastRunAt: now,
      itemsFetched: 0,
      itemsDeduplicated: 0,
      licenseNote: 'Permitted public RSS headline & link syndication only.',
    },
    {
      id: 'rss-livemint',
      name: 'Livemint Markets RSS',
      type: 'RSS',
      status: 'standby',
      lastRunAt: now,
      itemsFetched: 0,
      itemsDeduplicated: 0,
      licenseNote: 'Permitted public RSS headline & link syndication only.',
    },
    {
      id: 'rss-bs',
      name: 'Business Standard Markets RSS',
      type: 'RSS',
      status: 'standby',
      lastRunAt: now,
      itemsFetched: 0,
      itemsDeduplicated: 0,
      licenseNote: 'Permitted public RSS headline & link syndication only.',
    },
    {
      id: 'stock-master',
      name: 'NSE & BSE Equity Stock Master',
      type: 'STOCK_MASTER',
      status: 'healthy',
      lastRunAt: now,
      itemsFetched: INITIAL_STOCK_MASTER.length,
      itemsDeduplicated: 0,
      licenseNote: 'Authorized equity master seed + dynamic CSV sync.',
    },
    {
      id: 'gemini-free',
      name: 'Gemini API Free Tier Summarizer',
      type: 'GEMINI',
      status: process.env.GEMINI_API_KEY ? 'healthy' : 'standby',
      lastRunAt: now,
      itemsFetched: 0,
      itemsDeduplicated: 0,
      licenseNote: 'Free tier with response cache & deterministic fallback.',
    },
  ];
}

function createInitialStore(): PersistedStore {
  return {
    stockMaster: INITIAL_STOCK_MASTER,
    liveArticles: [],
    privateOhlcv: {},
    summaryCache: {},
    sourceHealth: defaultSourceHealth(),
    analytics: [],
    feedback: [],
    users: [],
    geminiQuotaState: {
      quotaExhausted: false,
      callsToday: 0,
      cacheHits: 0,
      lastResetDate: new Date().toISOString().slice(0, 10),
    },
  };
}

let cachedStore: PersistedStore | null = null;

export function getStore(): PersistedStore {
  if (cachedStore) return cachedStore;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      const base = createInitialStore();
      cachedStore = {
        ...base,
        ...parsed,
        stockMaster:
          parsed.stockMaster && parsed.stockMaster.length >= INITIAL_STOCK_MASTER.length
            ? parsed.stockMaster
            : INITIAL_STOCK_MASTER,
        sourceHealth:
          parsed.sourceHealth && parsed.sourceHealth.length > 0
            ? parsed.sourceHealth
            : defaultSourceHealth(),
      };
      return cachedStore;
    }
  } catch {
    // Fall back to fresh store
  }
  cachedStore = createInitialStore();
  saveStore();
  return cachedStore;
}

export function saveStore(): void {
  if (!cachedStore) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cachedStore, null, 2), 'utf-8');
    fs.renameSync(tmp, STORE_PATH);
  } catch {
    // Non-fatal in read-only serverless filesystems
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET || RUNTIME_FALLBACK_SECRET;
}

export function signAuthToken(payload: { id: string; email: string; role: 'user' | 'admin' }): string {
  const data = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + 7 * 24 * 3600 * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyAuthToken(
  token: string
): { id: string; email: string; role: 'user' | 'admin' } | null {
  try {
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const expected = crypto
      .createHmac('sha256', getSessionSecret())
      .update(data)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as {
      id: string;
      email: string;
      role: 'user' | 'admin';
      exp: number;
    };
    if (Date.now() > parsed.exp) return null;
    return { id: parsed.id, email: parsed.email, role: parsed.role };
  } catch {
    return null;
  }
}
