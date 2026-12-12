import crypto from 'crypto';
import { NewsArticle, SourceHealth, StockMaster } from '../src/types/newslens.ts';
import {
  buildDeterministicOneLineSummary,
  classifyCategory,
  classifyImpact,
  classifySentiment,
  deduplicateArticles,
  getSourceCredibilityScore,
  identifyCompaniesInText,
} from '../src/engines/nlpEngine.ts';
import { getStore, saveStore } from './store.ts';

const PERMITTED_RSS_FEEDS = [
  {
    id: 'rss-et',
    name: 'Economic Times Markets',
    url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
  },
  {
    id: 'rss-livemint',
    name: 'Livemint',
    url: 'https://www.livemint.com/rss/markets',
  },
  {
    id: 'rss-bs',
    name: 'Business Standard',
    url: 'https://www.business-standard.com/rss/markets-106.rss',
  },
];

const ALLOWED_OUTBOUND_HOSTS = new Set([
  'api.gdeltproject.org',
  'economictimes.indiatimes.com',
  'www.livemint.com',
  'www.business-standard.com',
]);

function assertSafeOutboundUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS endpoints are permitted');
  }
  if (!ALLOWED_OUTBOUND_HOSTS.has(parsed.hostname)) {
    throw new Error(`Host not in permitted ingestion allowlist: ${parsed.hostname}`);
  }
  return parsed;
}

async function fetchWithTimeout(url: string, timeoutMs = 6500): Promise<Response> {
  assertSafeOutboundUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'NewsLens-ZeroCost-ResearchBot/1.0 (+https://newslens.app)',
        Accept: 'application/json, application/rss+xml, application/xml, text/xml',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function stripHtml(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? stripHtml(match[1]) : '';
}

function parseRssItems(xml: string, sourceName: string): Array<{
  title: string;
  link: string;
  description: string;
  pubDate: string;
  source: string;
}> {
  const items: Array<{
    title: string;
    link: string;
    description: string;
    pubDate: string;
    source: string;
  }> = [];

  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && items.length < 25) {
    const block = match[1];
    const title = extractXmlTag(block, 'title');
    const link = extractXmlTag(block, 'link');
    const description = extractXmlTag(block, 'description');
    const pubDate = extractXmlTag(block, 'pubDate') || new Date().toISOString();
    if (title && link && /^https?:\/\//i.test(link)) {
      items.push({ title, link, description, pubDate, source: sourceName });
    }
  }
  return items;
}

function processRawHeadline(
  raw: {
    title: string;
    link: string;
    description: string;
    pubDate: string;
    source: string;
  },
  stockMaster: StockMaster[]
): NewsArticle | null {
  const fullText = `${raw.title} ${raw.description}`;
  const matchedTickers = identifyCompaniesInText(fullText, stockMaster);
  if (matchedTickers.length === 0) return null;

  const primaryTicker = matchedTickers[0];
  const primaryStock = stockMaster.find((s) => s.ticker === primaryTicker);
  const category = classifyCategory(fullText);
  const sentiment = classifySentiment(fullText);
  const potentialImpact = classifyImpact(category, fullText);
  const { score, isVerified } = getSourceCredibilityScore(raw.source);

  const parsedDate = new Date(raw.pubDate);
  const publishedAt = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString();
  const publishedTimeSec = Math.floor(new Date(publishedAt).getTime() / 1000);

  const id = crypto
    .createHash('sha256')
    .update(`${raw.source}|${raw.title.toLowerCase()}`)
    .digest('hex')
    .slice(0, 16);

  const article: NewsArticle = {
    id: `live-${id}`,
    title: raw.title,
    summary: raw.description || raw.title,
    oneLineSummary: buildDeterministicOneLineSummary({
      primaryTicker,
      category,
      sentiment,
      title: raw.title,
    }),
    source: raw.source,
    sourceUrl: raw.link,
    sourceCredibilityScore: score,
    isVerifiedSource: isVerified,
    publishedAt,
    publishedTimeSec,
    tickers: matchedTickers,
    primaryTicker,
    sector: primaryStock?.sector ?? 'Broad Market',
    category,
    sentiment,
    potentialImpact,
    isMaterialEvent: potentialImpact === 'High',
    aiSummaryProvider: 'deterministic',
    isSimulated: false,
  };

  return article;
}

