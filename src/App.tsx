import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Moon,
  RefreshCw,
  Search,
  Sun,
  User,
} from 'lucide-react';
import {
  AuthUser,
  NotificationItem,
  RankedNewsItem,
  ResearchMode,
  UserPreferences,
} from './types/newslens.ts';
import {
  fetchMarketOverview,
  fetchStockDetail,
  loadPreferences,
  loadWatchlist,
  logAnalyticsEvent,
  OverviewResponse,
  savePreferences,
  saveServerWatchlist,
  saveWatchlistLocal,
  StockDetailResponse,
} from './services/apiClient.ts';
import { StockChart } from './components/StockChart.tsx';
import { NewsLensWidget } from './components/NewsLensWidget.tsx';
import { NewsTimelineAndFeed } from './components/NewsTimelineAndFeed.tsx';
import { NewsDetailModal } from './components/NewsDetailModal.tsx';
import { OverviewAndScanner } from './components/OverviewAndScanner.tsx';
import { WatchlistView } from './components/WatchlistView.tsx';
import { AdminAndSettingsView } from './components/AdminAndSettingsView.tsx';
import { SearchModal } from './components/SearchModal.tsx';
import { AuthModal } from './components/AuthModal.tsx';

type NavTab = 'overview' | 'scanner' | 'stock' | 'watchlist' | 'admin';

const SCENARIO_TICKERS = [
  'TCS',
  'RELIANCE',
  'INFY',
  'HDFCBANK',
  'ITC',
  'SBIN',
  'TATAMOTORS',
  'AXISBANK',
  'WIPRO',
  'NTPC',
];

