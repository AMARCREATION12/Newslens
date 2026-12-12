import { GoogleGenAI } from '@google/genai';
import { NewsArticle } from '../src/types/newslens.ts';
import { buildDeterministicOneLineSummary } from '../src/engines/nlpEngine.ts';
import { getStore, saveStore } from './store.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

let aiClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

export async function summarizeMaterialArticle(article: NewsArticle): Promise<{
  oneLineSummary: string;
  provider: 'gemini' | 'deterministic';
  cached: boolean;
  quotaExceeded: boolean;
  errorMessage?: string;
}> {
  const store = getStore();
  const today = new Date().toISOString().slice(0, 10);
  if (store.geminiQuotaState.lastResetDate !== today) {
    store.geminiQuotaState.lastResetDate = today;
    store.geminiQuotaState.callsToday = 0;
    store.geminiQuotaState.quotaExhausted = false;
    store.geminiQuotaState.lastError = undefined;
  }

  // 1. Always check cache first to minimize API calls (Zero-Cost Discipline)
  const existing = store.summaryCache[article.id];
  if (existing) {
    store.geminiQuotaState.cacheHits += 1;
    saveStore();
    return {
      oneLineSummary: existing.oneLineSummary,
      provider: existing.provider,
      cached: true,
      quotaExceeded: store.geminiQuotaState.quotaExhausted,
    };
  }

  // 2. Skip AI calls for non-material routine items
  if (!article.isMaterialEvent) {
    const deterministic = buildDeterministicOneLineSummary(article);
    store.summaryCache[article.id] = {
      articleId: article.id,
      oneLineSummary: deterministic,
      provider: 'deterministic',
      model: 'deterministic-rules-v1',
      cachedAt: new Date().toISOString(),
    };
    saveStore();
    return {
      oneLineSummary: deterministic,
      provider: 'deterministic',
      cached: false,
      quotaExceeded: false,
    };
  }

  // 3. Check API key & free-tier quota guard (cap 30 calls/day for zero-cost protection)
  const client = getAiClient();
  if (!client || store.geminiQuotaState.quotaExhausted || store.geminiQuotaState.callsToday >= 30) {
    const deterministic = buildDeterministicOneLineSummary(article);
    return {
      oneLineSummary: deterministic,
      provider: 'deterministic',
      cached: false,
      quotaExceeded: store.geminiQuotaState.quotaExhausted || store.geminiQuotaState.callsToday >= 30,
      errorMessage: !client
        ? 'GEMINI_API_KEY not configured; using deterministic fallback summary.'
        : 'Free-tier AI quota cap reached; using deterministic fallback summary.',
    };
  }

  try {
    const prompt = [
      `Stock: ${article.primaryTicker} (${article.sector})`,
      `Source: ${article.source}`,
      `Category: ${article.category}`,
      `Headline: ${article.title}`,
      `Details: ${article.summary}`,
      `Task: Summarize the factual financial event in ONE concise sentence (max 24 words).`,
    ].join('\n');

    const response = await client.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        systemInstruction:
          'You are a strict factual financial news summarizer for Indian equities. Write exactly one neutral sentence grounded strictly in the provided text. Never invent facts, never predict stock prices, never issue buy/sell/hold advice, and never claim causation from timing alone.',
      },
    });

    const text = (response.text ?? '').trim().replace(/\s+/g, ' ');
    if (!text) {
      throw new Error('Empty response from Gemini API');
    }

    store.geminiQuotaState.callsToday += 1;
    store.summaryCache[article.id] = {
      articleId: article.id,
      oneLineSummary: text,
      provider: 'gemini',
      model: GEMINI_MODEL,
      cachedAt: new Date().toISOString(),
    };

    const geminiHealth = store.sourceHealth.find((s) => s.id === 'gemini-free');
    if (geminiHealth) {
      geminiHealth.status = 'healthy';
      geminiHealth.lastRunAt = new Date().toISOString();
      geminiHealth.itemsFetched = store.geminiQuotaState.callsToday;
      geminiHealth.errorMessage = undefined;
    }

    saveStore();
    return {
      oneLineSummary: text,
      provider: 'gemini',
      cached: false,
      quotaExceeded: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini request failed';
    const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
    if (isQuota) {
      store.geminiQuotaState.quotaExhausted = true;
      store.geminiQuotaState.lastError = msg;
    }
    const geminiHealth = store.sourceHealth.find((s) => s.id === 'gemini-free');
    if (geminiHealth) {
      geminiHealth.status = isQuota ? 'rate_limited' : 'degraded';
      geminiHealth.lastRunAt = new Date().toISOString();
      geminiHealth.errorMessage = msg;
    }
    saveStore();

    const deterministic = buildDeterministicOneLineSummary(article);
    return {
      oneLineSummary: deterministic,
      provider: 'deterministic',
      cached: false,
      quotaExceeded: isQuota,
      errorMessage: msg,
    };
  }
}
