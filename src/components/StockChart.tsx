import { useEffect, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  IChartApi,
  SeriesMarker,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import { MovementAnalysis, OhlcvBar, RankedNewsItem } from '../types/newslens.ts';

interface StockChartProps {
  ticker: string;
  bars: OhlcvBar[];
  prevClose: number;
  rankedFeed: RankedNewsItem[];
  movement: MovementAnalysis;
  theme: 'dark' | 'light';
  selectedArticleId: string | null;
  onSelectArticle: (article: RankedNewsItem) => void;
  onChartInteraction: (action: string) => void;
}

export function StockChart({
  ticker,
  bars,
  prevClose,
  rankedFeed,
  movement,
  theme,
  selectedArticleId,
  onSelectArticle,
  onChartInteraction,
}: StockChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [chartType, setChartType] = useState<'area' | 'candlestick'>('candlestick');
  const [hoverInfo, setHoverInfo] = useState<{
    price: number;
    timeStr: string;
    changePct: number;
  } | null>(null);

  const markerArticles = rankedFeed.slice(0, 8);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || bars.length === 0) return;

    const isDark = theme === 'dark';
    const chart = createChart(el, {
      width: el.clientWidth,
      height: 340,
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#0F1520' : '#FFFFFF' },
        textColor: isDark ? '#94A3B8' : '#475569',
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)' },
        horzLines: { color: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)' },
      },
      rightPriceScale: {
        borderColor: isDark ? '#1E293B' : '#E2E8F0',
      },
      timeScale: {
        borderColor: isDark ? '#1E293B' : '#E2E8F0',
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: {
        vertLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.25)',
          labelBackgroundColor: isDark ? '#1E293B' : '#0F172A',
        },
        horzLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.25)',
          labelBackgroundColor: isDark ? '#1E293B' : '#0F172A',
        },
      },
    });
    chartRef.current = chart;

    const isUp = bars[bars.length - 1].close >= prevClose;
    const series =
      chartType === 'candlestick'
        ? chart.addSeries(CandlestickSeries, {
            upColor: '#16A34A',
            downColor: '#DC2626',
            borderVisible: false,
            wickUpColor: '#16A34A',
            wickDownColor: '#DC2626',
          })
        : chart.addSeries(AreaSeries, {
            lineColor: isUp ? '#16A34A' : '#DC2626',
            topColor: isUp ? 'rgba(22, 163, 74, 0.28)' : 'rgba(220, 38, 38, 0.28)',
            bottomColor: isUp ? 'rgba(22, 163, 74, 0.02)' : 'rgba(220, 38, 38, 0.02)',
            lineWidth: 2,
          });

    if (chartType === 'candlestick') {
      series.setData(
        bars.map((b) => ({
          time: b.time as UTCTimestamp,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        }))
      );
    } else {
      series.setData(
        bars.map((b) => ({
          time: b.time as UTCTimestamp,
          value: b.close,
        }))
      );
    }

    // Map news & onset markers onto nearest bar timestamps
    const markers: SeriesMarker<Time>[] = [];
    const markerTimeToArticle = new Map<number, RankedNewsItem>();

    if (movement.hasSignificantMove && movement.movementOnsetTimeSec) {
      const onsetBar = findNearestBar(bars, movement.movementOnsetTimeSec);
      if (onsetBar) {
        markers.push({
          time: onsetBar.time as UTCTimestamp,
          position: movement.movementDirection === 'down' ? 'aboveBar' : 'belowBar',
          color: '#D97706',
          shape: movement.movementDirection === 'down' ? 'arrowDown' : 'arrowUp',
          text: 'Onset',
        });
      }
    }

    markerArticles.forEach((article, idx) => {
      const bar = findNearestBar(bars, article.publishedTimeSec);
      if (!bar) return;
      markerTimeToArticle.set(bar.time, article);
      const isSelected = article.id === selectedArticleId;
      const color =
        article.sentiment === 'Positive'
          ? '#16A34A'
          : article.sentiment === 'Negative'
          ? '#DC2626'
          : '#2563EB';
      markers.push({
        time: bar.time as UTCTimestamp,
        position: article.sentiment === 'Negative' ? 'aboveBar' : 'belowBar',
        color: isSelected ? '#F59E0B' : color,
        shape: 'circle',
        text: `N${idx + 1}`,
      });
    });

    markers.sort((a, b) => Number(a.time) - Number(b.time));
    createSeriesMarkers(series, markers);
    chart.timeScale().fitContent();

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHoverInfo(null);
        return;
      }
      const datum = param.seriesData.get(series) as
        | { close?: number; value?: number }
        | undefined;
      const price = datum?.close ?? datum?.value;
      if (typeof price === 'number' && prevClose > 0) {
        const changePct = Number((((price - prevClose) / prevClose) * 100).toFixed(2));
        const timeStr = new Date(Number(param.time) * 1000).toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });
        setHoverInfo({ price, timeStr: `${timeStr} IST`, changePct });
      }
    });

    chart.subscribeClick((param) => {
      if (!param.time) return;
      const matched = markerTimeToArticle.get(Number(param.time));
      if (matched) {
        onSelectArticle(matched);
        onChartInteraction(`chart_marker_click:${matched.id}`);
      }
    });

    const handleResize = () => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
      chartRef.current = null;
    };
  }, [bars, prevClose, theme, chartType, selectedArticleId]);

  if (bars.length === 0) {
    return (
      <div className="h-[340px] flex flex-col items-center justify-center rounded-lg border border-dashed border-neutral-300 dark:border-neutral-800 bg-neutral-100/50 dark:bg-neutral-900/40 px-6 text-center">
        <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
          Price series unavailable for {ticker} in current mode
        </p>
        <p className="mt-1.5 max-w-md text-xs text-neutral-500 dark:text-neutral-400">
          NewsLens never fabricates market prices. Import authorized OHLCV CSV data in Settings or switch to Demo Mode to inspect simulated intraday charts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs text-neutral-500 dark:text-neutral-400">
          <span>Intraday 5m Chart (IST)</span>
          <span aria-hidden="true">·</span>
          {hoverInfo ? (
            <span className="font-mono-num text-neutral-900 dark:text-neutral-100">
              {hoverInfo.timeStr} · ₹{hoverInfo.price.toFixed(2)} (
              {hoverInfo.changePct >= 0 ? '+' : ''}
              {hoverInfo.changePct.toFixed(2)}%)
            </span>
          ) : (
            <span>Click markers (N1–N{markerArticles.length}) to inspect catalysts</span>
          )}
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 p-1 border border-neutral-200 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => {
              setChartType('candlestick');
              onChartInteraction('toggle_candlestick');
            }}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartType === 'candlestick'
                ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            Candles
          </button>
          <button
            type="button"
            onClick={() => {
              setChartType('area');
              onChartInteraction('toggle_area');
            }}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              chartType === 'area'
                ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            Area
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="w-full overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800"
      />

      {markerArticles.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-neutral-500 dark:text-neutral-400 mr-1">
            Chart Markers:
          </span>
          {markerArticles.map((art, idx) => {
            const active = art.id === selectedArticleId;
            return (
              <button
                key={art.id}
                type="button"
                onClick={() => {
                  onSelectArticle(art);
                  onChartInteraction(`marker_chip_click:${art.id}`);
                }}
                className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 font-mono-num ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
                }`}
                title={art.title}
              >
                N{idx + 1} · {formatIstShort(art.publishedAt)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function findNearestBar(bars: OhlcvBar[], targetSec: number): OhlcvBar | null {
  if (!bars.length) return null;
  let best = bars[0];
  let bestDiff = Math.abs(bars[0].time - targetSec);
  for (const bar of bars) {
    const diff = Math.abs(bar.time - targetSec);
    if (diff < bestDiff) {
      best = bar;
      bestDiff = diff;
    }
  }
  return best;
}

function formatIstShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}
