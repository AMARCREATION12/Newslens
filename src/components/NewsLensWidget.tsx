import { useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, Info, Sparkles } from 'lucide-react';
import { MarketQuote, NewsLensAssessment, RankedNewsItem } from '../types/newslens.ts';
import { summarizeArticleWithAi } from '../services/apiClient.ts';

interface NewsLensWidgetProps {
  assessment: NewsLensAssessment;
  quote: MarketQuote;
  onInspectArticle: (article: RankedNewsItem) => void;
  onSummaryUpdated: (articleId: string, summary: string, provider: 'gemini' | 'deterministic') => void;
  onWidgetExpandToggle: (expanded: boolean) => void;
}

export function NewsLensWidget({
  assessment,
  quote,
  onInspectArticle,
  onSummaryUpdated,
  onWidgetExpandToggle,
}: NewsLensWidgetProps) {
  const [showRootCause, setShowRootCause] = useState(true);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);

  const primary = assessment.primaryCatalyst;

  const handleAiSummarize = async () => {
    if (!primary) return;
    setAiBusy(true);
    setAiMessage(null);
    try {
      const res = await summarizeArticleWithAi(primary);
      onSummaryUpdated(primary.id, res.oneLineSummary, res.provider);
      if (res.quotaExceeded) {
        setAiMessage('Free-tier AI quota reached; displaying deterministic grounded summary.');
      } else if (res.errorMessage) {
        setAiMessage(res.errorMessage);
      } else {
        setAiMessage(
          res.cached
            ? 'Loaded cached Gemini summary.'
            : 'Summarized via Gemini Free Tier and cached.'
        );
      }
    } catch (err) {
      setAiMessage(err instanceof Error ? err.message : 'AI summary unavailable; deterministic fallback active.');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <section
      aria-label="NewsLens Contextual Intelligence"
      className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
            <span className="font-medium text-blue-600 dark:text-blue-400">
              NewsLens Intelligence
            </span>
            <span aria-hidden="true">·</span>
            <span>{assessment.movement.triggerReason}</span>
          </div>
          <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100 text-balance">
            {assessment.dynamicHeading}
          </h2>
        </div>

        <button
          type="button"
          onClick={() => {
            const next = !showRootCause;
            setShowRootCause(next);
            onWidgetExpandToggle(next);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
        >
          {showRootCause ? 'Hide Root Cause' : 'Root Cause Analysis'}
          {showRootCause ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Stale Data Banner */}
      {quote.freshnessStatus === 'stale' && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>
            Stale Data Warning: Market quotes or feed timestamps are older than the freshness SLA. Verify exchange disclosures before acting.
          </span>
        </div>
      )}

      {/* State 1: Unavailable Market Data */}
      {assessment.state === 'unavailable' && (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 p-4 space-y-1.5">
          <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Market price data unavailable in current research mode
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
            {quote.dataSource}. Live GDELT/RSS news items (if ingested) are still listed below, and NewsLens will never fabricate prices to fill missing feeds.
          </p>
        </div>
      )}

      {/* State 2: No Clear Public News Catalyst Identified */}
      {assessment.state === 'no_clear_catalyst' && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-5 space-y-2">
          <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            No clear public news catalyst identified.
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
            {assessment.ticker} recorded a significant movement ({quote.changePct >= 0 ? '+' : ''}
            {quote.changePct.toFixed(2)}%), but hard eligibility checks found no verified public announcement or news published prior to movement onset
            {assessment.excludedCount > 0
              ? ` (${assessment.excludedCount} post-onset or unverified item${assessment.excludedCount > 1 ? 's' : ''} excluded from causal attribution).`
              : '.'}
          </p>
        </div>
      )}

      {/* State 3: Small / Routine Movement */}
      {assessment.state === 'small_movement' && (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 p-4 space-y-1.5">
          <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            Normal trading activity — no abnormal movement threshold breached
          </p>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Current thresholds: ±{assessment.movement.thresholdsUsed.dailyPct}% daily or ±
            {assessment.movement.thresholdsUsed.sudden15mPct}% over 15 minutes.
            {primary ? ` Routine news context: ${primary.oneLineSummary}` : ' No active material catalyst detected.'}
          </p>
        </div>
      )}

      {/* State 4: Conflicting Catalysts (e.g. NTPC) */}
      {assessment.state === 'conflicting' && assessment.conflictingCatalysts.length >= 2 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              Conflicting Catalysts Detected: Opposing verified reports carry comparable relevance scores.
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {assessment.conflictingCatalysts.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        item.sentiment === 'Positive'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {item.sentiment} Signal · {item.potentialImpact} Impact
                    </span>
                    <span className="font-mono-num text-neutral-600 dark:text-neutral-400">
                      Score {item.relevanceScore}/100
                    </span>
                  </div>
                  <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 leading-snug">
                    {item.title}
                  </p>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    {item.source} · {formatIstTime(item.publishedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectArticle(item)}
                  className="self-start text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Inspect Relevance Breakdown →
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* State 5: Primary Potential Catalyst Identified */}
      {assessment.state === 'identified' && primary && (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                Primary Potential Catalyst
              </span>
              <span aria-hidden="true" className="text-neutral-400">·</span>
              <span
                className={`font-semibold ${
                  primary.sentiment === 'Positive'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : primary.sentiment === 'Negative'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {primary.sentiment}
              </span>
              <span aria-hidden="true" className="text-neutral-400">·</span>
              <span className="text-neutral-700 dark:text-neutral-300">
                {primary.potentialImpact} Impact
              </span>
              <span aria-hidden="true" className="text-neutral-400">·</span>
              <span className="text-neutral-600 dark:text-neutral-400">
                {primary.category}
              </span>
            </div>

            <span className="text-xs font-mono-num font-semibold text-neutral-900 dark:text-neutral-100">
              Relevance {primary.relevanceScore}/100 ({primary.relevanceBand})
            </span>
          </div>

          <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 leading-snug">
            {primary.title}
          </h3>

          <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
            {primary.oneLineSummary}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-200/70 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
            <div className="flex flex-wrap items-center gap-2">
              <span>{primary.source}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{formatIstTime(primary.publishedAt)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {primary.aiSummaryProvider === 'gemini' ? 'Gemini Summary (Cached)' : 'Rule Summary'}
              </span>
              {aiMessage && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-blue-600 dark:text-blue-400">{aiMessage}</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-3">
              {primary.isMaterialEvent && (
                <button
                  type="button"
                  onClick={handleAiSummarize}
                  disabled={aiBusy}
                  className="inline-flex items-center gap-1 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                  {aiBusy ? 'Summarizing...' : 'AI Summary'}
                </button>
              )}
              <button
                type="button"
                onClick={() => onInspectArticle(primary)}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Score Breakdown & Source →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* V2.0 Root Cause Analysis Breakdown */}
      {showRootCause && (
        <div className="pt-2 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            Multi-Factor Root Cause Analysis
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <RootCauseItem label="Company-Specific" value={assessment.rootCause.companySpecific} />
            <RootCauseItem label="Sector Context" value={assessment.rootCause.sectorContext} />
            <RootCauseItem label="Broader Market" value={assessment.rootCause.marketContext} />
            <RootCauseItem label="Macroeconomic Events" value={assessment.rootCause.macroContext} />
            <RootCauseItem label="Corporate Actions" value={assessment.rootCause.corporateActions} />
            <RootCauseItem label="Timestamp Alignment" value={assessment.rootCause.timestampAssessment} />
          </div>
        </div>
      )}

      {/* Strict Non-Advisory Disclaimer */}
      <div className="flex items-start gap-2 text-xs text-neutral-500 dark:text-neutral-400 pt-1">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <p>{assessment.disclaimer}</p>
      </div>
    </section>
  );
}

function RootCauseItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3.5 space-y-1">
      <p className="font-medium text-neutral-900 dark:text-neutral-100">{label}</p>
      <p className="text-neutral-600 dark:text-neutral-400 leading-relaxed">{value}</p>
    </div>
  );
}

function formatIstTime(iso: string): string {
  try {
    return (
      new Date(iso).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }) + ' IST'
    );
  } catch {
    return iso;
  }
}
