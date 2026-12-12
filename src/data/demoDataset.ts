import {
  MarketIndex,
  MarketQuote,
  NewsArticle,
  OhlcvBar,
  StockMaster,
} from '../types/newslens.ts';
import { INITIAL_STOCK_MASTER } from './stockMaster.ts';
import { buildDeterministicOneLineSummary } from '../engines/nlpEngine.ts';

/**
 * Generates deterministic, internally consistent simulated session timestamps (09:15 to 15:30 IST)
 * anchored to a clean trading session date.
 */
function getSessionStartEpochSec(): number {
  const now = new Date();
  // Anchor to today's date at 09:15 IST (UTC+05:30 -> 03:45 UTC)
  const utcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.floor(utcMidnight / 1000) + 3 * 3600 + 45 * 60;
}

function istTimeToEpoch(hour: number, minute: number): number {
  const start = getSessionStartEpochSec();
  const minutesFromOpen = (hour - 9) * 60 + (minute - 15);
  return start + minutesFromOpen * 60;
}

function istIso(hour: number, minute: number): string {
  return new Date(istTimeToEpoch(hour, minute) * 1000).toISOString();
}

interface ScenarioCurve {
  prevClose: number;
  baseVol: number;
  impulseBarIdx: number; // 0..74 (5-min bars from 09:15 to 15:30)
  targetDailyPct: number;
  suddenJumpPct?: number;
  volatileWave?: boolean;
}

const SCENARIO_CURVES: Record<string, ScenarioCurve> = {
  TCS: { prevClose: 4120.0, baseVol: 62000, impulseBarIdx: 6, targetDailyPct: -4.18, suddenJumpPct: -1.65 }, // onset 09:45
  RELIANCE: { prevClose: 2940.0, baseVol: 145000, impulseBarIdx: 13, targetDailyPct: 3.35, suddenJumpPct: 1.45 }, // onset 10:20
  INFY: { prevClose: 1865.0, baseVol: 98000, impulseBarIdx: 8, targetDailyPct: -2.62, suddenJumpPct: -1.25 }, // onset 09:55
  HDFCBANK: { prevClose: 1712.0, baseVol: 165000, impulseBarIdx: 25, targetDailyPct: 0.38 },
  ITC: { prevClose: 482.5, baseVol: 190000, impulseBarIdx: 30, targetDailyPct: 0.45 },
  SBIN: { prevClose: 824.0, baseVol: 210000, impulseBarIdx: 12, targetDailyPct: 2.75, suddenJumpPct: 1.35 }, // onset 10:15
  TATAMOTORS: { prevClose: 912.0, baseVol: 175000, impulseBarIdx: 7, targetDailyPct: 4.12, suddenJumpPct: 1.85 }, // onset 09:50
  AXISBANK: { prevClose: 1188.0, baseVol: 135000, impulseBarIdx: 27, targetDailyPct: -3.15, suddenJumpPct: -1.65 }, // onset 11:30
  WIPRO: { prevClose: 564.0, baseVol: 112000, impulseBarIdx: 3, targetDailyPct: -2.85, suddenJumpPct: -1.42 }, // onset 09:30
  NTPC: { prevClose: 392.0, baseVol: 160000, impulseBarIdx: 11, targetDailyPct: 2.24, suddenJumpPct: 1.32, volatileWave: true }, // onset 10:10
  // Rich extra movers across sectors
  HCLTECH: { prevClose: 1785.0, baseVol: 54000, impulseBarIdx: 10, targetDailyPct: -1.95 },
  TECHM: { prevClose: 1640.0, baseVol: 48000, impulseBarIdx: 11, targetDailyPct: -2.15 },
  LTIM: { prevClose: 5890.0, baseVol: 22000, impulseBarIdx: 12, targetDailyPct: -1.62 },
  ICICIBANK: { prevClose: 1284.0, baseVol: 140000, impulseBarIdx: 14, targetDailyPct: 1.15 },
  KOTAKBANK: { prevClose: 1765.0, baseVol: 82000, impulseBarIdx: 18, targetDailyPct: -0.64 },
  BANKBARODA: { prevClose: 254.0, baseVol: 185000, impulseBarIdx: 12, targetDailyPct: 2.32 },
  PNB: { prevClose: 108.5, baseVol: 260000, impulseBarIdx: 12, targetDailyPct: 2.08 },
  'M&M': { prevClose: 3010.0, baseVol: 68000, impulseBarIdx: 9, targetDailyPct: 2.86 },
  MARUTI: { prevClose: 11840.0, baseVol: 19000, impulseBarIdx: 15, targetDailyPct: 1.48 },
  'BAJAJ-AUTO': { prevClose: 9420.0, baseVol: 21000, impulseBarIdx: 20, targetDailyPct: 0.92 },
  SUNPHARMA: { prevClose: 1842.0, baseVol: 52000, impulseBarIdx: 16, targetDailyPct: 2.45 },
  CIPLA: { prevClose: 1524.0, baseVol: 48000, impulseBarIdx: 19, targetDailyPct: 1.12 },
  DRREDDY: { prevClose: 1288.0, baseVol: 36000, impulseBarIdx: 22, targetDailyPct: -0.48 },
  TATASTEEL: { prevClose: 152.4, baseVol: 320000, impulseBarIdx: 14, targetDailyPct: -2.36 },
  JSWSTEEL: { prevClose: 964.0, baseVol: 64000, impulseBarIdx: 14, targetDailyPct: -1.78 },
  HINDALCO: { prevClose: 668.0, baseVol: 88000, impulseBarIdx: 16, targetDailyPct: -1.24 },
  BHARTIARTL: { prevClose: 1642.0, baseVol: 96000, impulseBarIdx: 11, targetDailyPct: 2.18 },
  ZOMATO: { prevClose: 274.5, baseVol: 410000, impulseBarIdx: 10, targetDailyPct: 3.64 },
  LT: { prevClose: 3685.0, baseVol: 58000, impulseBarIdx: 13, targetDailyPct: 2.52 },
  HAL: { prevClose: 4380.0, baseVol: 46000, impulseBarIdx: 8, targetDailyPct: 3.28 },
  BEL: { prevClose: 298.0, baseVol: 240000, impulseBarIdx: 9, targetDailyPct: 2.68 },
  TITAN: { prevClose: 3420.0, baseVol: 39000, impulseBarIdx: 21, targetDailyPct: -0.92 },
  TRENT: { prevClose: 6820.0, baseVol: 28000, impulseBarIdx: 12, targetDailyPct: 3.12 },
  ASIANPAINT: { prevClose: 2540.0, baseVol: 49000, impulseBarIdx: 15, targetDailyPct: -2.12 },
  ONGC: { prevClose: 268.0, baseVol: 215000, impulseBarIdx: 17, targetDailyPct: 1.68 },
  COALINDIA: { prevClose: 438.0, baseVol: 142000, impulseBarIdx: 20, targetDailyPct: 0.78 },
  POWERGRID: { prevClose: 326.0, baseVol: 158000, impulseBarIdx: 14, targetDailyPct: 1.05 },
  ADANIPORTS: { prevClose: 1264.0, baseVol: 78000, impulseBarIdx: 18, targetDailyPct: 1.84 },
};

function seededHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function generateDemoBarsForStock(stock: StockMaster): {
  bars: OhlcvBar[];
  quote: MarketQuote;
} {
  const hash = seededHash(stock.ticker);
  const spec = SCENARIO_CURVES[stock.ticker];

  const prevClose = spec
    ? spec.prevClose
    : Number((180 + (hash % 3400) + ((hash % 95) / 100)).toFixed(2));
  const targetPct = spec
    ? spec.targetDailyPct
    : Number((((hash % 360) - 175) / 100).toFixed(2));
  const impulseBarIdx = spec ? spec.impulseBarIdx : 10 + (hash % 35);
  const baseVol = spec ? spec.baseVol : 25000 + (hash % 120000);

  const totalBars = 75; // 09:15 to 15:25 (5-min intervals)
  const startEpoch = getSessionStartEpochSec();
  const bars: OhlcvBar[] = [];

  let currentPrice = prevClose * (1 + ((hash % 40) - 20) / 10000);
  const targetClose = prevClose * (1 + targetPct / 100);

  for (let i = 0; i < totalBars; i++) {
    const time = startEpoch + i * 300;
    const open = Number(currentPrice.toFixed(2));

    let stepReturn = 0;
    const rawNoise = (((seededHash(`${stock.ticker}-${i}`) % 100) - 48) / 10000) * 0.45;
    const noise = Math.abs(targetPct) < 1.5 ? rawNoise * 0.45 : rawNoise;

    if (Math.abs(targetPct) < 1.5) {
      const remainingBars = Math.max(1, totalBars - i);
      const driftToTarget = ((targetClose - currentPrice) / currentPrice) / remainingBars;
      stepReturn = driftToTarget + noise;
    } else if (i < impulseBarIdx) {
      stepReturn = noise * 0.6;
    } else if (i === impulseBarIdx || i === impulseBarIdx + 1 || i === impulseBarIdx + 2) {
      const jump = spec?.suddenJumpPct
        ? (spec.suddenJumpPct / 3) / 100
        : ((targetClose - currentPrice) / currentPrice) * 0.22;
      stepReturn = jump + noise * 0.4;
    } else {
      const remainingBars = Math.max(1, totalBars - i);
      const driftToTarget = ((targetClose - currentPrice) / currentPrice) / remainingBars;
      const wave = spec?.volatileWave ? Math.sin(i * 0.7) * 0.0028 : 0;
      stepReturn = driftToTarget + noise * 0.8 + wave;
    }

    const close = Number(Math.max(1, open * (1 + stepReturn)).toFixed(2));
    const spread = Math.max(0.05, Math.abs(close - open) + open * 0.0014);
    const high = Number((Math.max(open, close) + spread * 0.55).toFixed(2));
    const low = Number(Math.max(1, Math.min(open, close) - spread * 0.55).toFixed(2));
    const volumeBoost = i >= impulseBarIdx && i <= impulseBarIdx + 4 ? 2.8 : 1.0;
    const volume = Math.round(
      baseVol * volumeBoost * (0.75 + (seededHash(`${stock.ticker}-v-${i}`) % 70) / 100)
    );

    bars.push({ time, open, high, low, close, volume });
    currentPrice = close;
  }

  // Ensure exact final price alignment for scenario consistency
  const last = bars[bars.length - 1];
  last.close = Number(targetClose.toFixed(2));
  last.high = Math.max(last.high, last.close);
  last.low = Math.min(last.low, last.close);

  const dayHigh = Math.max(...bars.map((b) => b.high));
  const dayLow = Math.min(...bars.map((b) => b.low));
  const totalVolume = bars.reduce((acc, b) => acc + b.volume, 0);
  const price = last.close;
  const change = Number((price - prevClose).toFixed(2));
  const changePct = Number(((change / prevClose) * 100).toFixed(2));

  return {
    bars,
    quote: {
      ticker: stock.ticker,
      price,
      prevClose,
      change,
      changePct,
      open: bars[0].open,
      high: dayHigh,
      low: dayLow,
      volume: totalVolume,
      dataSource: 'Simulated Intraday Feed (Demo Mode)',
      isSimulated: true,
      isDelayed: false,
      updatedAt: new Date(last.time * 1000).toISOString(),
      freshnessStatus: 'fresh',
    },
  };
}

