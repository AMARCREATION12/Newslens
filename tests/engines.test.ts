import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INITIAL_STOCK_MASTER } from '../src/data/stockMaster.ts';
import { buildDemoSnapshot } from '../src/data/demoDataset.ts';
import { detectPriceMovement } from '../src/engines/movementDetection.ts';
import { evaluateStockCatalysts, computeRelevanceScore } from '../src/engines/rankingEngine.ts';
import { deduplicateArticles, identifyCompaniesInText } from '../src/engines/nlpEngine.ts';

test('Relevance formula weights and bands match PRD V1.0', () => {
  const high = computeRelevanceScore({
    companyRelevance: 96,
    temporalRelevance: 95,
    sourceCredibility: 98,
    catalystSignificance: 95,
  });
  assert.ok(high.score >= 95.9 && high.score <= 96.0);
  assert.equal(high.band, 'High');

  const low = computeRelevanceScore({
    companyRelevance: 30,
    temporalRelevance: 30,
    sourceCredibility: 30,
    catalystSignificance: 30,
  });
  assert.equal(low.band, 'Low');
});

test('All 10 PRD V1.0 fictional scenarios resolve to expected catalyst states', () => {
  const demo = buildDemoSnapshot(INITIAL_STOCK_MASTER);
  const nifty = demo.indices.find((i) => i.symbol === 'NIFTY 50');

  const evaluate = (ticker: string) => {
    const stock = INITIAL_STOCK_MASTER.find((s) => s.ticker === ticker)!;
    const quote = demo.quotes[ticker];
    const bars = demo.barsByTicker[ticker];
    const movement = detectPriceMovement(bars, quote.prevClose);
    return evaluateStockCatalysts({
      stock,
      quote,
      bars,
      movement,
      articles: demo.articles,
      sectorAvgPct: 0,
      niftyIndex: nifty,
    });
  };

  assert.equal(evaluate('TCS').state, 'identified');
  assert.equal(evaluate('TCS').primaryCatalyst?.sentiment, 'Negative');
  assert.equal(evaluate('RELIANCE').state, 'identified');
  assert.equal(evaluate('RELIANCE').primaryCatalyst?.sentiment, 'Positive');
  assert.equal(evaluate('INFY').state, 'identified');
  assert.equal(evaluate('HDFCBANK').state, 'small_movement');
  assert.equal(evaluate('ITC').state, 'small_movement');
  assert.equal(evaluate('SBIN').state, 'identified');
  assert.equal(evaluate('TATAMOTORS').state, 'identified');
  assert.equal(evaluate('AXISBANK').state, 'no_clear_catalyst');
  assert.equal(evaluate('WIPRO').state, 'no_clear_catalyst');
  assert.equal(evaluate('NTPC').state, 'conflicting');
});

test('Entity recognition and deduplication handle aliases and duplicates', () => {
  const matched = identifyCompaniesInText('RIL and Tata Consultancy announce update', INITIAL_STOCK_MASTER);
  assert.ok(matched.includes('RELIANCE'));
  assert.ok(matched.includes('TCS'));

  const demo = buildDemoSnapshot(INITIAL_STOCK_MASTER);
  const tcsArticles = demo.articles.filter((a) => a.primaryTicker === 'TCS');
  const { unique, duplicateCount } = deduplicateArticles(tcsArticles);
  assert.ok(duplicateCount >= 1);
  assert.ok(unique.length < tcsArticles.length);
});
