import {
  BollingerPoint,
  IndicatorPoint,
  MacdPoint,
  OhlcvCandle,
  TechnicalIndicatorsSnapshot,
} from '../../src/types/market.ts';

function computeSmaArray(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function computeEmaArray(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let ema = sum / period;
  out[period - 1] = ema;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function computeRsiArray(closes: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;

  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function computeTechnicalIndicators(candles: OhlcvCandle[]): {
  snapshot: TechnicalIndicatorsSnapshot;
  series: {
    rsi14: IndicatorPoint[];
    macd: MacdPoint[];
    ema20: IndicatorPoint[];
    ema50: IndicatorPoint[];
    sma20: IndicatorPoint[];
    sma50: IndicatorPoint[];
    bollinger: BollingerPoint[];
  };
} {
  if (candles.length === 0) {
    return {
      snapshot: {
        rsi14: null,
        macd: null,
        ema20: null,
        ema50: null,
        sma20: null,
        sma50: null,
        sma200: null,
        bollinger: null,
        atr14: null,
        volatilityPct: null,
        trend: 'NEUTRAL',
        detectedPatterns: [],
        supportLevels: [],
        resistanceLevels: [],
      },
      series: {
        rsi14: [],
        macd: [],
        ema20: [],
        ema50: [],
        sma20: [],
        sma50: [],
        bollinger: [],
      },
    };
  }

  const closes = candles.map((c) => c.close);
  const rsiArr = computeRsiArray(closes, 14);
  const ema12Arr = computeEmaArray(closes, 12);
  const ema26Arr = computeEmaArray(closes, 26);
  const ema20Arr = computeEmaArray(closes, 20);
  const ema50Arr = computeEmaArray(closes, 50);
  const sma20Arr = computeSmaArray(closes, 20);
  const sma50Arr = computeSmaArray(closes, 50);
  const sma200Arr = computeSmaArray(closes, 200);

  // MACD line where both EMA12 and EMA26 exist
  const macdLineIndices: number[] = [];
  const macdLineValues: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const e12 = ema12Arr[i];
    const e26 = ema26Arr[i];
    if (e12 !== null && e26 !== null) {
      macdLineIndices.push(i);
      macdLineValues.push(e12 - e26);
    }
  }
  const macdSignalRaw = computeEmaArray(macdLineValues, 9);
  const macdSeries: MacdPoint[] = [];
  for (let idx = 0; idx < macdLineIndices.length; idx++) {
    const sig = macdSignalRaw[idx];
    if (sig !== null) {
      const candleIdx = macdLineIndices[idx];
      const macdVal = macdLineValues[idx];
      macdSeries.push({
        time: candles[candleIdx].time,
        macd: macdVal,
        signal: sig,
        histogram: macdVal - sig,
      });
    }
  }

  // Bollinger Bands (20, 2)
  const bollingerSeries: BollingerPoint[] = [];
  for (let i = 19; i < candles.length; i++) {
    const mean = sma20Arr[i];
    if (mean === null) continue;
    let variance = 0;
    for (let j = i - 19; j <= i; j++) {
      variance += Math.pow(closes[j] - mean, 2);
    }
    const std = Math.sqrt(variance / 20);
    bollingerSeries.push({
      time: candles[i].time,
      upper: mean + 2 * std,
      middle: mean,
      lower: mean - 2 * std,
    });
  }

  // ATR (14)
  let atr14: number | null = null;
  if (candles.length >= 15) {
    const trs: number[] = [];
    for (let i = 1; i < candles.length; i++) {
      const tr = Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      );
      trs.push(tr);
    }
    let atr = trs.slice(0, 14).reduce((a, b) => a + b, 0) / 14;
    for (let i = 14; i < trs.length; i++) {
      atr = (atr * 13 + trs[i]) / 14;
    }
    atr14 = atr;
  }

  const lastIdx = candles.length - 1;
  const lastPrice = closes[lastIdx];
  const lastRsi = rsiArr[lastIdx];
  const lastEma20 = ema20Arr[lastIdx];
  const lastEma50 = ema50Arr[lastIdx];
  const lastSma20 = sma20Arr[lastIdx];
  const lastSma50 = sma50Arr[lastIdx];
  const lastSma200 = sma200Arr[lastIdx];
  const lastMacd = macdSeries.length > 0 ? macdSeries[macdSeries.length - 1] : null;
  const prevMacd = macdSeries.length > 1 ? macdSeries[macdSeries.length - 2] : null;
  const lastBollinger =
    bollingerSeries.length > 0
      ? bollingerSeries[bollingerSeries.length - 1]
      : null;

  const volatilityPct =
    atr14 !== null && lastPrice > 0 ? (atr14 / lastPrice) * 100 : null;

  // Deterministic Trend Classification
  let bullScore = 0;
  let bearScore = 0;
  if (lastEma20 !== null && lastPrice > lastEma20) bullScore++;
  else if (lastEma20 !== null) bearScore++;

  if (lastEma20 !== null && lastEma50 !== null) {
    if (lastEma20 > lastEma50) bullScore++;
    else bearScore++;
  }
  if (lastMacd) {
    if (lastMacd.histogram > 0) bullScore++;
    else bearScore++;
  }

  const trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    bullScore >= 2 && bullScore > bearScore
      ? 'BULLISH'
      : bearScore >= 2 && bearScore > bullScore
        ? 'BEARISH'
        : 'NEUTRAL';

  // Deterministic Pattern Detection from real candles
  const detectedPatterns: string[] = [];
  if (lastRsi !== null) {
    if (lastRsi >= 70) detectedPatterns.push(`RSI Surachat (${lastRsi.toFixed(1)})`);
    else if (lastRsi <= 30) detectedPatterns.push(`RSI Survente (${lastRsi.toFixed(1)})`);
  }
  if (lastMacd && prevMacd) {
    if (prevMacd.histogram <= 0 && lastMacd.histogram > 0) {
      detectedPatterns.push('Croisement haussier MACD');
    } else if (prevMacd.histogram >= 0 && lastMacd.histogram < 0) {
      detectedPatterns.push('Croisement baissier MACD');
    }
  }
  if (lastEma20 !== null && lastEma50 !== null) {
    const prevEma20 = ema20Arr[lastIdx - 1];
    const prevEma50 = ema50Arr[lastIdx - 1];
    if (prevEma20 !== null && prevEma50 !== null) {
      if (prevEma20 <= prevEma50 && lastEma20 > lastEma50) {
        detectedPatterns.push('Golden Cross EMA 20/50');
      } else if (prevEma20 >= prevEma50 && lastEma20 < lastEma50) {
        detectedPatterns.push('Death Cross EMA 20/50');
      }
    }
  }
  if (lastBollinger) {
    const bandWidth =
      (lastBollinger.upper - lastBollinger.lower) / lastBollinger.middle;
    if (bandWidth < 0.018) {
      detectedPatterns.push('Compression Bollinger (Squeeze)');
    }
    if (lastPrice >= lastBollinger.upper) {
      detectedPatterns.push('Extension bande supérieure Bollinger');
    } else if (lastPrice <= lastBollinger.lower) {
      detectedPatterns.push('Extension bande inférieure Bollinger');
    }
  }

  // Swing support/resistance levels from recent 60 bars
  const lookback = candles.slice(-60);
  const pivotsLow: number[] = [];
  const pivotsHigh: number[] = [];
  for (let i = 2; i < lookback.length - 2; i++) {
    const c = lookback[i];
    if (
      c.low < lookback[i - 1].low &&
      c.low < lookback[i - 2].low &&
      c.low < lookback[i + 1].low &&
      c.low < lookback[i + 2].low
    ) {
      pivotsLow.push(c.low);
    }
    if (
      c.high > lookback[i - 1].high &&
      c.high > lookback[i - 2].high &&
      c.high > lookback[i + 1].high &&
      c.high > lookback[i + 2].high
    ) {
      pivotsHigh.push(c.high);
    }
  }

  const supportLevels = pivotsLow
    .filter((p) => p <= lastPrice)
    .sort((a, b) => b - a)
    .slice(0, 2);
  const resistanceLevels = pivotsHigh
    .filter((p) => p >= lastPrice)
    .sort((a, b) => a - b)
    .slice(0, 2);

  const toSeries = (arr: (number | null)[]): IndicatorPoint[] =>
    arr
      .map((val, idx) =>
        val !== null ? { time: candles[idx].time, value: val } : null
      )
      .filter((p): p is IndicatorPoint => p !== null);

  return {
    snapshot: {
      rsi14: lastRsi,
      macd: lastMacd
        ? {
            macd: lastMacd.macd,
            signal: lastMacd.signal,
            histogram: lastMacd.histogram,
          }
        : null,
      ema20: lastEma20,
      ema50: lastEma50,
      sma20: lastSma20,
      sma50: lastSma50,
      sma200: lastSma200,
      bollinger: lastBollinger
        ? {
            upper: lastBollinger.upper,
            middle: lastBollinger.middle,
            lower: lastBollinger.lower,
          }
        : null,
      atr14,
      volatilityPct,
      trend,
      detectedPatterns,
      supportLevels,
      resistanceLevels,
    },
    series: {
      rsi14: toSeries(rsiArr),
      macd: macdSeries,
      ema20: toSeries(ema20Arr),
      ema50: toSeries(ema50Arr),
      sma20: toSeries(sma20Arr),
      sma50: toSeries(sma50Arr),
      bollinger: bollingerSeries,
    },
  };
}
