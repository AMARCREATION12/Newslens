import {
  ImpactLevel,
  NewsArticle,
  NewsCategory,
  Sentiment,
  StockMaster,
} from '../types/newslens.ts';

const POSITIVE_WORDS = [
  'surge',
  'rally',
  'profit jump',
  'beat',
  'beats',
  'expansion',
  'order win',
  'contract win',
  'joint venture',
  'upgrade',
  'approval',
  'liquidity',
  'dividend',
  'record',
  'strong',
  'growth',
  'rebound',
  'easing',
  'outperform',
  'acquisition',
];

const NEGATIVE_WORDS = [
  'fall',
  'falls',
  'drop',
  'drops',
  'slump',
  'miss',
  'misses',
  'cut',
  'cuts',
  'guidance cut',
  'downgrade',
  'penalty',
  'fine',
  'notice',
  'probe',
  'slowdown',
  'delay',
  'margin pressure',
  'tariff cap',
  'loss',
  'weak',
  'selloff',
  'caution',
];

export const TRUSTED_SOURCES: Record<string, number> = {
  'NSE Corporate Filings': 98,
  'BSE Announcements': 98,
  'RBI Press Release': 98,
  'Economic Times Markets': 88,
  'Livemint': 87,
  'Business Standard': 88,
  'Moneycontrol': 84,
  'Reuters India': 94,
  'PTI Financial': 90,
  'CNBC-TV18': 83,
  'GDELT News Index': 76,
  'Social Forum Rumor': 28,
  'Unverified Blog': 22,
};

export function getSourceCredibilityScore(sourceName: string): {
  score: number;
  isVerified: boolean;
} {
  const exact = TRUSTED_SOURCES[sourceName];
  if (exact !== undefined) {
    return { score: exact, isVerified: exact >= 60 };
  }
  const lower = sourceName.toLowerCase();
  if (
    lower.includes('nse') ||
    lower.includes('bse') ||
    lower.includes('reuters') ||
    lower.includes('rbi') ||
    lower.includes('sebi')
  ) {
    return { score: 94, isVerified: true };
  }
  if (
    lower.includes('economic times') ||
    lower.includes('livemint') ||
    lower.includes('business standard') ||
    lower.includes('moneycontrol') ||
    lower.includes('financial express') ||
    lower.includes('the hindu')
  ) {
    return { score: 85, isVerified: true };
  }
  if (lower.includes('blog') || lower.includes('forum') || lower.includes('telegram')) {
    return { score: 25, isVerified: false };
  }
  return { score: 72, isVerified: true };
}

/**
 * Matches article text against the dynamic Stock Master (ticker, company name, aliases).
 */
export function identifyCompaniesInText(
  text: string,
  stockMaster: StockMaster[]
): string[] {
  const upperText = ` ${text.toUpperCase()} `;
  const lowerText = text.toLowerCase();
  const matched: string[] = [];

  for (const stock of stockMaster) {
    if (stock.listingStatus !== 'ACTIVE') continue;
    const tickerPattern = new RegExp(`\\b${escapeRegex(stock.ticker.toUpperCase())}\\b`);
    if (tickerPattern.test(upperText)) {
      matched.push(stock.ticker);
      continue;
    }

    const coreCompany = stock.companyName
      .replace(/\s+Ltd\.?$/i, '')
      .replace(/\s+Limited$/i, '')
      .toLowerCase();

    if (coreCompany.length >= 4 && lowerText.includes(coreCompany)) {
      matched.push(stock.ticker);
      continue;
    }

    for (const alias of stock.aliases) {
      if (alias.length >= 3 && lowerText.includes(alias.toLowerCase())) {
        matched.push(stock.ticker);
        break;
      }
    }
  }

  return Array.from(new Set(matched));
}

export function classifySentiment(text: string): Sentiment {
  const lower = text.toLowerCase();
  let pos = 0;
  let neg = 0;
  for (const w of POSITIVE_WORDS) {
    if (lower.includes(w)) pos++;
  }
  for (const w of NEGATIVE_WORDS) {
    if (lower.includes(w)) neg++;
  }
  if (pos > 0 && neg > 0 && Math.abs(pos - neg) <= 1) return 'Mixed';
  if (pos > neg) return 'Positive';
  if (neg > pos) return 'Negative';
  return 'Neutral';
}

export function classifyCategory(text: string): NewsCategory {
  const lower = text.toLowerCase();
  if (/(q1|q2|q3|q4|earnings|revenue|ebitda|margin|net profit|guidance|results)/.test(lower)) {
    return 'Earnings';
  }
  if (/(dividend|buyback|split|bonus|merger|acquisition|joint venture|order|contract|capex|expansion)/.test(lower)) {
    return 'Corporate Action';
  }
  if (/(rbi|repo rate|crr|inflation|cpi|gdp|fed|liquidity|macro|rupee|crude)/.test(lower)) {
    return 'Macro';
  }
  if (/(sebi|cerc|regulatory|tariff|compliance|penalty|notice|probe|ministry)/.test(lower)) {
    return 'Regulatory';
  }
  if (/(ceo|cfo|md|board|resignation|appointment|management)/.test(lower)) {
    return 'Management';
  }
  if (/(sector|it index|nifty it|auto sales|banking index|industry-wide|peers)/.test(lower)) {
    return 'Sector';
  }
  return 'Market Commentary';
}

export function classifyImpact(category: NewsCategory, text: string): ImpactLevel {
  const lower = text.toLowerCase();
  if (
    category === 'Earnings' ||
    category === 'Regulatory' ||
    /(guidance|crr|rbi|joint venture|major order|tariff|ev dispatch)/.test(lower)
  ) {
    return 'High';
  }
  if (category === 'Corporate Action' || category === 'Macro' || category === 'Sector') {
    return 'Medium';
  }
  return 'Low';
}

/**
 * Deduplicates near-identical news headlines using token Jaccard similarity (>= 0.60).
 */
export function deduplicateArticles(articles: NewsArticle[]): {
  unique: NewsArticle[];
  duplicateCount: number;
} {
  const sorted = [...articles].sort(
    (a, b) => b.sourceCredibilityScore - a.sourceCredibilityScore
  );
  const clusters: { tokens: Set<string>; primary: NewsArticle }[] = [];
  let duplicateCount = 0;

  for (const article of sorted) {
    const tokens = tokenize(article.title);
    let matchedClusterIndex = -1;

    for (let i = 0; i < clusters.length; i++) {
      const sim = jaccard(tokens, clusters[i].tokens);
      if (sim >= 0.58 && clusters[i].primary.primaryTicker === article.primaryTicker) {
        matchedClusterIndex = i;
        break;
      }
    }

    if (matchedClusterIndex >= 0) {
      duplicateCount++;
      article.duplicateClusterId = clusters[matchedClusterIndex].primary.id;
    } else {
      clusters.push({ tokens, primary: article });
    }
  }

  return {
    unique: clusters.map((c) => c.primary),
    duplicateCount,
  };
}

export function buildDeterministicOneLineSummary(article: {
  primaryTicker: string;
  category: NewsCategory;
  sentiment: Sentiment;
  title: string;
}): string {
  const cleanTitle = article.title.replace(/\.$/, '');
  return `${article.primaryTicker} (${article.category} · ${article.sentiment}): ${cleanTitle}.`;
}

function tokenize(text: string): Set<string> {
  const stop = new Set(['the', 'a', 'an', 'in', 'on', 'at', 'for', 'of', 'to', 'and', 'with', 'as', 'is', 'are', 'amid', 'after', 'by']);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stop.has(w));
  return new Set(words);
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
