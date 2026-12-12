import { MovementAnalysis, MovementThresholds, OhlcvBar } from '../types/newslens.ts';

export const DEFAULT_MOVEMENT_THRESHOLDS: MovementThresholds = {
  dailyPct: 2.0,
  sudden15mPct: 1.0,
};

/**
 * Evaluates significant daily price changes (>= dailyPct) and sudden intraday moves
 * (>= sudden15mPct over a 15-minute window), recording exact movement onset timestamp.
 */
export function detectPriceMovement(
  bars: OhlcvBar[],
  prevClose: number,
  thresholds: MovementThresholds = DEFAULT_MOVEMENT_THRESHOLDS
): MovementAnalysis {
  if (!bars.length || prevClose <= 0) {
    return {
      hasSignificantMove: false,
      dailyChangePct: 0,
      sudden15mChangePct: 0,
      movementDirection: 'flat',
      movementOnsetIso: null,
      movementOnsetTimeSec: null,
      thresholdsUsed: thresholds,
      triggerReason: 'Insufficient price bars to evaluate movement.',
    };
  }

  const latest = bars[bars.length - 1];
  const dailyChangePct = Number((((latest.close - prevClose) / prevClose) * 100).toFixed(2));

  // Scan rolling 15-minute windows (approx 3 x 5-min bars, or timestamp diff <= 900s)
  let maxAbs15mPct = 0;
  let signedMax15mPct = 0;
  let firstAbnormalBar: OhlcvBar | null = null;

  for (let i = 1; i < bars.length; i++) {
    const cur = bars[i];
    // Find reference bar ~15 minutes earlier (900 seconds)
    let refBar = bars[Math.max(0, i - 3)];
    for (let j = i - 1; j >= 0; j--) {
      if (cur.time - bars[j].time >= 900) {
        refBar = bars[j];
        break;
      }
    }

    const windowChangePct = ((cur.close - refBar.close) / refBar.close) * 100;
    const cumDailyAtCur = ((cur.close - prevClose) / prevClose) * 100;

    if (Math.abs(windowChangePct) > maxAbs15mPct) {
      maxAbs15mPct = Math.abs(windowChangePct);
      signedMax15mPct = Number(windowChangePct.toFixed(2));
    }

    if (
      !firstAbnormalBar &&
      (Math.abs(windowChangePct) >= thresholds.sudden15mPct ||
        Math.abs(cumDailyAtCur) >= thresholds.dailyPct * 0.65)
    ) {
      // Mark the preceding or current impulse bar as onset
      firstAbnormalBar = refBar.time < cur.time ? bars[Math.max(0, i - 1)] : cur;
    }
  }

  const dailyBreached = Math.abs(dailyChangePct) >= thresholds.dailyPct;
  const suddenBreached = maxAbs15mPct >= thresholds.sudden15mPct;
  const hasSignificantMove = dailyBreached || suddenBreached;

  const direction: 'up' | 'down' | 'flat' =
    dailyChangePct > 0.15 ? 'up' : dailyChangePct < -0.15 ? 'down' : 'flat';

  const onsetTimeSec = hasSignificantMove
    ? firstAbnormalBar?.time ?? bars[Math.floor(bars.length / 3)].time
    : null;

  const triggerParts: string[] = [];
  if (dailyBreached) {
    triggerParts.push(
      `Daily move ${dailyChangePct >= 0 ? '+' : ''}${dailyChangePct.toFixed(2)}% exceeds ±${thresholds.dailyPct}%`
    );
  }
  if (suddenBreached) {
    triggerParts.push(
      `15m move ${signedMax15mPct >= 0 ? '+' : ''}${signedMax15mPct.toFixed(2)}% exceeds ±${thresholds.sudden15mPct}%`
    );
  }

  return {
    hasSignificantMove,
    dailyChangePct,
    sudden15mChangePct: signedMax15mPct,
    movementDirection: direction,
    movementOnsetIso: onsetTimeSec ? new Date(onsetTimeSec * 1000).toISOString() : null,
    movementOnsetTimeSec: onsetTimeSec,
    thresholdsUsed: thresholds,
    triggerReason:
      triggerParts.length > 0
        ? triggerParts.join(' · ')
        : `Normal trading range (${dailyChangePct >= 0 ? '+' : ''}${dailyChangePct.toFixed(2)}% daily, ${signedMax15mPct >= 0 ? '+' : ''}${signedMax15mPct.toFixed(2)}% 15m).`,
  };
}
