import { useMemo, useState } from 'react';
import { BookmarkMinus, BookmarkPlus, Search } from 'lucide-react';
import { OverviewResponse } from '../services/apiClient.ts';

interface WatchlistViewProps {
  overview: OverviewResponse;
  watchlist: string[];
  onToggleWatchlist: (ticker: string) => void;
  onSelectStock: (ticker: string, fromCatalystClick: boolean) => void;
}

export function WatchlistView({
  overview,
  watchlist,
  onToggleWatchlist,
  onSelectStock,
}: WatchlistViewProps) {
  const [addQuery, setAddQuery] = useState('');

  const watchedRows = useMemo(() => {
    const map = new Map(overview.scannerRows.map((r) => [r.stock.ticker, r]));
    return watchlist.map((t) => map.get(t)).filter((r): r is NonNullable<typeof r> => Boolean(r));
  }, [overview.scannerRows, watchlist]);

  const addCandidates = useMemo(() => {
    const q = addQuery.trim().toLowerCase();
    const watchedSet = new Set(watchlist);
    return overview.scannerRows
      .filter((r) => !watchedSet.has(r.stock.ticker))
      .filter(
        (r) =>
          !q ||
          r.stock.ticker.toLowerCase().includes(q) ||
          r.stock.companyName.toLowerCase().includes(q) ||
          r.stock.aliases.some((a) => a.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [overview.scannerRows, watchlist, addQuery]);

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              Tracked Watchlist ({watchedRows.length})
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Monitor price changes and jump directly to active NewsLens catalysts. Persisted locally and synced when signed in.
            </p>
          </div>
        </div>

        {watchedRows.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-neutral-200 dark:border-neutral-800 rounded-lg space-y-2">
            <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              Your watchlist is empty
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Add any NSE or BSE equity from the search box below to track intraday catalysts.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {watchedRows.map((row) => {
              const unavailable = row.quote.freshnessStatus === 'unavailable';
              const up = row.quote.changePct >= 0;
              const hasActiveCatalyst =
                row.catalystState === 'identified' || row.catalystState === 'conflicting';

              return (
                <div
                  key={row.stock.ticker}
                  className="py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectStock(row.stock.ticker, false)}
                        className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                      >
                        {row.stock.ticker}
                      </button>
                      <span className="text-xs text-neutral-500 dark:text-neutral-400">
                        {row.stock.companyName} · {row.stock.exchange}
                      </span>
                    </div>

                    {hasActiveCatalyst && row.primaryCatalyst ? (
                      <button
                        type="button"
                        onClick={() => onSelectStock(row.stock.ticker, true)}
                        className="text-left text-xs text-blue-600 dark:text-blue-400 hover:underline block"
                      >
                        Active Catalyst ({row.primaryCatalyst.relevanceScore}/100):{' '}
                        {row.primaryCatalyst.title}
                      </button>
                    ) : row.catalystState === 'no_clear_catalyst' ? (
                      <button
                        type="button"
                        onClick={() => onSelectStock(row.stock.ticker, true)}
                        className="text-left text-xs text-amber-600 dark:text-amber-400 hover:underline block"
                      >
                        Significant move — No clear public news catalyst identified.
                      </button>
                    ) : (
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Routine session · {row.articleCount} linked article{row.articleCount === 1 ? '' : 's'}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-5 shrink-0">
                    <div className="text-right font-mono-num">
                      <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                        {unavailable ? '—' : `₹${row.quote.price.toFixed(2)}`}
                      </div>
                      <div
                        className={`text-xs font-semibold ${
                          unavailable
                            ? 'text-neutral-400'
                            : up
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {unavailable
                          ? 'Unavailable'
                          : `${up ? '+' : ''}${row.quote.changePct.toFixed(2)}%`}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleWatchlist(row.stock.ticker)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                      aria-label={`Remove ${row.stock.ticker} from watchlist`}
                    >
                      <BookmarkMinus className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Add Equities */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            Add NSE & BSE Equities to Watchlist
          </h3>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="search"
              value={addQuery}
              onChange={(e) => setAddQuery(e.target.value)}
              placeholder="Search ticker or company..."
              className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 pl-8 pr-3 py-2 text-xs text-neutral-900 dark:text-neutral-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {addCandidates.map((row) => (
            <div
              key={row.stock.ticker}
              className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                  {row.stock.ticker}
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {row.stock.companyName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleWatchlist(row.stock.ticker)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors shrink-0"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