export function generateDemoIndices(): MarketIndex[] {
  const nowIso = new Date(istTimeToEpoch(15, 25) * 1000).toISOString();
  return [
    {
      symbol: 'NIFTY 50',
      name: 'NIFTY 50',
      value: 24318.65,
      change: -42.3,
      changePct: -0.17,
      isSimulated: true,
      updatedAt: nowIso,
    },
    {
      symbol: 'SENSEX',
      name: 'BSE SENSEX',
      value: 80142.8,
      change: -118.45,
      changePct: -0.15,
      isSimulated: true,
      updatedAt: nowIso,
    },
    {
      symbol: 'NIFTY BANK',
      name: 'NIFTY BANK',
      value: 52184.2,
      change: 196.4,
      changePct: 0.38,
      isSimulated: true,
      updatedAt: nowIso,
    },
    {
      symbol: 'NIFTY IT',
      name: 'NIFTY IT',
      value: 41890.55,
      change: -1084.2,
      changePct: -2.52,
      isSimulated: true,
      updatedAt: nowIso,
    },
  ];
}

function makeArticle(
  partial: Omit<
    NewsArticle,
    'publishedAt' | 'publishedTimeSec' | 'oneLineSummary' | 'isSimulated'
  > & { hour: number; min: number }
): NewsArticle {
  const publishedAt = istIso(partial.hour, partial.min);
  const publishedTimeSec = istTimeToEpoch(partial.hour, partial.min);
  const { hour, min, ...rest } = partial;
  void hour;
  void min;
  return {
    ...rest,
    publishedAt,
    publishedTimeSec,
    isSimulated: true,
    oneLineSummary: buildDeterministicOneLineSummary({
      primaryTicker: rest.primaryTicker,
      category: rest.category,
      sentiment: rest.sentiment,
      title: rest.title,
    }),
  };
}

/**
 * Generates ~60 internally consistent sample news articles covering all 10 PRD V1.0 scenarios
 * plus broader Indian market sector stories.
 */
