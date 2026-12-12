import {
  CatalystEligibility,
  CatalystState,
  MarketIndex,
  MarketQuote,
  MovementAnalysis,
  NewsArticle,
  NewsLensAssessment,
  OhlcvBar,
  RankedNewsItem,
  RelevanceBand,
  RootCauseBreakdown,
  StockMaster,
} from '../types/newslens.ts';
import { deduplicateArticles } from './nlpEngine.ts';

/**
 * PRD V1.0 Relevance Ranking Formula:
 * Relevance Score =
 *   0.35 * Company Relevance
 * + 0.30 * Temporal Relevance
 * + 0.20 * Source Credibility
 * + 0.15 * Catalyst Significance
 */
export function computeRelevanceScore(params: {
  companyRelevance: number;
  temporalRelevance: number;
  sourceCredibility: number;
  catalystSignificance: number;
}): { score: number; band: RelevanceBand } {
  const raw =
    0.35 * clamp100(params.companyRelevance) +
    0.3 * clamp100(params.temporalRelevance) +
    0.2 * clamp100(params.sourceCredibility) +
    0.15 * clamp100(params.catalystSignificance);

  const score = Number(raw.toFixed(1));
  const band: RelevanceBand = score >= 80 ? 'High' : score >= 60 ? 'Medium' : 'Low';
  return { score, band };
}

export function evaluateStockCatalysts(params: {
  stock: StockMaster;
  quote: MarketQuote;
  bars: OhlcvBar[];
  movement: MovementAnalysis;
  articles: NewsArticle[];
  sectorAvgPct: number;
  niftyIndex?: MarketIndex;
}): NewsLensAssessment {
  const { stock, quote, bars, movement, articles, sectorAvgPct, niftyIndex } = params;

  // Step 1: Filter candidate articles mentioning this stock or its sector
  const candidates = articles.filter(
    (a) =>
      a.primaryTicker === stock.ticker ||
      a.tickers.includes(stock.ticker) ||
      (a.category === 'Sector' && a.sector === stock.sector) ||
      (a.category === 'Macro' && a.tickers.includes(stock.ticker))
  );

  // Step 2: Deduplicate clustered stories
  const { unique, duplicateCount } = deduplicateArticles(candidates);

  let excludedCount = 0;

  // Step 3: Score and evaluate hard eligibility checks
  const rankedFeed: RankedNewsItem[] = unique
    .map((article) => {
      const companyRelevance = computeCompanyRelevance(article, stock);
      const { temporalRelevance, relationToOnset, publishedBeforeOnset } =
        computeTemporalRelevance(article, movement, bars);
      const sourceCredibility = clamp100(article.sourceCredibilityScore);
      const catalystSignificance = computeCatalystSignificance(article);

      const { score, band } = computeRelevanceScore({
        companyRelevance,
        temporalRelevance,
        sourceCredibility,
        catalystSignificance,
      });

      const eligibility = checkPrimaryEligibility({
        article,
        companyRelevance,
        sourceCredibility,
        publishedBeforeOnset,
        relationToOnset,
        movement,
      });

      if (!eligibility.eligibleAsPrimary) {
        excludedCount++;
      }

      const { beforePrice, afterPrice, deltaPct } = computeBeforeAfterPrices(
        bars,
        article.publishedTimeSec
      );

      return {
        ...article,
        companyRelevance,
        temporalRelevance,
        sourceCredibility,
        catalystSignificance,
        relevanceScore: score,
        relevanceBand: band,
        eligibility,
        priceBeforeMove: beforePrice,
        priceAfterMove: afterPrice,
        moveDeltaPct: deltaPct,
      };
    })
    .sort((a, b) => b.relevanceScore - a.relevanceScore);

  const eligibleCatalysts = rankedFeed.filter(
    (item) => item.eligibility.eligibleAsPrimary && item.relevanceScore >= 60
  );

  // Check for conflicting catalysts (e.g., strong Positive and strong Negative high-relevance items)
  const positiveHigh = eligibleCatalysts.filter((c) => c.sentiment === 'Positive');
  const negativeHigh = eligibleCatalysts.filter((c) => c.sentiment === 'Negative');

  let state: CatalystState = 'no_clear_catalyst';
  let primaryCatalyst: RankedNewsItem | null = null;
  let conflictingCatalysts: RankedNewsItem[] = [];

  if (quote.freshnessStatus === 'unavailable') {
    state = 'unavailable';
  } else if (!movement.hasSignificantMove) {
    state = 'small_movement';
    primaryCatalyst = eligibleCatalysts[0] ?? null;
  } else if (
    positiveHigh.length > 0 &&
    negativeHigh.length > 0 &&
    Math.abs(positiveHigh[0].relevanceScore - negativeHigh[0].relevanceScore) <= 12
  ) {
    state = 'conflicting';
    primaryCatalyst = eligibleCatalysts[0];
    conflictingCatalysts = [positiveHigh[0], negativeHigh[0]];
  } else if (eligibleCatalysts.length > 0) {
    state = 'identified';
    primaryCatalyst = eligibleCatalysts[0];
  } else {
    state = movement.hasSignificantMove ? 'no_clear_catalyst' : 'small_movement';
  }

  const dynamicHeading = buildDynamicHeading(stock.ticker, movement, state);

  const rootCause = buildRootCauseBreakdown({
    stock,
    quote,
    movement,
    state,
    primaryCatalyst,
    conflictingCatalysts,
    sectorAvgPct,
    niftyIndex,
  });

  return {
    ticker: stock.ticker,
    dynamicHeading,
    state,
    primaryCatalyst,
    conflictingCatalysts,
    rankedFeed,
    excludedCount,
    deduplicatedCount: duplicateCount,
    movement,
    rootCause,
    disclaimer:
      'Contextual intelligence only. NewsLens does not issue buy, sell, hold, or price prediction recommendations, and temporal proximity does not establish causation.',
  };
}

