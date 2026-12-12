import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Database, Play, Upload } from 'lucide-react';
import {
  AnalyticsEvent,
  NotificationItem,
  ResearchMode,
  SourceHealth,
  UserPreferences,
} from '../types/newslens.ts';
import {
  fetchPipelineHealth,
  fetchServerAnalytics,
  importPrivateOhlcvCsv,
  importStockMasterCsv,
  loadLocalAnalytics,
  OverviewResponse,
  runLivePipelineIngestion,
} from '../services/apiClient.ts';

interface AdminAndSettingsViewProps {
  overview: OverviewResponse;
  preferences: UserPreferences;
  watchlist: string[];
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
  onUpdatePreferences: (next: UserPreferences) => void;
  onSelectStock: (ticker: string) => void;
  onDataMutated: () => void;
}

const SAMPLE_PRIVATE_OHLCV = `timestamp,open,high,low,close,volume
2026-12-11T09:15:00+05:30,4115.0,4122.5,4102.0,4108.0,61000
2026-12-11T09:30:00+05:30,4108.0,4111.0,4074.0,4078.0,98000
2026-12-11T09:45:00+05:30,4078.0,4080.0,4012.0,4018.5,142000
2026-12-11T10:00:00+05:30,4018.5,4024.0,3985.0,3992.0,115000
2026-12-11T10:15:00+05:30,3992.0,4005.0,3965.0,3972.0,88000`;

const SAMPLE_STOCK_MASTER_CSV = `SYMBOL,NAME OF COMPANY,SERIES,DATE OF LISTING,PAID UP VALUE,MARKET LOT,ISIN NUMBER,FACE VALUE
KPITTECH,KPIT Technologies Limited,EQ,22-APR-2019,10,1,INE04I401011,10
TATATECH,Tata Technologies Limited,EQ,30-NOV-2023,2,1,INE142M01025,2`;