export default function App() {
  const [preferences, setPreferences] = useState<UserPreferences>(() => loadPreferences());
  const [watchlist, setWatchlist] = useState<string[]>(() => loadWatchlist());
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedTicker, setSelectedTicker] = useState<string>('TCS');

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [stockDetail, setStockDetail] = useState<StockDetailResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(true);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedArticle, setSelectedArticle] = useState<RankedNewsItem | null>(null);
  const [highlightedArticleId, setHighlightedArticleId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() => new Set());

  // Sync Tailwind dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    savePreferences(preferences);
  }, [preferences]);

  const loadOverviewData = useCallback(async () => {
    setLoadingOverview(true);
    setErrorMessage(null);
    try {
      const data = await fetchMarketOverview(preferences);
      setOverview(data);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load market intelligence.');
    } finally {
      setLoadingOverview(false);
    }
  }, [preferences]);

  const loadDetailData = useCallback(
    async (ticker: string) => {
      setLoadingDetail(true);
      setErrorMessage(null);
      try {
        const data = await fetchStockDetail(ticker, preferences);
        setStockDetail(data);
        setHighlightedArticleId(data.assessment.primaryCatalyst?.id ?? null);
        void logAnalyticsEvent({
          eventType: 'widget_impression',
          ticker: data.stock.ticker,
          metadata: { state: data.assessment.state, mode: preferences.researchMode },
        });
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : `Unable to load ${ticker} details.`);
      } finally {
        setLoadingDetail(false);
      }
    },
    [preferences]
  );

  useEffect(() => {
    void loadOverviewData();
  }, [loadOverviewData]);

  useEffect(() => {
    if (activeTab === 'stock') {
      void loadDetailData(selectedTicker);
    }
  }, [activeTab, selectedTicker, loadDetailData]);

  const handleOpenStock = (ticker: string, fromCatalystClick = false) => {
    setSelectedTicker(ticker);
    setActiveTab('stock');
    if (fromCatalystClick) {
      void logAnalyticsEvent({
        eventType: 'watchlist_catalyst_click',
        ticker,
      });
    }
  };

  const handleToggleWatchlist = (ticker: string) => {
    setWatchlist((prev) => {
      const exists = prev.includes(ticker);
      const next = exists ? prev.filter((t) => t !== ticker) : [ticker, ...prev];
      saveWatchlistLocal(next);
      if (authToken) {
        void saveServerWatchlist(authToken, next);
      }
      return next;
    });
  };

  const handleSelectArticle = (article: RankedNewsItem, openModal = true) => {
    setHighlightedArticleId(article.id);
    if (openModal) {
      setSelectedArticle(article);
      void logAnalyticsEvent({
        eventType: 'news_click',
        ticker: selectedTicker,
        articleId: article.id,
        metadata: { relevanceScore: article.relevanceScore },
      });
    }
  };

  const handleSummaryUpdated = (
    articleId: string,
    summary: string,
    provider: 'gemini' | 'deterministic'
  ) => {
    setStockDetail((prev) => {
      if (!prev) return prev;
      const patchItem = (item: RankedNewsItem): RankedNewsItem =>
        item.id === articleId
          ? { ...item, oneLineSummary: summary, aiSummaryProvider: provider }
          : item;
      return {
        ...prev,
        assessment: {
          ...prev.assessment,
          primaryCatalyst: prev.assessment.primaryCatalyst
            ? patchItem(prev.assessment.primaryCatalyst)
            : null,
          conflictingCatalysts: prev.assessment.conflictingCatalysts.map(patchItem),
          rankedFeed: prev.assessment.rankedFeed.map(patchItem),
        },
      };
    });
    setSelectedArticle((prev) =>
      prev && prev.id === articleId
        ? { ...prev, oneLineSummary: summary, aiSummaryProvider: provider }
        : prev
    );
  };

  // Derive simulated notifications from active high-relevance catalysts & movers
  const notifications: NotificationItem[] = useMemo(() => {
    if (!overview || !preferences.alertsEnabled) return [];
    const watchedSet = new Set(watchlist);
    return overview.scannerRows
      .filter((r) => !preferences.alertOnWatchlistOnly || watchedSet.has(r.stock.ticker))
      .filter(
        (r) =>
          r.movement.hasSignificantMove &&
          (r.primaryCatalyst
            ? r.primaryCatalyst.relevanceScore >= preferences.minAlertRelevance
            : r.catalystState === 'no_clear_catalyst')
      )
      .slice(0, 10)
      .map((r) => {
        const id = `notif-${r.stock.ticker}-${r.catalystState}`;
        return {
          id,
          ticker: r.stock.ticker,
          title:
            r.catalystState === 'no_clear_catalyst'
              ? `Significant move (${r.quote.changePct >= 0 ? '+' : ''}${r.quote.changePct.toFixed(2)}%) without clear news`
              : `${r.primaryCatalyst?.category ?? 'Catalyst'} (${r.primaryCatalyst?.relevanceScore}/100)`,
          detail:
            r.primaryCatalyst?.title ??
            'Movement threshold breached with no verified prior news catalyst.',
          severity:
            r.catalystState === 'conflicting' || r.catalystState === 'no_clear_catalyst'
              ? 'warning'
              : 'high',
          timestamp: r.quote.updatedAt,
          read: readNotifIds.has(id),
        };
      });
  }, [overview, preferences, watchlist, readNotifIds]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 text-neutral-900 dark:bg-[#0B0F17] dark:text-neutral-100">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 dark:border-neutral-800 bg-white/90 dark:bg-[#0B0F17]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-100 whitespace-nowrap shrink-0"
          >
            NewsLens
          </button>

          {/* Zone 2: 5 Concise Nav Links */}
          <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto text-xs sm:text-sm font-medium">
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'scanner', label: 'Scanner' },
                { id: 'stock', label: 'Stock Detail' },
                { id: 'watchlist', label: `Watchlist (${watchlist.length})` },
                {
                  id: 'admin',
                  label: unreadCount > 0 ? `Alerts & Pipeline (${unreadCount})` : 'Alerts & Pipeline',
                },
              ] as Array<{ id: NavTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === tab.id
                    ? 'border-blue-600 text-neutral-900 dark:text-neutral-100'
                    : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action Button */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search Equity</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Mode & Freshness Toolbar */}
      <div className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-100/70 dark:bg-[#0F1520]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center rounded-lg bg-white dark:bg-neutral-900 p-0.5 border border-neutral-200 dark:border-neutral-800">
              {(
                [
                  { id: 'demo', label: 'Demo (Simulated)' },
                  { id: 'public_live', label: 'Public Live' },
                  { id: 'private_local', label: 'Private Local' },
                ] as Array<{ id: ResearchMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    setPreferences((prev) => ({ ...prev, researchMode: m.id }))
                  }
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                    preferences.researchMode === m.id
                      ? 'bg-blue-600 text-white'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <span className="text-neutral-600 dark:text-neutral-400">
              {preferences.researchMode === 'demo'
                ? 'Demonstration Dataset: Simulated NSE/BSE intraday data & 55+ sample articles'
                : preferences.researchMode === 'public_live'
                ? 'Public Research Mode: Permitted GDELT/RSS metadata only · No fabricated prices'
                : 'Private Research Mode: Local user-imported OHLCV CSV analysis'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                void loadOverviewData();
                if (activeTab === 'stock') void loadDetailData(selectedTicker);
              }}
              className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>

            <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">|</span>

            <button
              type="button"
              onClick={() =>
                setPreferences((prev) => ({
                  ...prev,
                  theme: prev.theme === 'dark' ? 'light' : 'dark',
                }))
              }
              className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
              aria-label="Toggle color theme"
            >
              {preferences.theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5" /> Light
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" /> Dark
                </>
              )}
            </button>

            <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">|</span>

            {authUser ? (
              <button
                type="button"
                onClick={() => {
                  setAuthToken(null);
                  setAuthUser(null);
                }}
                className="inline-flex items-center gap-1.5 text-neutral-700 dark:text-neutral-200 hover:underline whitespace-nowrap shrink-0"
              >
                <User className="w-3.5 h-3.5" />
                {authUser.displayName} (Sign out)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-3.5 h-3.5" />
                Account
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Global Error State */}
        {errorMessage && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Data Service Error
                </p>
                <p className="text-xs text-neutral-700 dark:text-neutral-300">{errorMessage}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPreferences((p) => ({ ...p, simulateErrorState: false }));
                void loadOverviewData();
                if (activeTab === 'stock') void loadDetailData(selectedTicker);
              }}
              className="px-3.5 py-2 rounded-lg text-xs font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
            >
              Retry Connection
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {loadingOverview && !overview && !errorMessage ? (
          <div className="space-y-6 animate-pulse">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((k) => (
                <div
                  key={k}
                  className="h-24 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-200/40 dark:bg-neutral-800/40"
                />
              ))}
            </div>
            <div className="h-72 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-200/40 dark:bg-neutral-800/40" />
          </div>
        ) : null}

        {/* Views */}
        {overview && (activeTab === 'overview' || activeTab === 'scanner') && (
          <OverviewAndScanner
            overview={overview}
            viewMode={activeTab}
            onSelectStock={(ticker) => handleOpenStock(ticker, false)}
            onOpenSearch={() => setSearchOpen(true)}
          />
        )}

        {activeTab === 'stock' && (
          <div className="space-y-6">
            {/* Quick Scenario Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-neutral-500 dark:text-neutral-400 mr-1">
                  Scenario Equities:
                </span>
                {SCENARIO_TICKERS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSelectedTicker(t)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono-num font-medium border transition-colors whitespace-nowrap shrink-0 ${
                      selectedTicker === t
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] text-neutral-700 dark:text-neutral-300 hover:border-neutral-400'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Switch to any NSE/BSE stock →
              </button>
            </div>

            {loadingDetail && !stockDetail ? (
              <div className="h-96 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-200/40 dark:bg-neutral-800/40 animate-pulse" />
            ) : stockDetail ? (
              <>
                {/* Stock Header + Lightweight Chart */}
                <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111827] p-6 space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                        <span>{stockDetail.stock.exchange}</span>
                        <span aria-hidden="true">·</span>
                        <span>{stockDetail.stock.sector}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{stockDetail.stock.isin}</span>
                        <span aria-hidden="true">·</span>
                        <span>{stockDetail.quote.dataSource}</span>
                      </div>
                      <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 text-balance">
                        {stockDetail.stock.companyName} ({stockDetail.stock.ticker})
                      </h1>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right font-mono-num">
                        {stockDetail.quote.freshnessStatus === 'unavailable' ? (
                          <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
                            Price Unavailable
                          </div>
                        ) : (
                          <>
                            <div className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">
                              ₹{stockDetail.quote.price.toFixed(2)}
                            </div>
                            <div
                              className={`text-sm font-semibold ${
                                stockDetail.quote.changePct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {stockDetail.quote.change >= 0 ? '+' : ''}
                              {stockDetail.quote.change.toFixed(2)} (
                              {stockDetail.quote.changePct >= 0 ? '+' : ''}
                              {stockDetail.quote.changePct.toFixed(2)}%)
                            </div>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleWatchlist(stockDetail.stock.ticker)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                          watchlist.includes(stockDetail.stock.ticker)
                            ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                            : 'border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                        }`}
                      >
                        {watchlist.includes(stockDetail.stock.ticker) ? (
                          <>
                            <BookmarkCheck className="w-3.5 h-3.5" />
                            In Watchlist
                          </>
                        ) : (
                          <>
                            <Bookmark className="w-3.5 h-3.5" />
                            Add Watchlist
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Intraday Stats Strip */}
                  {stockDetail.quote.freshnessStatus !== 'unavailable' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-neutral-200 dark:border-neutral-800 py-3 text-xs">
                      <div>
                        <span className="text-neutral-500 dark:text-neutral-400">Prev Close</span>
                        <p className="font-mono-num font-semibold text-neutral-900 dark:text-neutral-100">
                          ₹{stockDetail.quote.prevClose.toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <span className="text-neutral-500 dark:text-neutral-400">Day Range</span>
                        <p className="font-mono-num font-semibold text-neutral-900 dark:text-neutral-100">
                          ₹{stockDetail.quote.low.toFixed(2)} – ₹{stockDetail.quote.high.toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <span className="text-neutral-500 dark:text-neutral-400">Session Volume</span>
                        <p className="font-mono-num font-semibold text-neutral-900 dark:text-neutral-100">
                          {stockDetail.quote.volume.toLocaleString('en-IN')}
                        </p>
                      </div>
                      <div>
                        <span className="text-neutral-500 dark:text-neutral-400">Data Status</span>
                        <p className="font-semibold text-neutral-900 dark:text-neutral-100">
                          {stockDetail.quote.isSimulated ? 'Simulated' : 'Real/Imported'} ·{' '}
                          {stockDetail.quote.freshnessStatus}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Interactive Lightweight Chart */}
                  <StockChart
                    ticker={stockDetail.stock.ticker}
                    bars={stockDetail.bars}
                    prevClose={stockDetail.quote.prevClose}
                    rankedFeed={stockDetail.assessment.rankedFeed}
                    movement={stockDetail.assessment.movement}
                    theme={preferences.theme}
                    selectedArticleId={highlightedArticleId}
                    onSelectArticle={(art) => handleSelectArticle(art, true)}
                    onChartInteraction={(action) => {
                      void logAnalyticsEvent({
                        eventType: 'chart_interaction',
                        ticker: stockDetail.stock.ticker,
                        metadata: { action },
                      });
                    }}
                  />
                </section>

                {/* NewsLens Contextual Widget */}
                <NewsLensWidget
                  assessment={stockDetail.assessment}
                  quote={stockDetail.quote}
                  onInspectArticle={(art) => handleSelectArticle(art, true)}
                  onSummaryUpdated={handleSummaryUpdated}
                  onWidgetExpandToggle={(expanded) => {
                    void logAnalyticsEvent({
                      eventType: 'widget_open',
                      ticker: stockDetail.stock.ticker,
                      metadata: { expanded },
                    });
                  }}
                />

                {/* Interactive Timeline & Ranked News Feed */}
                <NewsTimelineAndFeed
                  ticker={stockDetail.stock.ticker}
                  rankedFeed={stockDetail.assessment.rankedFeed}
                  deduplicatedCount={stockDetail.assessment.deduplicatedCount}
                  excludedCount={stockDetail.assessment.excludedCount}
                  selectedArticleId={highlightedArticleId}
                  onSelectArticle={(art) => handleSelectArticle(art, true)}
                />
              </>
            ) : null}
          </div>
        )}

        {overview && activeTab === 'watchlist' && (
          <WatchlistView
            overview={overview}
            watchlist={watchlist}
            onToggleWatchlist={handleToggleWatchlist}
            onSelectStock={handleOpenStock}
          />
        )}

        {overview && activeTab === 'admin' && (
          <AdminAndSettingsView
            overview={overview}
            preferences={preferences}
            watchlist={watchlist}
            notifications={notifications}
            onMarkAllRead={() =>
              setReadNotifIds(new Set(notifications.map((n) => n.id)))
            }
            onUpdatePreferences={setPreferences}
            onSelectStock={(ticker) => handleOpenStock(ticker, false)}
            onDataMutated={() => {
              void loadOverviewData();
            }}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-neutral-200 dark:border-neutral-800 py-6 px-4 sm:px-6 text-xs text-neutral-500 dark:text-neutral-400">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <span>
            NewsLens · Contextual Financial Intelligence for NSE & BSE Equities (Zero-Cost Architecture)
          </span>
          <span>
            Informational research tool only — not investment advice or buy/sell/hold guidance.
          </span>
        </div>
      </footer>

      {/* Modals */}
      <NewsDetailModal
        article={selectedArticle}
        ticker={selectedTicker}
        onClose={() => setSelectedArticle(null)}
        onSummaryUpdated={handleSummaryUpdated}
        onFeedbackLogged={(articleId, rating) => {
          void logAnalyticsEvent({
            eventType: 'feedback_submit',
            ticker: selectedTicker,
            articleId,
            metadata: { rating },
          });
        }}
      />

      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectStock={(ticker) => handleOpenStock(ticker, false)}
      />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(token, user, serverWatchlist) => {
          setAuthToken(token);
          setAuthUser(user);
          if (serverWatchlist.length > 0) {
            setWatchlist(serverWatchlist);
            saveWatchlistLocal(serverWatchlist);
          }
        }}
      />
    </div>
  );
}