function computeCompanyRelevance(article: NewsArticle, stock: StockMaster): number {
  if (article.primaryTicker === stock.ticker) return 96;
  if (article.tickers.includes(stock.ticker)) return 82;
  if (article.category === 'Sector' && article.sector === stock.sector) return 72;
  if (article.category === 'Macro') return 58;
  return 25;
}

function computeTemporalRelevance(
  article: NewsArticle,
  movement: MovementAnalysis,
  bars: OhlcvBar[]
): {
  temporalRelevance: number;
  publishedBeforeOnset: boolean;
  relationToOnset: CatalystEligibility['relationToOnset'];
} {
  if (!movement.hasSignificantMove || !movement.movementOnsetTimeSec) {
    const latestTime = bars[bars.length - 1]?.time ?? article.publishedTimeSec;
    const hoursDiff = Math.abs(latestTime - article.publishedTimeSec) / 3600;
    return {
      temporalRelevance: Math.max(35, Math.round(85 - hoursDiff * 6)),
      publishedBeforeOnset: true,
      relationToOnset: 'no_significant_move',
    };
  }

  const diffMinutes = (movement.movementOnsetTimeSec - article.publishedTimeSec) / 60;

  if (diffMinutes >= 0 && diffMinutes <= 45) {
    // Published shortly BEFORE movement onset (strongest temporal alignment)
    return {
      temporalRelevance: 95,
      publishedBeforeOnset: true,
      relationToOnset: 'before_onset',
    };
  }
  if (diffMinutes > 45 && diffMinutes <= 240) {
    return {
      temporalRelevance: 82,
      publishedBeforeOnset: true,
      relationToOnset: 'before_onset',
    };
  }
  // Published AFTER movement onset
  return {
    temporalRelevance: article.earlierEvidenceVerified ? 78 : 28,
    publishedBeforeOnset: false,
    relationToOnset: 'after_onset',
  };
}

function computeCatalystSignificance(article: NewsArticle): number {
  const baseByImpact =
    article.potentialImpact === 'High'
      ? 88
      : article.potentialImpact === 'Medium'
      ? 68
      : 42;
  const catBoost =
    article.category === 'Earnings' || article.category === 'Regulatory'
      ? 7
      : article.category === 'Corporate Action' || article.category === 'Macro'
      ? 4
      : 0;
  return Math.min(100, baseByImpact + catBoost);
}

function checkPrimaryEligibility(params: {
  article: NewsArticle;
  companyRelevance: number;
  sourceCredibility: number;
  publishedBeforeOnset: boolean;
  relationToOnset: CatalystEligibility['relationToOnset'];
  movement: MovementAnalysis;
}): CatalystEligibility {
  const {
    article,
    companyRelevance,
    sourceCredibility,
    publishedBeforeOnset,
    relationToOnset,
    movement,
  } = params;

  if (!article.isVerifiedSource || sourceCredibility < 55) {
    return {
      eligibleAsPrimary: false,
      exclusionReason: 'Excluded: Unverified or low-credibility source',
      publishedBeforeOnset,
      relationToOnset,
    };
  }

  if (companyRelevance < 45) {
    return {
      eligibleAsPrimary: false,
      exclusionReason: 'Excluded: Insufficient company-specific relevance',
      publishedBeforeOnset,
      relationToOnset,
    };
  }

  if (
    movement.hasSignificantMove &&
    relationToOnset === 'after_onset' &&
    !article.earlierEvidenceVerified
  ) {
    return {
      eligibleAsPrimary: false,
      exclusionReason:
        'Excluded as primary cause: Published after movement onset without earlier verified event evidence',
      publishedBeforeOnset: false,
      relationToOnset,
    };
  }

  return {
    eligibleAsPrimary: true,
    publishedBeforeOnset,
    relationToOnset,
  };
}