export async function runLiveNewsIngestion(): Promise<{
  fetchedRaw: number;
  matchedEquities: number;
  storedUnique: number;
  deduplicated: number;
  sourceHealth: SourceHealth[];
}> {
  const store = getStore();
  const stockMaster = store.stockMaster;
  const collected: NewsArticle[] = [];
  let fetchedRaw = 0;

  // 1. GDELT DOC 2.0 API (Free, zero-cost, unauthenticated)
  const gdeltHealth = store.sourceHealth.find((s) => s.id === 'gdelt-doc');
  try {
    const gdeltUrl =
      'https://api.gdeltproject.org/api/v2/doc/doc?query=(NSE%20OR%20BSE%20OR%20Sensex%20OR%20Nifty%20OR%20Infosys%20OR%20Reliance%20OR%20TCS%20OR%20HDFC%20OR%20RBI)%20sourcelang:eng&mode=artlist&maxrecords=30&format=json';
    const res = await fetchWithTimeout(gdeltUrl, 10500);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      articles?: Array<{ title?: string; url?: string; seendate?: string; domain?: string }>;
    };
    const items = data.articles ?? [];
    fetchedRaw += items.length;
    let matchedCount = 0;
    for (const item of items) {
      if (!item.title || !item.url || !/^https?:\/\//i.test(item.url)) continue;
      const article = processRawHeadline(
        {
          title: item.title,
          link: item.url,
          description: '',
          pubDate: item.seendate ? parseGdeltDate(item.seendate) : new Date().toISOString(),
          source: item.domain ? `GDELT (${item.domain})` : 'GDELT News Index',
        },
        stockMaster
      );
      if (article) {
        collected.push(article);
        matchedCount++;
      }
    }
    if (gdeltHealth) {
      gdeltHealth.status = 'healthy';
      gdeltHealth.lastRunAt = new Date().toISOString();
      gdeltHealth.itemsFetched = items.length;
      gdeltHealth.itemsDeduplicated = items.length - matchedCount;
      gdeltHealth.errorMessage = undefined;
    }
  } catch (err) {
    if (gdeltHealth) {
      gdeltHealth.status = 'degraded';
      gdeltHealth.lastRunAt = new Date().toISOString();
      gdeltHealth.errorMessage = err instanceof Error ? err.message : 'GDELT fetch failed';
    }
  }

  // 2. Permitted Public RSS Feeds
  for (const feed of PERMITTED_RSS_FEEDS) {
    const health = store.sourceHealth.find((s) => s.id === feed.id);
    try {
      const res = await fetchWithTimeout(feed.url, 6500);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      const parsedItems = parseRssItems(xml, feed.name);
      fetchedRaw += parsedItems.length;
      let matchedCount = 0;
      for (const item of parsedItems) {
        const article = processRawHeadline(item, stockMaster);
        if (article) {
          collected.push(article);
          matchedCount++;
        }
      }
      if (health) {
        health.status = 'healthy';
        health.lastRunAt = new Date().toISOString();
        health.itemsFetched = parsedItems.length;
        health.itemsDeduplicated = Math.max(0, parsedItems.length - matchedCount);
        health.errorMessage = undefined;
      }
    } catch (err) {
      if (health) {
        health.status = 'degraded';
        health.lastRunAt = new Date().toISOString();
        health.errorMessage = err instanceof Error ? err.message : 'RSS fetch failed';
      }
    }
  }

  // Merge with existing live articles and deduplicate
  const merged = [...collected, ...store.liveArticles];
  const byId = new Map<string, NewsArticle>();
  for (const a of merged) {
    if (!byId.has(a.id)) byId.set(a.id, a);
  }
  const { unique, duplicateCount } = deduplicateArticles(Array.from(byId.values()));
  store.liveArticles = unique.slice(0, 250);
  saveStore();

  return {
    fetchedRaw,
    matchedEquities: collected.length,
    storedUnique: store.liveArticles.length,
    deduplicated: duplicateCount,
    sourceHealth: store.sourceHealth,
  };
}

function parseGdeltDate(seenDate: string): string {
  // Format: YYYYMMDDTHHMMSSZ
  const m = seenDate.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) return new Date().toISOString();
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
}
