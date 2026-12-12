import { useState } from 'react';
import { ExternalLink, Sparkles, ThumbsDown, ThumbsUp, AlertTriangle, X } from 'lucide-react';
import { RankedNewsItem } from '../types/newslens.ts';
import { submitArticleFeedback, summarizeArticleWithAi } from '../services/apiClient.ts';

interface NewsDetailModalProps {
  article: RankedNewsItem | null;
  ticker: string;
  onClose: () => void;
  onFeedbackLogged: (articleId: string, rating: string) => void;
  onSummaryUpdated: (articleId: string, summary: string, provider: 'gemini' | 'deterministic') => void;
}

export function NewsDetailModal({
  article,
  ticker,
  onClose,
  onFeedbackLogged,
  onSummaryUpdated,
}: NewsDetailModalProps) {
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<string | null>(null);

  if (!article) return null;

  const handleFeedback = async (rating: 'helpful' | 'not_helpful' | 'misleading') => {
    setSubmittingFeedback(true);
    try {
      await submitArticleFeedback({ articleId: article.id, ticker, rating });
      setFeedbackSent(rating);
      onFeedbackLogged(article.id, rating);
    } catch {
      // Ignore error
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleGenerateAiSummary = async () => {
    setAiLoading(true);
    setAiStatusMsg(null);
    try {
      const res = await summarizeArticleWithAi(article);
      onSummaryUpdated(article.id, res.oneLineSummary, res.provider);
      if (res.provider === 'gemini') {
        setAiStatusMsg(
          res.cached
            ? 'Loaded cached Gemini summary (0 extra quota used).'
            : 'Generated concise grounded summary via Gemini Free Tier and cached.'
        );
      } else if (res.errorMessage) {
        setAiStatusMsg(res.errorMessage);
      }
    } catch (err) {
      setAiStatusMsg(err instanceof Error ? err.message : 'Unable to reach AI summarization endpoint.');
    } finally {
      setAiLoading(false);
    }
  };

  const safeExternalUrl = /^https?:\/\//i.test(article.sourceUrl) ? article.sourceUrl : '#';

  const scoreRows = [
    {
      label: 'Company Relevance',
      weight: '35%',
      value: article.companyRelevance,
      weighted: (article.companyRelevance * 0.35).toFixed(1),
    },
    {
      label: 'Temporal Relevance',
      weight: '30%',
      value: article.temporalRelevance,
      weighted: (article.temporalRelevance * 0.3).toFixed(1),
    },
    {
      label: 'Source Credibility',
      weight: '20%',
      value: article.sourceCredibility,
      weighted: (article.sourceCredibility * 0.2).toFixed(1),
    },
    {
      label: 'Catalyst Significance',
      weight: '15%',
      value: article.catalystSignificance,
      weighted: (article.catalystSignificance * 0.15).toFixed(1),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="News catalyst detail"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 px-6 py-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
              <span>{article.source}</span>
              <span aria-hidden="true">·</span>
              <span>{article.isVerifiedSource ? 'Verified Source' : 'Unverified Source'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {new Date(article.publishedAt).toLocaleString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}{' '}
                IST
              </span>
            </div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100 leading-snug">
              {article.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shrink-0"
            aria-label="Close detail"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Primary Metadata Row (Unboxed zero-pill discipline) */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs border-b border-neutral-200 dark:border-neutral-800 pb-4">
            <span className="font-medium text-neutral-700 dark:text-neutral-300">
              Category: {article.category}
            </span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
            <span
              className={`font-medium ${
                article.sentiment === 'Positive'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : article.sentiment === 'Negative'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              Sentiment: {article.sentiment}
            </span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
            <span className="text-neutral-700 dark:text-neutral-300">
              Impact: {article.potentialImpact}
            </span>
            <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
            <span className="font-mono-num font-semibold text-neutral-900 dark:text-neutral-100">
              Relevance: {article.relevanceScore}/100 ({article.relevanceBand})
            </span>
          </div>

          {/* Eligibility & Timestamp Caution */}
          {!article.eligibility.eligibleAsPrimary && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Hard Eligibility Check Notice</p>
                <p className="mt-0.5">{article.eligibility.exclusionReason}</p>
              </div>
            </div>
          )}

          {/* Grounded Summary */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Contextual Explanation
              </h3>
              <button
                type="button"
                onClick={handleGenerateAiSummary}
                disabled={aiLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                {aiLoading ? 'Summarizing...' : 'Refresh Gemini Summary'}
              </button>
            </div>
            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
              {article.oneLineSummary}
            </p>
            <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
              {article.summary}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Summary mode: {article.aiSummaryProvider === 'gemini' ? 'Gemini API (Cached)' : 'Deterministic Rule Engine'}
              {aiStatusMsg ? ` · ${aiStatusMsg}` : ''}
            </p>
          </div>

          {/* Before/After Price Movement Context */}
          {typeof article.priceBeforeMove === 'number' && typeof article.priceAfterMove === 'number' && (
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Price Window Around Publication
                </p>
                <p className="mt-1 text-sm font-mono-num font-semibold text-neutral-900 dark:text-neutral-100">
                  Before: ₹{article.priceBeforeMove.toFixed(2)} → After: ₹{article.priceAfterMove.toFixed(2)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-neutral-500 dark:text-neutral-400">Window Delta</p>
                <p
                  className={`mt-1 text-sm font-mono-num font-semibold ${
                    (article.moveDeltaPct ?? 0) >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {(article.moveDeltaPct ?? 0) >= 0 ? '+' : ''}
                  {(article.moveDeltaPct ?? 0).toFixed(2)}%
                </p>
              </div>
            </div>
          )}

          {/* Relevance Score Formula Breakdown */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Relevance Score Breakdown
              </h3>
              <span className="text-sm font-mono-num font-semibold text-neutral-900 dark:text-neutral-100">
                Total: {article.relevanceScore} / 100
              </span>
            </div>
            <div className="space-y-2.5">
              {scoreRows.map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-700 dark:text-neutral-300">
                      {row.label} ({row.weight})
                    </span>
                    <span className="font-mono-num text-neutral-600 dark:text-neutral-400">
                      {row.value}/100 → +{row.weighted}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 dark:bg-blue-500 rounded-full"
                      style={{ width: `${row.value}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Source Link & Feedback */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <a
              href={safeExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Open Original Source Metadata
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <div className="flex items-center gap-2">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                {feedbackSent ? `Feedback recorded (${feedbackSent})` : 'Was this context helpful?'}
              </span>
              <button
                type="button"
                disabled={submittingFeedback}
                onClick={() => handleFeedback('helpful')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs border transition-colors ${
                  feedbackSent === 'helpful'
                    ? 'border-emerald-600 bg-emerald-600/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                Helpful
              </button>
              <button
                type="button"
                disabled={submittingFeedback}
                onClick={() => handleFeedback('not_helpful')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs border transition-colors ${
                  feedbackSent === 'not_helpful'
                    ? 'border-red-600 bg-red-600/10 text-red-600 dark:text-red-400'
                    : 'border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <ThumbsDown className="w-3.5 h-3.5" />
                Not Helpful
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
