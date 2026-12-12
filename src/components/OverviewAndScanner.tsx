import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Search } from 'lucide-react';
import { OverviewResponse, ScannerRow } from '../services/apiClient.ts';

interface OverviewAndScannerProps {
  overview: OverviewResponse;
  viewMode: 'overview' | 'scanner';
  onSelectStock: (ticker: string) => void;
  onOpenSearch: () => void;
}

export function OverviewAndScanner({
  overview,
  viewMode,
  onSelectStock,
  onOpenSearch,
}: OverviewAndScannerProps) {
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [exchangeFilter, setExchangeFilter] = useState<'ALL' | 'NSE' | 'BSE'>('ALL');
  const [catalystFilter, setCatalystFilter] = useState<string>('ALL');
  const [minMovePct, setMinMovePct] = useState<number>(0);
  const [query, setQuery] = useState<string>('');

  const sectors = useMemo(() => {
    return Array.from(new Set(overview.scannerRows.map((r) => r.stock.sector))).sort();
  }, [overview.scannerRows]);

  const filteredScanner = useMemo(() => {
    const q = query.trim().toLowerCase();
    return overview.scannerRows
      .filter((row) => {
        if (sectorFilter !== 'ALL' && row.stock.sector !== sectorFilter) return false;
        if (exchangeFilter !== 'ALL' && row.stock.exchange !== exchangeFilter) return false;
        if (catalystFilter !== 'ALL' && row.catalystState !== catalystFilter) return false;
        if (minMovePct > 0 && Math.abs(row.quote.changePct) < minMovePct) return false;
        if (
          q &&
          !row.stock.ticker.toLowerCase().includes(q) &&
          !row.stock.companyName.toLowerCase().includes(q) &&
          !row.stock.isin.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => Math.abs(b.quote.changePct) - Math.abs(a.quote.changePct));
  }, [overview.scannerRows, sectorFilter, exchangeFilter, catalystFilter, minMovePct, query]);

  if (viewMode === 'overview') {
    return (
      <div className="space-y-8">
        {/* Market Indices Strip */}
        <section aria-label="Market Benchmarks" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {overview.indices.map((idx) => {
            const unavailable = idx.value === 0;
            const up = idx.changePct >= 0;
            return (
              <div
                key={idx.symbol}
                className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-5 space-y-2"
              >
                <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                  <span className="font-medium">{idx.name}</span>
                  <span>{idx.isSimulated ? 'Simulated' : 'Live Feed'}</span>
                </div>
                {unavailable ? (
                  <p className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
                    Index feed unavailable
                  </p>
                ) : (
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-semibold font-mono-num text-neutral-900 dark:text-neutral-100">
                      {idx.value.toLocaleString('en-IN')}
                    </span>
                    <span
                      className={`text-xs font-mono-num font-semibold ${
                        up ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {up ? '+' : ''}
                      {idx.changePct.toFixed(2)}%
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {/* Stocks in Focus (10 PRD Scenarios + High-Relevance Movers) */}
        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                Stocks in Focus & Catalyst Scenarios
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Click any equity to open its interactive chart, NewsLens widget, and root cause breakdown.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenSearch}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              Search {overview.scannerRows.length} Equities
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {overview.stocksInFocus.map((row) => (
              <FocusStockCard key={row.stock.ticker} row={row} onSelect={onSelectStock} />
            ))}
          </div>
        </section>

        {/* Top Gainers & Top Losers */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <MoverTable
            title="Top Gainers"
            rows={overview.gainers}
            positive
            onSelectStock={onSelectStock}
          />
          <MoverTable
            title="Top Losers"
            rows={overview.losers}
            positive={false}
            onSelectStock={onSelectStock}
          />
        </section>
      </div>
    );
  }

  // Market Scanner & Sector Heatmap (V2.0)
  return (
    <div className="space-y-8">
      {/* Sector Heatmap */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              NSE & BSE Sector Heatmap
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Click any sector tile to filter the dynamic equity scanner below.
            </p>
          </div>
          {sectorFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSectorFilter('ALL')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Clear Sector Filter ({sectorFilter})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {overview.sectorHeatmap.map((item) => {
            const active = sectorFilter === item.sector;
            const up = item.avgChangePct >= 0;
            return (
              <button
                key={item.sector}
                type="button"
                onClick={() => setSectorFilter(active ? 'ALL' : item.sector)}
                className={`text-left rounded-lg border p-4 transition-colors space-y-1.5 ${
                  active
                    ? 'border-blue-600 bg-blue-600/10'
                    : up
                    ? 'border-emerald-500/25 bg-emerald-500/5 hover:border-emerald-500/50'
                    : 'border-red-500/25 bg-red-500/5 hover:border-red-500/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                    {item.sector}
                  </span>
                  <span
                    className={`text-xs font-mono-num font-semibold shrink-0 ${
                      up ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {up ? '+' : ''}
                    {item.avgChangePct.toFixed(2)}%
                  </span>
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-num">
                  {item.advancers} Adv / {item.decliners} Dec · {item.activeCatalysts} catalysts
                </div>
                <div className="text-xs text-neutral-600 dark:text-neutral-300">
                  Leader: {item.topMoverTicker} ({item.topMoverPct >= 0 ? '+' : ''}
                  {item.topMoverPct.toFixed(2)}%)
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Advanced Stock Scanner */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              Dynamic Equity Scanner ({filteredScanner.length} / {overview.scannerRows.length} Stocks)
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Filter all active NSE & BSE equities by movement magnitude, exchange, sector, and catalyst attribution state.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter ticker, name, ISIN..."
            className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100"
          />
          <select
            value={exchangeFilter}
            onChange={(e) => setExchangeFilter(e.target.value as 'ALL' | 'NSE' | 'BSE')}
            className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100"
          >
            <option value="ALL">All Exchanges (NSE & BSE)</option>
            <option value="NSE">NSE Only</option>
            <option value="BSE">BSE Only</option>
          </select>
          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100"
          >
            <option value="ALL">All Sectors</option>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={catalystFilter}
            onChange={(e) => setCatalystFilter(e.target.value)}
            className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100"
          >
            <option value="ALL">All Catalyst States</option>
            <option value="identified">Primary Catalyst Identified</option>
            <option value="conflicting">Conflicting Catalysts</option>
            <option value="no_clear_catalyst">No Clear Catalyst</option>
            <option value="small_movement">Routine Session</option>
          </select>
          <select
            value={String(minMovePct)}
            onChange={(e) => setMinMovePct(Number(e.target.value))}
            className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-900 dark:text-neutral-100"
          >
            <option value="0">Any Price Move</option>
            <option value="1">Move ≥ 1.0%</option>
            <option value="2">Move ≥ 2.0%</option>
            <option value="3">Move ≥ 3.0%</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                <th className="py-2.5 pr-4 font-medium">Equity</th>
                <th className="py-2.5 px-3 font-medium">Exchange · Sector</th>
                <th className="py-2.5 px-3 font-medium text-right">Price</th>
                <th className="py-2.5 px-3 font-medium text-right">Change</th>
                <th className="py-2.5 px-3 font-medium">Catalyst State</th>
                <th className="py-2.5 pl-3 font-medium">Primary Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {filteredScanner.slice(0, 60).map((row) => {
                const unavailable = row.quote.freshnessStatus === 'unavailable';
                const up = row.quote.changePct >= 0;
                return (
                  <tr
                    key={row.stock.ticker}
                    onClick={() => onSelectStock(row.stock.ticker)}
                    className="hover:bg-neutral-50 dark:hover:bg-neutral-900/60 cursor-pointer transition-colors"
                  >
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                        {row.stock.ticker}
                      </div>
                      <div className="text-neutral-500 dark:text-neutral-400 truncate max-w-[190px]">
                        {row.stock.companyName}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                      {row.stock.exchange} · {row.stock.sector}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-neutral-900 dark:text-neutral-100">
                      {unavailable ? '—' : `₹${row.quote.price.toFixed(2)}`}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono-num font-semibold ${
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
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-neutral-700 dark:text-neutral-300">
                      {formatCatalystState(row.catalystState)}
                    </td>
                    <td className="py-3 pl-3 text-neutral-600 dark:text-neutral-400 max-w-xs truncate">
                      {row.primaryCatalyst
                        ? `${row.primaryCatalyst.title} (${row.primaryCatalyst.relevanceScore}/100)`
                        : row.catalystState === 'no_clear_catalyst'
                        ? 'No clear public news catalyst identified.'
                        : 'No material catalyst above threshold'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function FocusStockCard({
  row,
  onSelect,
}: {
  row: ScannerRow;
  onSelect: (ticker: string) => void;
}) {
  const unavailable = row.quote.freshnessStatus === 'unavailable';
  const up = row.quote.changePct >= 0;

  return (
    <button
      type="button"
      onClick={() => onSelect(row.stock.ticker)}
      className="text-left rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 p-4 hover:border-blue-500/60 transition-colors space-y-2.5 flex flex-col justify-between"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {row.stock.ticker}
            </span>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              {row.stock.exchange} · {row.stock.sector}
            </span>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate max-w-[210px]">
            {row.stock.companyName}
          </p>
        </div>

        <div className="text-right font-mono-num shrink-0">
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
      </div>

      <div className="space-y-1 pt-1 border-t border-neutral-200/70 dark:border-neutral-800">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-neutral-800 dark:text-neutral-200">
            {formatCatalystState(row.catalystState)}
          </span>
          {row.stock.scenarioTag && (
            <span className="text-blue-600 dark:text-blue-400">{row.stock.scenarioTag}</span>
          )}
        </div>
        <p className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-2">
          {row.primaryCatalyst
            ? row.primaryCatalyst.title
            : row.catalystState === 'no_clear_catalyst'
            ? 'No clear public news catalyst identified.'
            : 'Routine range-bound trading without material catalyst.'}
        </p>
      </div>
    </button>
  );
}

function MoverTable({
  title,
  rows,
  positive,
  onSelectStock,
}: {
  title: string;
  rows: ScannerRow[];
  positive: boolean;
  onSelectStock: (ticker: string) => void;
}) {
  return (
    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
          {title}
        </h3>
        {positive ? (
          <ArrowUpRight className="w-4 h-4 text-emerald-500" />
        ) : (
          <ArrowDownRight className="w-4 h-4 text-red-500" />
        )}
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
          No priced equities available in the current research mode.
        </p>
      ) : (
        <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {rows.map((row) => (
            <button
              key={row.stock.ticker}
              type="button"
              onClick={() => onSelectStock(row.stock.ticker)}
              className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-900/50 -mx-2 px-2 rounded-md transition-colors"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  {row.stock.ticker}
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate max-w-[230px]">
                  {row.primaryCatalyst
                    ? row.primaryCatalyst.title
                    : row.stock.companyName}
                </div>
              </div>
              <div className="text-right font-mono-num shrink-0">
                <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  ₹{row.quote.price.toFixed(2)}
                </div>
                <div
                  className={`text-xs font-semibold ${
                    row.quote.changePct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {row.quote.changePct >= 0 ? '+' : ''}
                  {row.quote.changePct.toFixed(2)}%
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function formatCatalystState(state: ScannerRow['catalystState']): string {
  switch (state) {
    case 'identified':
      return 'Catalyst Identified';
    case 'conflicting':
      return 'Conflicting Signals';
    case 'no_clear_catalyst':
      return 'No Clear Catalyst';
    case 'small_movement':
      return 'Routine Move';
    case 'unavailable':
      return 'Data Unavailable';
  }
}