function computeBeforeAfterPrices(
  bars: OhlcvBar[],
  articleTimeSec: number
): { beforePrice?: number; afterPrice?: number; deltaPct?: number } {
  if (bars.length < 2) return {};
  let idx = bars.findIndex((b) => b.time >= articleTimeSec);
  if (idx < 0) idx = bars.length - 1;
  const beforeIdx = Math.max(0, idx - 1);
  const afterIdx = Math.min(bars.length - 1, idx + 3);
  const beforePrice = bars[beforeIdx].close;
  const afterPrice = bars[afterIdx].close;
  const deltaPct = Number((((afterPrice - beforePrice) / beforePrice) * 100).toFixed(2));
  return { beforePrice, afterPrice, deltaPct };
}

function buildDynamicHeading(
  ticker: string,
  movement: MovementAnalysis,
  state: CatalystState
): string {
  if (state === 'small_movement') {
    return `${ticker}: Routine Trading Session`;
  }
  if (state === 'conflicting') {
    return `Why is ${ticker} volatile? (Conflicting Catalysts)`;
  }
  if (state === 'no_clear_catalyst') {
    return movement.movementDirection === 'down'
      ? `Why is ${ticker} falling?`
      : movement.movementDirection === 'up'
      ? `Why is ${ticker} rising?`
      : `${ticker} Movement Context`;
  }
  if (movement.movementDirection === 'down') return `Why is ${ticker} falling?`;
  if (movement.movementDirection === 'up') return `Why is ${ticker} rising?`;
  return `What is moving ${ticker}?`;
}

function buildRootCauseBreakdown(params: {
  stock: StockMaster;
  quote: MarketQuote;
  movement: MovementAnalysis;
  state: CatalystState;
  primaryCatalyst: RankedNewsItem | null;
  conflictingCatalysts: RankedNewsItem[];
  sectorAvgPct: number;
  niftyIndex?: MarketIndex;
}): RootCauseBreakdown {
  const {
    stock,
    quote,
    movement,
    state,
    primaryCatalyst,
    conflictingCatalysts,
    sectorAvgPct,
    niftyIndex,
  } = params;

  const companySpecific =
    state === 'no_clear_catalyst'
      ? `No verified company-specific announcement or filing found prior to ${stock.ticker}'s ${quote.changePct >= 0 ? '+' : ''}${quote.changePct.toFixed(2)}% move.`
      : state === 'conflicting'
      ? `Mixed company catalysts detected (${conflictingCatalysts.map((c) => c.sentiment).join(' vs ')}): ${primaryCatalyst?.oneLineSummary ?? ''}`
      : primaryCatalyst
      ? `${primaryCatalyst.category} catalyst (${primaryCatalyst.relevanceScore}/100 relevance): ${primaryCatalyst.oneLineSummary}`
      : `No material company-level catalyst above relevance threshold.`;

  const sectorContext = `${stock.sector} peers are averaging ${sectorAvgPct >= 0 ? '+' : ''}${sectorAvgPct.toFixed(2)}% today${
    Math.abs(sectorAvgPct) >= 1.2
      ? ' — indicating a broad sector-wide move.'
      : ' — sector backdrop remains relatively contained.'
  }`;

  const marketContext = niftyIndex
    ? `${niftyIndex.name} is at ${niftyIndex.value.toLocaleString('en-IN')} (${niftyIndex.changePct >= 0 ? '+' : ''}${niftyIndex.changePct.toFixed(2)}%).`
    : 'Broader benchmark context unavailable.';

  const macroContext =
    primaryCatalyst?.category === 'Macro'
      ? `Macro driver identified: ${primaryCatalyst.title}`
      : 'No overriding domestic macro release linked specifically to this move.';

  const corporateActions =
    primaryCatalyst?.category === 'Corporate Action'
      ? `Active corporate action/announcement: ${primaryCatalyst.title}`
      : 'No new corporate action filing (dividend/split/M&A) triggered in the current window.';

  const timestampAssessment = movement.movementOnsetIso
    ? primaryCatalyst
      ? `Movement onset recorded at ${formatIstTime(movement.movementOnsetIso)}; primary catalyst published ${
          primaryCatalyst.eligibility.publishedBeforeOnset ? 'prior to / at' : 'after'
        } onset (${formatIstTime(primaryCatalyst.publishedAt)}).`
      : `Movement onset recorded at ${formatIstTime(movement.movementOnsetIso)}; all post-onset commentary excluded from causal attribution.`
    : 'No abnormal intraday threshold breach detected.';

  const confidenceNote =
    state === 'no_clear_catalyst'
      ? 'Insufficient verified public evidence — displaying explicit non-fabrication fallback.'
      : state === 'conflicting'
      ? 'Conflicting reports carry comparable relevance scores; review both sources before interpreting price action.'
      : 'Signals indicate informational correlation only and do not constitute investment advice.';

  return {
    companySpecific,
    sectorContext,
    marketContext,
    macroContext,
    corporateActions,
    timestampAssessment,
    confidenceNote,
  };
}

function formatIstTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }) + ' IST';
  } catch {
    return iso;
  }
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, n));
}
