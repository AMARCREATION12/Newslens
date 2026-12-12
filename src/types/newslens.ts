export type ResearchMode = 'demo' | 'public_live' | 'private_local';
export type Exchange = 'NSE' | 'BSE';
export type Sentiment = 'Positive' | 'Negative' | 'Neutral' | 'Mixed';
export type ImpactLevel = 'High' | 'Medium' | 'Low';
export type RelevanceBand = 'High' | 'Medium' | 'Low';

export type NewsCategory =
  | 'Earnings'
  | 'Corporate Action'
  | 'Macro'
  | 'Sector'
  | 'Regulatory'
  | 'Management'
  | 'Market Commentary';

export type CatalystState =
  | 'identified'
  | 'conflicting'
  | 'no_clear_catalyst'
  | 'small_movement'
  | 'unavailable';

export interface StockMaster {
  ticker: string;
  bseCode?: string;
  isin: string;
  companyName: string;
  exchange: Exchange;
  sector: string;
  industry: string;
  aliases: string[];
  listingStatus: 'ACTIVE' | 'SUSPENDED';
  marketCapCr?: number;
  scenarioTag?: string;
}

export interface OhlcvBar {
  time: number; // Unix epoch seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketQuote {
  ticker: string;
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  dataSource: string;
  isSimulated: boolean;
  isDelayed: boolean;
  updatedAt: string;
  freshnessStatus: 'fresh' | 'delayed' | 'stale' | 'unavailable';
}

export interface MovementThresholds {
  dailyPct: number;
  sudden15mPct: number;
}

export interface MovementAnalysis {
  hasSignificantMove: boolean;
  dailyChangePct: number;
  sudden15mChangePct: number;
  movementDirection: 'up' | 'down' | 'flat';
  movementOnsetIso: string | null;
  movementOnsetTimeSec: number | null;
  thresholdsUsed: MovementThresholds;
  triggerReason: string;
}

export interface NewsArticle {
  id: string;
  title: string;
  summary: string;
  oneLineSummary: string;
  source: string;
  sourceUrl: string;
  sourceCredibilityScore: number; // 0-100
  isVerifiedSource: boolean;
  publishedAt: string;
  publishedTimeSec: number;
  tickers: string[];
  primaryTicker: string;
  sector: string;
  category: NewsCategory;
  sentiment: Sentiment;
  potentialImpact: ImpactLevel;
  isMaterialEvent: boolean;
  aiSummaryProvider?: 'gemini' | 'deterministic';
  duplicateClusterId?: string;
  earlierEvidenceVerified?: boolean;
  isSimulated?: boolean;
  scenarioNote?: string;
}

export interface CatalystEligibility {
  eligibleAsPrimary: boolean;
  exclusionReason?: string;
  publishedBeforeOnset: boolean;
  relationToOnset:
    | 'before_onset'
    | 'during_move'
    | 'after_onset'
    | 'no_significant_move';
}

export interface RankedNewsItem extends NewsArticle {
  companyRelevance: number;
  temporalRelevance: number;
  sourceCredibility: number;
  catalystSignificance: number;
  relevanceScore: number;
  relevanceBand: RelevanceBand;
  eligibility: CatalystEligibility;
  priceBeforeMove?: number;
  priceAfterMove?: number;
  moveDeltaPct?: number;
}

export interface RootCauseBreakdown {
  companySpecific: string;
  sectorContext: string;
  marketContext: string;
  macroContext: string;
  corporateActions: string;
  timestampAssessment: string;
  confidenceNote: string;
}

export interface NewsLensAssessment {
  ticker: string;
  dynamicHeading: string;
  state: CatalystState;
  primaryCatalyst: RankedNewsItem | null;
  conflictingCatalysts: RankedNewsItem[];
  rankedFeed: RankedNewsItem[];
  excludedCount: number;
  deduplicatedCount: number;
  movement: MovementAnalysis;
  rootCause: RootCauseBreakdown;
  disclaimer: string;
}

export interface MarketIndex {
  symbol: string;
  name: string;
  value: number;
  change: number;
  changePct: number;
  isSimulated: boolean;
  updatedAt: string;
}

export interface SectorHeatmapItem {
  sector: string;
  avgChangePct: number;
  advancers: number;
  decliners: number;
  activeCatalysts: number;
  topMoverTicker: string;
  topMoverPct: number;
  stockCount: number;
}

export interface SourceHealth {
  id: string;
  name: string;
  type: 'GDELT' | 'RSS' | 'STOCK_MASTER' | 'GEMINI' | 'MARKET_DATA';
  status: 'healthy' | 'degraded' | 'rate_limited' | 'standby';
  lastRunAt: string;
  itemsFetched: number;
  itemsDeduplicated: number;
  licenseNote: string;
  errorMessage?: string;
}

export interface AnalyticsEvent {
  id: string;
  eventType:
    | 'widget_impression'
    | 'widget_open'
    | 'news_click'
    | 'chart_interaction'
    | 'watchlist_catalyst_click'
    | 'feedback_submit';
  ticker?: string;
  articleId?: string;
  metadata?: Record<string, string | number | boolean>;
  timestamp: string;
}

export interface NotificationItem {
  id: string;
  ticker: string;
  title: string;
  detail: string;
  severity: 'info' | 'high' | 'warning';
  timestamp: string;
  read: boolean;
}

export interface UserPreferences {
  theme: 'dark' | 'light';
  researchMode: ResearchMode;
  dailyThresholdPct: number;
  sudden15mThresholdPct: number;
  alertsEnabled: boolean;
  minAlertRelevance: number;
  alertOnWatchlistOnly: boolean;
  simulateStaleData: boolean;
  simulateErrorState: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
}
