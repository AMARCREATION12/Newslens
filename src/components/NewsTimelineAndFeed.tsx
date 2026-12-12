import { useMemo, useState } from 'react';
import { Filter, ShieldAlert } from 'lucide-react';
import {
  ImpactLevel,
  NewsCategory,
  RankedNewsItem,
  Sentiment,
} from '../types/newslens.ts';

interface NewsTimelineAndFeedProps {
  ticker: string;
  rankedFeed: RankedNewsItem[];
  deduplicatedCount: number;
  excludedCount: number;
  selectedArticleId: string | null;
  onSelectArticle: (article: RankedNewsItem) => void;
}

export function NewsTimelineAndFeed({
  ticker,
  rankedFeed,
  deduplicatedCount,
  excludedCount,
  selectedArticleId,
  onSelectArticle,
}: NewsTimelineAndFeedProps) {
  const [sentimentFilter, setSentimentFilter] = useState<'ALL' | Sentiment>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | NewsCategory>('ALL');
  const [impactFilter, setImpactFilter] = useState<'ALL' | ImpactLevel>('ALL');
  const [timingFilter, setTimingFilter] = useState<'ALL' | 'PRE_ONSET' | 'AFTER_ONSET'>('ALL');
  const [showExcluded, setShowExcluded] = useState(true);

  const chronologicalTimeline = useMemo(() => {
    return [...rankedFeed].sort((a, b) => a.publishedTimeSec - b.publishedTimeSec);
  }, [rankedFeed]);

  const filteredFeed = useMemo(() => {
    return rankedFeed.filter((item) => {
      if (!showExcluded && !item.eligibility.eligibleAsPrimary) return false;
      if (sentimentFilter !== 'ALL' && item.sentiment !== sentimentFilter) return false;
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (impactFilter !== 'ALL' && item.potentialImpact !== impactFilter) return false;
      if (timingFilter === 'PRE_ONSET' && !item.eligibility.publishedBeforeOnset) return false;
      if (timingFilter === 'AFTER_ONSET' && item.eligibility.publishedBeforeOnset) return false;
      return true;
    });
  }, [rankedFeed, showExcluded, sentimentFilter, categoryFilter, impactFilter, timingFilter]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Interactive Chronological Timeline */}
      <section className="lg:col-span-5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Intraday Catalyst Timeline
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Publication sequence with before/after price movement
            </p>
          </div>
          <span className="text-xs font-mono-num text-neutral-500 dark:text-neutral-400">
            {chronologicalTimeline.length} events
          </span>
        </div>

        {chronologicalTimeline.length === 0 ? (
          <div className="py-10 text-center text-xs text-neutral-500 dark:text-neutral-400 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-lg">
            No public news events matched {ticker} in the current dataset.
          </div>
        ) : (
          <ol className="space-y-3">
            {chronologicalTimeline.map((item) => {
              const selected = item.id === selectedArticleId;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelectArticle(item)}
                    className={`w-full text-left rounded-lg border p-3.5 transition-colors space-y-1.5 ${
                      selected
                        ? 'border-blue-600 bg-blue-600/5 dark:bg-blue-500/10'
                        : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono-num font-medium text-neutral-700 dark:text-neutral-300">
                        {formatIst(item.publishedAt)} · {item.source}
                      </span>
                      <span
                        className={`font-mono-num font-semibold ${
                          (item.moveDeltaPct ?? 0) >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {typeof item.priceBeforeMove === 'number' &&
                        typeof item.priceAfterMove === 'number'
                          ? `₹${item.priceBeforeMove.toFixed(0)} → ₹${item.priceAfterMove.toFixed(0)} (${
                              (item.moveDeltaPct ?? 0) >= 0 ? '+' : ''
                            }${(item.moveDeltaPct ?? 0).toFixed(2)}%)`
                          : `Score ${item.relevanceScore}`}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100 leading-snug">
                      {item.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                      <span>{item.sentiment}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.eligibility.relationToOnset.replace(/_/g, ' ')}</span>
                      {!item.eligibility.eligibleAsPrimary && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-600 dark:text-amber-400">
                            Excluded from primary cause
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Right: Ranked & Filterable News Feed */}
      <section className="lg:col-span-7 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Ranked News Intelligence Feed
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {deduplicatedCount} duplicate{deduplicatedCount === 1 ? '' : 's'} clustered · {excludedCount} excluded by eligibility checks
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showExcluded}
              onChange={(e) => setShowExcluded(e.target.checked)}
              className="rounded border-neutral-300 dark:border-neutral-700"
            />
            Show excluded articles
          </label>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="space-y-1">
            <label className="block text-xs text-neutral-500 dark:text-neutral-400">
              Sentiment
            </label>
            <select
              value={sentimentFilter}
              onChange={(e) => setSentimentFilter(e.target.value as 'ALL' | Sentiment)}
              className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
            >
              <option value="ALL">All Sentiments</option>
              <option value="Positive">Positive</option>
              <option value="Negative">Negative</option>
              <option value="Neutral">Neutral</option>
              <option value="Mixed">Mixed</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs text-neutral-500 dark:text-neutral-400">
              Category
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | NewsCategory)}
              className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
            >
              <option value="ALL">All Categories</option>
              <option value="Earnings">Earnings</option>
              <option value="Corporate Action">Corporate Action</option>
              <option value="Macro">Macro</option>
              <option value="Sector">Sector</option>
              <option value="Regulatory">Regulatory</option>
              <option value="Management">Management</option>
              <option value="Market Commentary">Market Commentary</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs text-neutral-500 dark:text-neutral-400">
              Impact
            </label>
            <select
              value={impactFilter}
              onChange={(e) => setImpactFilter(e.target.value as 'ALL' | ImpactLevel)}
              className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
            >
              <option value="ALL">All Impacts</option>
              <option value="High">High Impact</option>
              <option value="Medium">Medium Impact</option>
              <option value="Low">Low Impact</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs text-neutral-500 dark:text-neutral-400">
              Publication Timing
            </label>
            <select
              value={timingFilter}
              onChange={(e) => setTimingFilter(e.target.value as 'ALL' | 'PRE_ONSET' | 'AFTER_ONSET')}
              className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-2 text-xs text-neutral-900 dark:text-neutral-100"
            >
              <option value="ALL">All Timestamps</option>
              <option value="PRE_ONSET">Prior to / At Onset</option>
              <option value="AFTER_ONSET">Post-Onset Only</option>
            </select>
          </div>
        </div>

        {/* Feed Rows */}
        {filteredFeed.length === 0 ? (
          <div className="py-10 text-center space-y-2 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-lg px-4">
            <Filter className="w-5 h-5 mx-auto text-neutral-400" />
            <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              No news items match the active filters
            </p>
            <button
              type="button"
              onClick={() => {
                setSentimentFilter('ALL');
                setCategoryFilter('ALL');
                setImpactFilter('ALL');
                setTimingFilter('ALL');
                setShowExcluded(true);
              }}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Reset Feed Filters
            </button>
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {filteredFeed.map((item) => {
              const selected = item.id === selectedArticleId;
              return (
                <article
                  key={item.id}
                  className={`py-4 first:pt-1 last:pb-1 transition-colors ${
                    selected ? 'bg-blue-600/5 -mx-3 px-3 rounded-lg' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-neutral-700 dark:text-neutral-300">
                        {item.source}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{formatIst(item.publishedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-medium ${
                          item.sentiment === 'Positive'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : item.sentiment === 'Negative'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {item.sentiment}
                      </span>
                    </div>

                    <span className="font-mono-num font-semibold text-neutral-900 dark:text-neutral-100">
                      {item.relevanceScore}/100 ({item.relevanceBand})
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectArticle(item)}
                    className="mt-1.5 text-left block w-full group"
                  >
                    <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      {item.title}
                    </h4>
                    <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2">
                      {item.oneLineSummary}
                    </p>
                  </button>

                  {!item.eligibility.eligibleAsPrimary && (
                    <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      {item.eligibility.exclusionReason}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function formatIst(iso: string): string {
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