export function generateDemoNewsArticles(): NewsArticle[] {
  const articles: NewsArticle[] = [
    // 1. TCS — Negative earnings catalyst (onset 09:45 IST)
    makeArticle({
      id: 'demo-tcs-1',
      title: 'TCS flags 70 bps Q3 operating margin pressure on slower BFSI ramp-ups',
      summary:
        'Tata Consultancy Services reported softer sequential constant-currency growth and flagged near-term operating margin compression in its North America banking vertical in an exchange filing prior to market open.',
      source: 'NSE Corporate Filings',
      sourceUrl: 'https://www.nseindia.com/companies-listing/corporate-filings-announcements',
      sourceCredibilityScore: 98,
      isVerifiedSource: true,
      hour: 9,
      min: 35,
      tickers: ['TCS'],
      primaryTicker: 'TCS',
      sector: 'Information Technology',
      category: 'Earnings',
      sentiment: 'Negative',
      potentialImpact: 'High',
      isMaterialEvent: true,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'TCS primary negative earnings catalyst published before 09:45 onset.',
    }),
    makeArticle({
      id: 'demo-tcs-2-dup',
      title: 'TCS flags Q3 operating margin pressure on slower North America BFSI ramp-ups',
      summary:
        'Duplicate wire syndication echoing TCS Q3 margin pressure commentary from exchange disclosure.',
      source: 'Moneycontrol',
      sourceUrl: 'https://www.moneycontrol.com/news/business/markets/',
      sourceCredibilityScore: 84,
      isVerifiedSource: true,
      hour: 9,
      min: 42,
      tickers: ['TCS'],
      primaryTicker: 'TCS',
      sector: 'Information Technology',
      category: 'Earnings',
      sentiment: 'Negative',
      potentialImpact: 'High',
      isMaterialEvent: false,
      aiSummaryProvider: 'deterministic',
    }),
    makeArticle({
      id: 'demo-tcs-3-rumor',
      title: 'Unverified chatroom post speculates on sudden TCS senior leadership exit',
      summary:
        'Unconfirmed social forum post circulating without exchange confirmation or named sources.',
      source: 'Social Forum Rumor',
      sourceUrl: 'https://example.invalid/unverified',
      sourceCredibilityScore: 25,
      isVerifiedSource: false,
      hour: 9,
      min: 40,
      tickers: ['TCS'],
      primaryTicker: 'TCS',
      sector: 'Information Technology',
      category: 'Management',
      sentiment: 'Negative',
      potentialImpact: 'Medium',
      isMaterialEvent: false,
      aiSummaryProvider: 'deterministic',
    }),
    makeArticle({
      id: 'demo-tcs-4',
      title: 'TCS expands European cloud modernization partnership with Nordic insurer',
      summary:
        'Routine multi-year infrastructure renewal announced earlier in the week with modest incremental annual contract value.',
      source: 'Business Standard',
      sourceUrl: 'https://www.business-standard.com/markets',
      sourceCredibilityScore: 88,
      isVerifiedSource: true,
      hour: 8,
      min: 45,
      tickers: ['TCS'],
      primaryTicker: 'TCS',
      sector: 'Information Technology',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'Low',
      isMaterialEvent: false,
      aiSummaryProvider: 'deterministic',
    }),

    // 2. RELIANCE — Positive corporate development (onset 10:20 IST)
    makeArticle({
      id: 'demo-ril-1',
      title: 'Reliance Industries announces ₹18,500 Cr green hydrogen electrolyzer joint venture',
      summary:
        'Reliance Industries Ltd. filed an exchange disclosure detailing a binding joint venture for gigawatt-scale electrolyzer manufacturing in Jamnagar with commercial commissioning slated ahead of schedule.',
      source: 'BSE Announcements',
      sourceUrl: 'https://www.bseindia.com/corporates/ann.html',
      sourceCredibilityScore: 98,
      isVerifiedSource: true,
      hour: 10,
      min: 5,
      tickers: ['RELIANCE'],
      primaryTicker: 'RELIANCE',
      sector: 'Energy',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'RELIANCE primary positive corporate development catalyst.',
    }),
    makeArticle({
      id: 'demo-ril-2',
      title: 'Reliance Jio subscriber additions hold steady in monthly telecom data release',
      summary:
        'Industry regulatory numbers confirm steady wireless net additions and stable ARPU trajectory for Reliance Jio.',
      source: 'Economic Times Markets',
      sourceUrl: 'https://economictimes.indiatimes.com/markets',
      sourceCredibilityScore: 88,
      isVerifiedSource: true,
      hour: 9,
      min: 20,
      tickers: ['RELIANCE', 'BHARTIARTL'],
      primaryTicker: 'RELIANCE',
      sector: 'Energy',
      category: 'Sector',
      sentiment: 'Positive',
      potentialImpact: 'Medium',
      isMaterialEvent: false,
      aiSummaryProvider: 'deterministic',
    }),

    // 3. INFY — Sector-driven decline (onset 09:55 IST)
    makeArticle({
      id: 'demo-infy-1',
      title: 'Nifty IT slides over 2.5% as US enterprise clients defer discretionary tech budgets',
      summary:
        'Indian Tier-1 IT exporters including Infosys, HCLTech, and Tech Mahindra declined sharply following cautious commentary from US enterprise software peers on Q4 IT discretionary spending.',
      source: 'Reuters India',
      sourceUrl: 'https://www.reuters.com/world/india/',
      sourceCredibilityScore: 94,
      isVerifiedSource: true,
      hour: 9,
      min: 40,
      tickers: ['INFY', 'HCLTECH', 'TECHM', 'LTIM', 'TCS'],
      primaryTicker: 'INFY',
      sector: 'Information Technology',
      category: 'Sector',
      sentiment: 'Negative',
      potentialImpact: 'High',
      isMaterialEvent: true,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'INFY sector-driven decline catalyst.',
    }),
    makeArticle({
      id: 'demo-infy-2',
      title: 'Infosys schedules board meeting next month for quarterly dividend consideration',
      summary:
        'Procedural exchange intimation regarding upcoming quarterly financial results calendar.',
      source: 'NSE Corporate Filings',
      sourceUrl: 'https://www.nseindia.com/',
      sourceCredibilityScore: 98,
      isVerifiedSource: true,
      hour: 9,
      min: 15,
      tickers: ['INFY'],
      primaryTicker: 'INFY',
      sector: 'Information Technology',
      category: 'Corporate Action',
      sentiment: 'Neutral',
      potentialImpact: 'Low',
      isMaterialEvent: false,
      aiSummaryProvider: 'deterministic',
    }),

    // 4. HDFCBANK — Small price movement (+0.38%)
    makeArticle({
      id: 'demo-hdfc-1',
      title: 'HDFC Bank continues branch expansion across Tier-2 cities in Q3',
      summary:
        'Routine operational update noting steady deposit mobilization across semi-urban branches without material guidance changes.',
      source: 'Livemint',
      sourceUrl: 'https://www.livemint.com/market',
      sourceCredibilityScore: 87,
      isVerifiedSource: true,
      hour: 9,
      min: 30,
      tickers: ['HDFCBANK'],
      primaryTicker: 'HDFCBANK',
      sector: 'Financial Services',
      category: 'Market Commentary',
      sentiment: 'Neutral',
      potentialImpact: 'Low',
      isMaterialEvent: false,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'HDFCBANK routine low-impact news during small price move.',
    }),

    // 5. ITC — No active catalyst (+0.45%, no material news)
    makeArticle({
      id: 'demo-itc-1',
      title: 'FMCG index trades flat ahead of rural monsoon sowing update',
      summary:
        'Broad sector wrap noting range-bound moves across packaged goods counters.',
      source: 'Business Standard',
      sourceUrl: 'https://www.business-standard.com/markets',
      sourceCredibilityScore: 88,
      isVerifiedSource: true,
      hour: 11,
      min: 5,
      tickers: ['HINDUNILVR', 'NESTLEIND'],
      primaryTicker: 'HINDUNILVR',
      sector: 'FMCG',
      category: 'Sector',
      sentiment: 'Neutral',
      potentialImpact: 'Low',
      isMaterialEvent: false,
      aiSummaryProvider: 'deterministic',
    }),

    // 6. SBIN — Macroeconomic catalyst (onset 10:15 IST)
    makeArticle({
      id: 'demo-sbin-1',
      title: 'RBI eases banking system liquidity via 50 bps CRR cut, lifting PSU lenders',
      summary:
        'The Reserve Bank of India announced a phased 50 bps reduction in the Cash Reserve Ratio, injecting durable liquidity and boosting net interest margin expectations for State Bank of India and PSU banking peers.',
      source: 'RBI Press Release',
      sourceUrl: 'https://www.rbi.org.in/',
      sourceCredibilityScore: 98,
      isVerifiedSource: true,
      hour: 10,
      min: 0,
      tickers: ['SBIN', 'BANKBARODA', 'PNB', 'ICICIBANK'],
      primaryTicker: 'SBIN',
      sector: 'Financial Services',
      category: 'Macro',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'SBIN primary macroeconomic catalyst from RBI press release.',
    }),

    // 7. TATAMOTORS — Multiple relevant catalysts (onset 09:50 IST)
    makeArticle({
      id: 'demo-tamo-1',
      title: 'Tata Motors reports 28% YoY jump in monthly domestic EV & passenger dispatches',
      summary:
        'Monthly wholesale numbers exceeded consensus estimates led by strong EV SUV demand and festive backlog clearance.',
      source: 'NSE Corporate Filings',
      sourceUrl: 'https://www.nseindia.com/',
      sourceCredibilityScore: 98,
      isVerifiedSource: true,
      hour: 9,
      min: 28,
      tickers: ['TATAMOTORS'],
      primaryTicker: 'TATAMOTORS',
      sector: 'Automobile',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'TATAMOTORS multiple relevant catalysts (1 of 3).',
    }),
    makeArticle({
      id: 'demo-tamo-2',
      title: 'Tata Motors subsidiary JLR raises FY26 EBIT margin guidance on mix improvement',
      summary:
        'Jaguar Land Rover reported higher Range Rover wholesale realizations and improved free cash flow conversion in its quarterly investor update.',
      source: 'Economic Times Markets',
      sourceUrl: 'https://economictimes.indiatimes.com/markets',
      sourceCredibilityScore: 88,
      isVerifiedSource: true,
      hour: 9,
      min: 40,
      tickers: ['TATAMOTORS'],
      primaryTicker: 'TATAMOTORS',
      sector: 'Automobile',
      category: 'Earnings',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'TATAMOTORS multiple relevant catalysts (2 of 3).',
    }),
    makeArticle({
      id: 'demo-tamo-3',
      title: 'Auto index outperforms as battery cell localization cuts input costs',
      summary:
        'Sector tailwinds from domestic EV cell supply agreements benefiting Tata Motors and M&M.',
      source: 'Livemint',
      sourceUrl: 'https://www.livemint.com/market',
      sourceCredibilityScore: 87,
      isVerifiedSource: true,
      hour: 9,
      min: 44,
      tickers: ['TATAMOTORS', 'M&M'],
      primaryTicker: 'TATAMOTORS',
      sector: 'Automobile',
      category: 'Sector',
      sentiment: 'Positive',
      potentialImpact: 'Medium',
      isMaterialEvent: false,
      aiSummaryProvider: 'deterministic',
    }),

    // 8. AXISBANK — Significant movement (-3.15% at 11:30 IST) WITHOUT identifiable public news
    // Deliberately ZERO articles matching AXISBANK so NewsLens triggers "No clear public news catalyst identified."

    // 9. WIPRO — Subsequent news coverage ONLY (onset 10:00 IST, article published AFTER at 11:45 IST)
    makeArticle({
      id: 'demo-wipro-post',
      title: 'Wipro slips nearly 3% in intraday trade amid broad IT selling pressure',
      summary:
        'Market commentary published nearly two hours after the initial 10:00 IST selloff, recapping intraday price action without introducing prior verified event evidence.',
      source: 'CNBC-TV18',
      sourceUrl: 'https://www.cnbctv18.com/market/',
      sourceCredibilityScore: 83,
      isVerifiedSource: true,
      hour: 11,
      min: 45,
      tickers: ['WIPRO'],
      primaryTicker: 'WIPRO',
      sector: 'Information Technology',
      category: 'Market Commentary',
      sentiment: 'Negative',
      potentialImpact: 'Medium',
      isMaterialEvent: false,
      earlierEvidenceVerified: false,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'WIPRO post-onset article excluded by temporal eligibility rule.',
    }),

    // 10. NTPC — Conflicting information (onset 10:10 IST)
    makeArticle({
      id: 'demo-ntpc-pos',
      title: 'NTPC commissions 1,200 MW solar-thermal hybrid capacity ahead of schedule',
      summary:
        'NTPC announced commercial operation of new renewable capacity in Rajasthan, boosting regulated equity base.',
      source: 'NSE Corporate Filings',
      sourceUrl: 'https://www.nseindia.com/',
      sourceCredibilityScore: 95,
      isVerifiedSource: true,
      hour: 9,
      min: 50,
      tickers: ['NTPC'],
      primaryTicker: 'NTPC',
      sector: 'Utilities & Power',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'NTPC conflicting positive catalyst.',
    }),
    makeArticle({
      id: 'demo-ntpc-neg',
      title: 'CERC draft consultation flags stricter merchant power tariff cap for thermal utilities',
      summary:
        'Draft regulatory paper proposes tighter peak-hour tariff ceilings, weighing on near-term merchant realization expectations for NTPC and peers.',
      source: 'Business Standard',
      sourceUrl: 'https://www.business-standard.com/markets',
      sourceCredibilityScore: 90,
      isVerifiedSource: true,
      hour: 10,
      min: 2,
      tickers: ['NTPC', 'POWERGRID', 'TATAPOWER'],
      primaryTicker: 'NTPC',
      sector: 'Utilities & Power',
      category: 'Regulatory',
      sentiment: 'Negative',
      potentialImpact: 'High',
      isMaterialEvent: true,
      aiSummaryProvider: 'deterministic',
      scenarioNote: 'NTPC conflicting negative regulatory catalyst.',
    }),

    // Additional realistic articles across NSE & BSE sectors (to reach ~55-60 sample articles)
    makeArticle({
      id: 'demo-zomato-1',
      title: 'Zomato quick-commerce arm Blinkit hits positive contribution margin across top 8 cities',
      summary: 'Operational disclosure highlights faster dark-store breakeven timelines and rising average order values.',
      source: 'Livemint',
      sourceUrl: 'https://www.livemint.com/market',
      sourceCredibilityScore: 87,
      isVerifiedSource: true,
      hour: 9,
      min: 50,
      tickers: ['ZOMATO'],
      primaryTicker: 'ZOMATO',
      sector: 'Telecom & Digital',
      category: 'Earnings',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-hal-1',
      title: 'HAL secures ₹24,000 Cr defence aircraft avionics and overhaul order',
      summary: 'Hindustan Aeronautics Ltd. received formal contract clearance for domestic aerospace fleet upgrades.',
      source: 'NSE Corporate Filings',
      sourceUrl: 'https://www.nseindia.com/',
      sourceCredibilityScore: 98,
      isVerifiedSource: true,
      hour: 9,
      min: 35,
      tickers: ['HAL', 'BEL'],
      primaryTicker: 'HAL',
      sector: 'Capital Goods & Infra',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-lt-1',
      title: 'Larsen & Toubro wins mega grid & metro infrastructure EPC packages worth ₹11,200 Cr',
      summary: 'L&T Heavy Civil and Power Transmission units booked large domestic and Middle East orders.',
      source: 'BSE Announcements',
      sourceUrl: 'https://www.bseindia.com/',
      sourceCredibilityScore: 98,
      isVerifiedSource: true,
      hour: 10,
      min: 5,
      tickers: ['LT'],
      primaryTicker: 'LT',
      sector: 'Capital Goods & Infra',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-sunpharma-1',
      title: 'Sun Pharma receives USFDA final approval for specialty dermatology formulation',
      summary: 'Regulatory clearance opens an addressable $480M US specialty market opportunity.',
      source: 'Reuters India',
      sourceUrl: 'https://www.reuters.com/world/india/',
      sourceCredibilityScore: 94,
      isVerifiedSource: true,
      hour: 10,
      min: 20,
      tickers: ['SUNPHARMA'],
      primaryTicker: 'SUNPHARMA',
      sector: 'Healthcare',
      category: 'Regulatory',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-tatasteel-1',
      title: 'Global HRC steel prices soften 3% on elevated Chinese export volumes',
      summary: 'Asian benchmark steel prices weakened, pressuring Indian ferrous metal producers Tata Steel and JSW Steel.',
      source: 'Economic Times Markets',
      sourceUrl: 'https://economictimes.indiatimes.com/markets',
      sourceCredibilityScore: 88,
      isVerifiedSource: true,
      hour: 10,
      min: 10,
      tickers: ['TATASTEEL', 'JSWSTEEL', 'HINDALCO'],
      primaryTicker: 'TATASTEEL',
      sector: 'Metals & Mining',
      category: 'Sector',
      sentiment: 'Negative',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-asianpaint-1',
      title: 'Asian Paints flags elevated competitive discounting in decorative coatings segment',
      summary: 'Channel checks point to higher dealer incentives weighing on gross margin expansion.',
      source: 'Business Standard',
      sourceUrl: 'https://www.business-standard.com/markets',
      sourceCredibilityScore: 88,
      isVerifiedSource: true,
      hour: 10,
      min: 15,
      tickers: ['ASIANPAINT'],
      primaryTicker: 'ASIANPAINT',
      sector: 'Consumer & Retail',
      category: 'Sector',
      sentiment: 'Negative',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-trent-1',
      title: 'Trent accelerates Zudio store rollout with 42 new outlets added this quarter',
      summary: 'Same-store sales growth remained resilient across tier-2 and metro clusters.',
      source: 'Livemint',
      sourceUrl: 'https://www.livemint.com/market',
      sourceCredibilityScore: 87,
      isVerifiedSource: true,
      hour: 9,
      min: 55,
      tickers: ['TRENT'],
      primaryTicker: 'TRENT',
      sector: 'Consumer & Retail',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-bharti-1',
      title: 'Bharti Airtel postpaid & enterprise fiber revenues beat quarterly estimates',
      summary: 'Mobile ARPU rose sequentially following tariff flow-through and steady 4G/5G upgrades.',
      source: 'Economic Times Markets',
      sourceUrl: 'https://economictimes.indiatimes.com/markets',
      sourceCredibilityScore: 88,
      isVerifiedSource: true,
      hour: 9,
      min: 50,
      tickers: ['BHARTIARTL'],
      primaryTicker: 'BHARTIARTL',
      sector: 'Telecom & Digital',
      category: 'Earnings',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-mm-1',
      title: 'M&M SUV booking backlog rises 18% led by new electric origin models',
      summary: 'Dealer inventory remains lean across key utility vehicle nameplates.',
      source: 'Moneycontrol',
      sourceUrl: 'https://www.moneycontrol.com/',
      sourceCredibilityScore: 84,
      isVerifiedSource: true,
      hour: 9,
      min: 45,
      tickers: ['M&M'],
      primaryTicker: 'M&M',
      sector: 'Automobile',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
    makeArticle({
      id: 'demo-ongc-1',
      title: 'ONGC advances deepwater Krishna-Godavari block output ramp-up',
      summary: 'Additional crude and natural gas production slated to improve upstream realizations.',
      source: 'PTI Financial',
      sourceUrl: 'https://www.ptinews.com/',
      sourceCredibilityScore: 90,
      isVerifiedSource: true,
      hour: 10,
      min: 25,
      tickers: ['ONGC', 'BPCL', 'IOC'],
      primaryTicker: 'ONGC',
      sector: 'Energy',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'Medium',
      isMaterialEvent: false,
    }),
    makeArticle({
      id: 'demo-bel-1',
      title: 'Bharat Electronics bags radar subsystem orders from defence PSU consortium',
      summary: 'Order book visibility strengthens across naval and air-defence electronics.',
      source: 'NSE Corporate Filings',
      sourceUrl: 'https://www.nseindia.com/',
      sourceCredibilityScore: 98,
      isVerifiedSource: true,
      hour: 9,
      min: 42,
      tickers: ['BEL'],
      primaryTicker: 'BEL',
      sector: 'Capital Goods & Infra',
      category: 'Corporate Action',
      sentiment: 'Positive',
      potentialImpact: 'High',
      isMaterialEvent: true,
    }),
  ];

  // Add realistic contextual articles for additional stocks so feed reaches ~55+ stories
  const extraSpecs: Array<{
    ticker: string;
    sector: string;
    title: string;
    category: NewsArticle['category'];
    sentiment: NewsArticle['sentiment'];
    impact: NewsArticle['potentialImpact'];
    source: string;
    hour: number;
    min: number;
  }> = [
    { ticker: 'HCLTECH', sector: 'Information Technology', title: 'HCLTech engineering R&D deals steady despite soft European manufacturing demand', category: 'Sector', sentiment: 'Negative', impact: 'Medium', source: 'Livemint', hour: 10, min: 0 },
    { ticker: 'TECHM', sector: 'Information Technology', title: 'Tech Mahindra telecom vertical recovery pushed out by one quarter', category: 'Earnings', sentiment: 'Negative', impact: 'High', source: 'Business Standard', hour: 10, min: 5 },
    { ticker: 'LTIM', sector: 'Information Technology', title: 'LTIMindtree launches AI-assisted legacy migration accelerator for banking clients', category: 'Corporate Action', sentiment: 'Positive', impact: 'Low', source: 'Moneycontrol', hour: 11, min: 15 },
    { ticker: 'ICICIBANK', sector: 'Financial Services', title: 'ICICI Bank maintains low credit-cost trajectory on granular retail book', category: 'Earnings', sentiment: 'Positive', impact: 'Medium', source: 'Economic Times Markets', hour: 10, min: 30 },
    { ticker: 'KOTAKBANK', sector: 'Financial Services', title: 'Kotak Mahindra Bank updates digital onboarding workflow timeline', category: 'Regulatory', sentiment: 'Neutral', impact: 'Medium', source: 'Business Standard', hour: 11, min: 0 },
    { ticker: 'BANKBARODA', sector: 'Financial Services', title: 'Bank of Baroda rallies alongside PSU peers after RBI liquidity easing', category: 'Macro', sentiment: 'Positive', impact: 'High', source: 'CNBC-TV18', hour: 10, min: 12 },
    { ticker: 'PNB', sector: 'Financial Services', title: 'PNB treasury gains expected to rise as sovereign 10Y bond yields soften', category: 'Macro', sentiment: 'Positive', impact: 'Medium', source: 'Livemint', hour: 10, min: 14 },
    { ticker: 'MARUTI', sector: 'Automobile', title: 'Maruti Suzuki CNG model share reaches 32% of total passenger bookings', category: 'Corporate Action', sentiment: 'Positive', impact: 'Medium', source: 'PTI Financial', hour: 10, min: 28 },
    { ticker: 'BAJAJ-AUTO', sector: 'Automobile', title: 'Bajaj Auto export dispatches stabilize across Latin America and Africa', category: 'Market Commentary', sentiment: 'Neutral', impact: 'Low', source: 'Moneycontrol', hour: 11, min: 20 },
    { ticker: 'CIPLA', sector: 'Healthcare', title: 'Cipla expands respiratory inhaler manufacturing capacity in Indore SEZ', category: 'Corporate Action', sentiment: 'Positive', impact: 'Medium', source: 'BSE Announcements', hour: 10, min: 45 },
    { ticker: 'DRREDDY', sector: 'Healthcare', title: "Dr. Reddy's notes minor pricing erosion in US generic base portfolio", category: 'Sector', sentiment: 'Negative', impact: 'Low', source: 'Reuters India', hour: 11, min: 10 },
    { ticker: 'JSWSTEEL', sector: 'Metals & Mining', title: 'JSW Steel Vijayanagar blast furnace maintenance scheduled for 12 days', category: 'Corporate Action', sentiment: 'Negative', impact: 'Medium', source: 'NSE Corporate Filings', hour: 10, min: 12 },
    { ticker: 'HINDALCO', sector: 'Metals & Mining', title: 'LME aluminium inventory rise caps Hindalco upside in morning trade', category: 'Sector', sentiment: 'Negative', impact: 'Medium', source: 'Economic Times Markets', hour: 10, min: 18 },
    { ticker: 'POWERGRID', sector: 'Utilities & Power', title: 'Power Grid declared successful bidder for inter-state transmission project', category: 'Corporate Action', sentiment: 'Positive', impact: 'Medium', source: 'NSE Corporate Filings', hour: 10, min: 16 },
    { ticker: 'ADANIPORTS', sector: 'Capital Goods & Infra', title: 'Adani Ports monthly cargo throughput rises 11% YoY on container growth', category: 'Corporate Action', sentiment: 'Positive', impact: 'Medium', source: 'BSE Announcements', hour: 10, min: 35 },
    { ticker: 'COALINDIA', sector: 'Energy', title: 'Coal India offtake volume rises modestly on steady thermal power dispatch', category: 'Corporate Action', sentiment: 'Positive', impact: 'Low', source: 'PTI Financial', hour: 11, min: 25 },
    { ticker: 'TITAN', sector: 'Consumer & Retail', title: 'Spot gold volatility tempers near-term jewellery footfall commentary', category: 'Sector', sentiment: 'Negative', impact: 'Medium', source: 'Livemint', hour: 11, min: 5 },
    { ticker: 'BAJFINANCE', sector: 'Financial Services', title: 'Bajaj Finance AUM growth remains steady in quarterly business update', category: 'Earnings', sentiment: 'Positive', impact: 'Medium', source: 'NSE Corporate Filings', hour: 9, min: 38 },
    { ticker: 'DIXON', sector: 'Consumer & Retail', title: 'Dixon Technologies signs EMS smartphone assembly expansion agreement', category: 'Corporate Action', sentiment: 'Positive', impact: 'High', source: 'BSE Announcements', hour: 9, min: 52 },
    { ticker: 'INDIGO', sector: 'Capital Goods & Infra', title: 'Aviation turbine fuel price revision provides margin relief for IndiGo', category: 'Macro', sentiment: 'Positive', impact: 'Medium', source: 'Economic Times Markets', hour: 10, min: 40 },
    { ticker: 'ADANIGREEN', sector: 'Utilities & Power', title: 'Adani Green operationalizes additional 300 MW wind capacity in Khavda', category: 'Corporate Action', sentiment: 'Positive', impact: 'Medium', source: 'NSE Corporate Filings', hour: 10, min: 22 },
    { ticker: 'ULTRACEMCO', sector: 'Metals & Materials', title: 'Cement dealers report gradual price stabilization across Western markets', category: 'Sector', sentiment: 'Positive', impact: 'Low', source: 'Business Standard', hour: 11, min: 30 },
    { ticker: 'HINDUNILVR', sector: 'FMCG', title: 'HUL rural volume recovery tracks gradual FMCG restocking cycle', category: 'Sector', sentiment: 'Neutral', impact: 'Low', source: 'Livemint', hour: 10, min: 50 },
    { ticker: 'APOLLOHOSP', sector: 'Healthcare', title: 'Apollo Hospitals occupancy rate improves on higher surgical case mix', category: 'Earnings', sentiment: 'Positive', impact: 'Medium', source: 'Moneycontrol', hour: 10, min: 55 },
    { ticker: 'SUZLON', sector: 'Utilities & Power', title: 'Suzlon Energy wins 250 MW wind turbine supply order from domestic IPP', category: 'Corporate Action', sentiment: 'Positive', impact: 'High', source: 'BSE Announcements', hour: 9, min: 48 },
    { ticker: 'YESBANK', sector: 'Financial Services', title: 'Yes Bank board approves routine annual capital-raising enabling resolution', category: 'Corporate Action', sentiment: 'Neutral', impact: 'Low', source: 'BSE Announcements', hour: 11, min: 18 },
    { ticker: 'VEDL', sector: 'Metals & Mining', title: 'Vedanta zinc and aluminium production rises 4% sequentially in Q3 update', category: 'Corporate Action', sentiment: 'Positive', impact: 'Medium', source: 'NSE Corporate Filings', hour: 10, min: 4 },
    { ticker: 'NESTLEIND', sector: 'FMCG', title: 'Coffee and cocoa input inflation keeps packaged food margin outlook cautious', category: 'Macro', sentiment: 'Negative', impact: 'Low', source: 'Business Standard', hour: 11, min: 35 },
    { ticker: 'PERSISTENT', sector: 'Information Technology', title: 'Persistent Systems healthcare digital deal pipeline remains resilient', category: 'Earnings', sentiment: 'Positive', impact: 'Medium', source: 'Economic Times Markets', hour: 10, min: 27 },
    { ticker: 'RVNL', sector: 'Capital Goods & Infra', title: 'RVNL emerges lowest bidder for ₹1,450 Cr railway electrification tender', category: 'Corporate Action', sentiment: 'Positive', impact: 'Medium', source: 'NSE Corporate Filings', hour: 10, min: 15 },
    { ticker: 'MAZDOCK', sector: 'Capital Goods & Infra', title: 'Mazagon Dock advances coastal patrol vessel delivery milestone', category: 'Corporate Action', sentiment: 'Positive', impact: 'Medium', source: 'BSE Announcements', hour: 10, min: 32 },
  ];

  extraSpecs.forEach((item, idx) => {
    articles.push(
      makeArticle({
        id: `demo-extra-${idx + 1}`,
        title: item.title,
        summary: `${item.title}. Automated demonstration record aligned with ${item.sector} sector dynamics.`,
        source: item.source,
        sourceUrl: 'https://www.nseindia.com/',
        sourceCredibilityScore: item.source.includes('NSE') || item.source.includes('BSE') ? 98 : 86,
        isVerifiedSource: true,
        hour: item.hour,
        min: item.min,
        tickers: [item.ticker],
        primaryTicker: item.ticker,
        sector: item.sector,
        category: item.category,
        sentiment: item.sentiment,
        potentialImpact: item.impact,
        isMaterialEvent: item.impact === 'High',
      })
    );
  });

  return articles;
}

export function buildDemoSnapshot(stockMaster: StockMaster[] = INITIAL_STOCK_MASTER) {
  const quotes: Record<string, MarketQuote> = {};
  const barsByTicker: Record<string, OhlcvBar[]> = {};

  for (const stock of stockMaster) {
    const { bars, quote } = generateDemoBarsForStock(stock);
    quotes[stock.ticker] = quote;
    barsByTicker[stock.ticker] = bars;
  }

  return {
    indices: generateDemoIndices(),
    quotes,
    barsByTicker,
    articles: generateDemoNewsArticles(),
  };
}