export function AdminAndSettingsView({
  preferences,
  notifications,
  onMarkAllRead,
  onUpdatePreferences,
  onSelectStock,
  onDataMutated,
}: AdminAndSettingsViewProps) {
  const [sourceHealth, setSourceHealth] = useState<SourceHealth[]>([]);
  const [pipelineMeta, setPipelineMeta] = useState<{
    liveArticlesCount: number;
    stockMasterCount: number;
    summaryCacheSize: number;
    privateOhlcvTickers: string[];
    geminiQuotaState: { quotaExhausted: boolean; callsToday: number; cacheHits: number; lastError?: string };
  } | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [ingestMessage, setIngestMessage] = useState<string | null>(null);

  const [privateTicker, setPrivateTicker] = useState('TCS');
  const [privateCsv, setPrivateCsv] = useState('');
  const [privateMsg, setPrivateMsg] = useState<string | null>(null);

  const [masterCsv, setMasterCsv] = useState('');
  const [masterMsg, setMasterMsg] = useState<string | null>(null);

  const [analyticsEvents, setAnalyticsEvents] = useState<AnalyticsEvent[]>(() =>
    loadLocalAnalytics()
  );

  const loadHealthAndAnalytics = async () => {
    try {
      const [h, a] = await Promise.all([fetchPipelineHealth(), fetchServerAnalytics()]);
      setSourceHealth(h.sourceHealth);
      setPipelineMeta({
        liveArticlesCount: h.liveArticlesCount,
        stockMasterCount: h.stockMasterCount,
        summaryCacheSize: h.summaryCacheSize,
        privateOhlcvTickers: h.privateOhlcvTickers,
        geminiQuotaState: h.geminiQuotaState,
      });
      if (a.events.length > 0) {
        setAnalyticsEvents(a.events);
      }
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    void loadHealthAndAnalytics();
  }, []);

  const handleRunIngestion = async () => {
    setIngesting(true);
    setIngestMessage(null);
    try {
      const res = await runLivePipelineIngestion();
      setSourceHealth(res.sourceHealth);
      setIngestMessage(
        `Ingested ${res.fetchedRaw} raw headlines · matched ${res.matchedEquities} equities · stored ${res.storedUnique} unique articles (${res.deduplicated} deduplicated).`
      );
      await loadHealthAndAnalytics();
      onDataMutated();
    } catch (err) {
      setIngestMessage(err instanceof Error ? err.message : 'Pipeline ingestion failed.');
    } finally {
      setIngesting(false);
    }
  };

  const handleImportPrivateOhlcv = async () => {
    setPrivateMsg(null);
    try {
      const res = await importPrivateOhlcvCsv(privateTicker, privateCsv, 'Authorized Personal CSV');
      setPrivateMsg(
        `Imported ${res.barsStored} OHLCV bars for ${res.ticker}. Switch to Private Local Mode to inspect.`
      );
      await loadHealthAndAnalytics();
      onDataMutated();
    } catch (err) {
      setPrivateMsg(err instanceof Error ? err.message : 'Failed to import OHLCV CSV.');
    }
  };

  const handleImportStockMaster = async () => {
    setMasterMsg(null);
    try {
      const res = await importStockMasterCsv(masterCsv);
      setMasterMsg(`Stock Master synced: ${res.added} added, ${res.updated} updated (${res.total} total equities).`);
      await loadHealthAndAnalytics();
      onDataMutated();
    } catch (err) {
      setMasterMsg(err instanceof Error ? err.message : 'Failed to sync Stock Master CSV.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Row 1: Preferences & Threshold Controls + Simulated Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              Research Mode & Detection Preferences
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Configure movement thresholds, data modes, and simulated notification rules.
            </p>
          </div>

          <div className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label className="block font-medium text-neutral-700 dark:text-neutral-300">
                Research Mode
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'demo', label: 'Demo (Simulated)' },
                    { id: 'public_live', label: 'Public Live (GDELT/RSS)' },
                    { id: 'private_local', label: 'Private Local CSV' },
                  ] as Array<{ id: ResearchMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      onUpdatePreferences({ ...preferences, researchMode: m.id })
                    }
                    className={`px-3 py-2 rounded-lg border font-medium transition-colors ${
                      preferences.researchMode === m.id
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="block font-medium text-neutral-700 dark:text-neutral-300">
                  Daily Move Threshold (%)
                </label>
                <input
                  type="number"
                  step="0.25"
                  min="0.5"
                  max="15"
                  value={preferences.dailyThresholdPct}
                  onChange={(e) =>
                    onUpdatePreferences({
                      ...preferences,
                      dailyThresholdPct: Number(e.target.value) || 2.0,
                    })
                  }
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 font-mono-num text-neutral-900 dark:text-neutral-100"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-neutral-700 dark:text-neutral-300">
                  Sudden 15m Move Threshold (%)
                </label>
                <input
                  type="number"
                  step="0.25"
                  min="0.25"
                  max="10"
                  value={preferences.sudden15mThresholdPct}
                  onChange={(e) =>
                    onUpdatePreferences({
                      ...preferences,
                      sudden15mThresholdPct: Number(e.target.value) || 1.0,
                    })
                  }
                  className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 font-mono-num text-neutral-900 dark:text-neutral-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300">
                <input
                  type="checkbox"
                  checked={preferences.alertsEnabled}
                  onChange={(e) =>
                    onUpdatePreferences({ ...preferences, alertsEnabled: e.target.checked })
                  }
                />
                Enable catalyst alert triggers
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300">
                <input
                  type="checkbox"
                  checked={preferences.alertOnWatchlistOnly}
                  onChange={(e) =>
                    onUpdatePreferences({ ...preferences, alertOnWatchlistOnly: e.target.checked })
                  }
                />
                Restrict alerts to watchlist only
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300">
                <input
                  type="checkbox"
                  checked={preferences.simulateStaleData}
                  onChange={(e) =>
                    onUpdatePreferences({ ...preferences, simulateStaleData: e.target.checked })
                  }
                />
                Simulate stale-data warning state
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-neutral-700 dark:text-neutral-300">
                <input
                  type="checkbox"
                  checked={preferences.simulateErrorState}
                  onChange={(e) =>
                    onUpdatePreferences({ ...preferences, simulateErrorState: e.target.checked })
                  }
                />
                Simulate upstream error state
              </label>
            </div>
          </div>
        </section>

        {/* Simulated Notifications Feed */}
        <section className="lg:col-span-6 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-500" />
              <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                Catalyst Alerts ({notifications.filter((n) => !n.read).length} unread)
              </h2>
            </div>
            <button
              type="button"
              onClick={onMarkAllRead}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Mark all read
            </button>
          </div>

          {!preferences.alertsEnabled ? (
            <p className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
              Simulated alerts are currently paused in your preferences.
            </p>
          ) : notifications.length === 0 ? (
            <p className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
              No alert triggers match your current threshold and watchlist criteria.
            </p>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-[300px] overflow-y-auto pr-1">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectStock(n.ticker)}
                  className="w-full py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-900/50 rounded-md px-2 -mx-2 transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {n.ticker} · {n.title}
                    </span>
                    <span className="text-neutral-500 dark:text-neutral-400 font-mono-num shrink-0">
                      {n.read ? 'Read' : 'New'}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">{n.detail}</p>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Row 2: Private Local OHLCV Importer & Dynamic NSE/BSE Stock Master Importer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                Private Research Mode: Local OHLCV Import
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Import personal-use authorized OHLCV CSV bars without public redistribution.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPrivateCsv(SAMPLE_PRIVATE_OHLCV)}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Load Sample CSV
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-3">
              <label className="font-medium text-neutral-700 dark:text-neutral-300">Ticker:</label>
              <input
                type="text"
                value={privateTicker}
                onChange={(e) => setPrivateTicker(e.target.value.toUpperCase())}
                className="w-32 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 py-1.5 font-mono-num text-neutral-900 dark:text-neutral-100"
              />
              {pipelineMeta?.privateOhlcvTickers.length ? (
                <span className="text-neutral-500 dark:text-neutral-400">
                  Imported: {pipelineMeta.privateOhlcvTickers.join(', ')}
                </span>
              ) : null}
            </div>

            <textarea
              rows={5}
              value={privateCsv}
              onChange={(e) => setPrivateCsv(e.target.value)}
              placeholder="timestamp,open,high,low,close,volume"
              className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-3 font-mono-num text-xs text-neutral-900 dark:text-neutral-100"
            />

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleImportPrivateOhlcv}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Local Price Data
              </button>
              {privateMsg && (
                <span className="text-xs text-emerald-600 dark:text-emerald-400">{privateMsg}</span>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                Dynamic NSE / BSE Stock Master Sync
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Paste NSE EQUITY_L.csv rows to dynamically register additional listed equities.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMasterCsv(SAMPLE_STOCK_MASTER_CSV)}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Load Sample Rows
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <textarea
              rows={6}
              value={masterCsv}
              onChange={(e) => setMasterCsv(e.target.value)}
              placeholder="SYMBOL,NAME OF COMPANY,SERIES,DATE OF LISTING,PAID UP VALUE,MARKET LOT,ISIN NUMBER,FACE VALUE"
              className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-3 font-mono-num text-xs text-neutral-900 dark:text-neutral-100"
            />
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleImportStockMaster}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium border border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
              >
                <Database className="w-3.5 h-3.5" />
                Sync Stock Master CSV
              </button>
              {masterMsg && (
                <span className="text-xs text-emerald-600 dark:text-emerald-400">{masterMsg}</span>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Row 3: Admin Source & Pipeline Health + Product Analytics */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              Source & Pipeline Health Dashboard
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Zero-cost automated ingestion (GDELT DOC 2.0 + Permitted RSS) & Gemini Free Tier cache efficiency.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunIngestion}
            disabled={ingesting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {ingesting ? 'Ingesting GDELT & RSS...' : 'Run Live GDELT & RSS Ingestion'}
          </button>
        </div>

        {ingestMessage && (
          <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 text-xs text-blue-800 dark:text-blue-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{ingestMessage}</span>
          </div>
        )}

        {pipelineMeta && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3.5">
              <p className="text-neutral-500 dark:text-neutral-400">Active Stock Master</p>
              <p className="mt-1 text-lg font-semibold font-mono-num text-neutral-900 dark:text-neutral-100">
                {pipelineMeta.stockMasterCount} equities
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3.5">
              <p className="text-neutral-500 dark:text-neutral-400">Live Ingested News</p>
              <p className="mt-1 text-lg font-semibold font-mono-num text-neutral-900 dark:text-neutral-100">
                {pipelineMeta.liveArticlesCount} unique
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3.5">
              <p className="text-neutral-500 dark:text-neutral-400">Gemini Calls / Cache Hits</p>
              <p className="mt-1 text-lg font-semibold font-mono-num text-neutral-900 dark:text-neutral-100">
                {pipelineMeta.geminiQuotaState.callsToday} / {pipelineMeta.geminiQuotaState.cacheHits}
              </p>
            </div>
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3.5">
              <p className="text-neutral-500 dark:text-neutral-400">Summary Cache Entries</p>
              <p className="mt-1 text-lg font-semibold font-mono-num text-neutral-900 dark:text-neutral-100">
                {pipelineMeta.summaryCacheSize} cached
              </p>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                <th className="py-2 pr-4 font-medium">Connector</th>
                <th className="py-2 px-3 font-medium">Status</th>
                <th className="py-2 px-3 font-medium text-right">Items</th>
                <th className="py-2 px-3 font-medium text-right">Filtered / Dup</th>
                <th className="py-2 pl-3 font-medium">Licensing & Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {sourceHealth.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 pr-4 font-medium text-neutral-900 dark:text-neutral-100">
                    {s.name}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`font-medium ${
                        s.status === 'healthy'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : s.status === 'degraded' || s.status === 'rate_limited'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-neutral-700 dark:text-neutral-300">
                    {s.itemsFetched}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-neutral-700 dark:text-neutral-300">
                    {s.itemsDeduplicated}
                  </td>
                  <td className="py-2.5 pl-3 text-neutral-500 dark:text-neutral-400">
                    {s.errorMessage ? `${s.licenseNote} (${s.errorMessage})` : s.licenseNote}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 4: Product Analytics Event Logger */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Product Analytics Event Log ({analyticsEvents.length})
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Tracks widget impressions, expands, news clicks, chart interactions, watchlist catalyst clicks, and feedback.
            </p>
          </div>
        </div>

        {analyticsEvents.length === 0 ? (
          <p className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
            Interact with charts, catalysts, or watchlists to populate analytics telemetry.
          </p>
        ) : (
          <div className="max-h-56 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800 text-xs">
            {analyticsEvents.slice(0, 35).map((ev) => (
              <div key={ev.id} className="py-2 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="font-mono-num font-medium text-neutral-900 dark:text-neutral-100">
                    {ev.eventType}
                  </span>
                  {ev.ticker && (
                    <span className="text-blue-600 dark:text-blue-400">{ev.ticker}</span>
                  )}
                  {ev.articleId && (
                    <span className="text-neutral-500 dark:text-neutral-400 font-mono-num">
                      {ev.articleId}
                    </span>
                  )}
                </div>
                <span className="font-mono-num text-neutral-500 dark:text-neutral-400 shrink-0">
                  {new Date(ev.timestamp).toLocaleTimeString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
