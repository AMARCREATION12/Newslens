import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { StockMaster } from '../types/newslens.ts';
import { searchStocks } from '../services/apiClient.ts';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectStock: (ticker: string) => void;
}

export function SearchModal({ open, onClose, onSelectStock }: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [exchange, setExchange] = useState<'ALL' | 'NSE' | 'BSE'>('ALL');
  const [results, setResults] = useState<StockMaster[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchStocks(query, exchange);
        if (!cancelled) {
          setResults(res.stocks);
          setTotal(res.total);
        }
      } catch {
        // Ignore
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, exchange]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-xs p-4 pt-16"
      role="dialog"
      aria-modal="true"
      aria-label="Search NSE and BSE equities"
    >
      <div className="w-full max-w-2xl rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 border-b border-neutral-200 dark:border-neutral-800 px-4 py-3">
          <Search className="w-4 h-4 text-neutral-400 shrink-0" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by ticker (TCS), company name, ISIN, BSE code, or alias..."
            className="flex-1 bg-transparent text-sm text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-400"
          />
          <select
            value={exchange}
            onChange={(e) => setExchange(e.target.value as 'ALL' | 'NSE' | 'BSE')}
            className="rounded-md border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-2 py-1 text-xs text-neutral-700 dark:text-neutral-200"
          >
            <option value="ALL">NSE & BSE</option>
            <option value="NSE">NSE</option>
            <option value="BSE">BSE</option>
          </select>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 text-xs text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <span>{loading ? 'Searching stock master...' : `${total} matching equities`}</span>
          <span>Click any row to open NewsLens detail</span>
        </div>

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800">
          {results.length === 0 ? (
            <p className="py-10 text-center text-xs text-neutral-500 dark:text-neutral-400">
              No equities matched "{query}". You can import additional NSE/BSE rows in Admin & Alerts.
            </p>
          ) : (
            results.map((s) => (
              <button
                key={s.ticker}
                type="button"
                onClick={() => {
                  onSelectStock(s.ticker);
                  onClose();
                }}
                className="w-full px-4 py-3 text-left flex items-center justify-between gap-4 hover:bg-neutral-50 dark:hover:bg-neutral-900/60 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {s.ticker}
                    </span>
                    <span className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-num">
                      {s.exchange} · {s.isin}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 truncate">
                    {s.companyName}
                  </p>
                </div>
                <div className="text-right shrink-0 text-xs text-neutral-500 dark:text-neutral-400">
                  <div>{s.sector}</div>
                  {s.scenarioTag && (
                    <div className="text-blue-600 dark:text-blue-400">{s.scenarioTag}</div>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
