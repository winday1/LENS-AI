import {
  AiAnalysisResult,
  AppNotification,
  ChartDataResponse,
  MarketQuote,
  OhlcvCandle,
  SmartAlertCategory,
  SmartAlertRule,
  Timeframe,
} from '../../src/types/market.ts';
import { MarketProviderManager } from '../providers/manager.ts';
import { LensStore } from '../store/persistence.ts';

const SMART_ALERT_COOLDOWN_MS = 600_000; // 10 min per (asset + timeframe + category)

function fmt(val: number, decimals: number): string {
  return val.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Parses numbers formatted with French thin/non-breaking spaces and comma decimals
 * (e.g., "94 250,50" -> 94250.5) as well as standard dot decimals.
 */
export function parseNumericLevel(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/\u202f|\u00a0|\s+/g, '')
    .replace(/[^\d.,-]/g, '')
    .trim();
  if (!cleaned) return null;

  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // e.g. 1,234.56 or 1.234,56
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function detectCandlestickStructures(candles: OhlcvCandle[]): string[] {
  if (candles.length < 3) return [];
  const prev = candles[candles.length - 2];
  const curr = candles[candles.length - 1];
  const prevBody = Math.abs(prev.close - prev.open);
  const currBody = Math.abs(curr.close - curr.open);
  const currRange = Math.max(curr.high - curr.low, 1e-9);
  const patterns: string[] = [];

  // Bullish Engulfing
  if (
    prev.close < prev.open &&
    curr.close > curr.open &&
    curr.open <= prev.close &&
    curr.close >= prev.open &&
    currBody > prevBody * 1.05
  ) {
    patterns.push('Avalement haussier (Bullish Engulfing)');
  }

  // Bearish Engulfing
  if (
    prev.close > prev.open &&
    curr.close < curr.open &&
    curr.open >= prev.close &&
    curr.close <= prev.open &&
    currBody > prevBody * 1.05
  ) {
    patterns.push('Avalement baissier (Bearish Engulfing)');
  }

  // Hammer / Pin Bar
  const lowerShadow = Math.min(curr.open, curr.close) - curr.low;
  const upperShadow = curr.high - Math.max(curr.open, curr.close);
  if (lowerShadow > currBody * 2.1 && upperShadow < currRange * 0.25) {
    patterns.push('Marteau / Rejet acheteur (Hammer)');
  } else if (upperShadow > currBody * 2.1 && lowerShadow < currRange * 0.25) {
    patterns.push('Étoile filante / Rejet vendeur (Shooting Star)');
  }

  return patterns;
}

export class SmartAlertEngine {
  private providerManager: MarketProviderManager;
  private store: LensStore;
  private broadcast: (event: { type: string; payload: unknown }) => void;

  private cooldowns = new Map<string, number>();

  constructor(
    providerManager: MarketProviderManager,
    store: LensStore,
    broadcast: (event: { type: string; payload: unknown }) => void
  ) {
    this.providerManager = providerManager;
    this.store = store;
    this.broadcast = broadcast;
  }

  private canEmit(key: string): boolean {
    const last = this.cooldowns.get(key) ?? 0;
    return Date.now() - last >= SMART_ALERT_COOLDOWN_MS;
  }

  private markEmitted(key: string): void {
    this.cooldowns.set(key, Date.now());
  }

  private emitSmartNotification(
    params: {
      assetId: string;
      symbol: string;
      timeframe: Timeframe;
      category: SmartAlertCategory;
      ruleId?: string;
      title: string;
      message: string;
      severity: AppNotification['severity'];
      suggestedSide?: 'LONG' | 'SHORT';
      entryHint?: string;
    },
    cooldownKey: string
  ): AppNotification | null {
    if (!this.store.getState().settings.notificationsEnabled) return null;
    if (!this.canEmit(cooldownKey)) return null;

    this.markEmitted(cooldownKey);
    if (params.ruleId) {
      this.store.recordSmartAlertRuleTrigger(params.ruleId);
      this.broadcast({
        type: 'smart-rules:update',
        payload: this.store.getState().smartAlertRules,
      });
    }

    const notif = this.store.addNotification({
      type: 'SMART_ALERT',
      title: params.title,
      message: params.message,
      assetId: params.assetId,
      timeframe: params.timeframe,
      smartCategory: params.category,
      ruleId: params.ruleId,
      suggestedSide: params.suggestedSide,
      entryHint: params.entryHint,
      whenHint: `Timeframe ${params.timeframe}`,
      actionLabel: 'Ouvrir dans MT5',
      severity: params.severity,
    });

    this.broadcast({ type: 'notification:new', payload: notif });
    return notif;
  }

  /**
   * Real-time check on live price tick for previously identified scenario invalidations.
   */
  evaluateQuoteTick(quote: MarketQuote): void {
    if (quote.price === null) return;
    const livePrice = quote.price;

    const rules = this.store
      .getState()
      .smartAlertRules.filter(
        (r) =>
          r.active &&
          r.categories.includes('SCENARIO_INVALIDATION') &&
          (r.assetId === quote.assetId ||
            (r.assetId === 'WATCHLIST' &&
              this.store.getState().watchlist.includes(quote.assetId)))
      );

    if (rules.length === 0) return;

    const activeSignals = this.store
      .getState()
      .analyses.filter(
        (a) =>
          a.assetId === quote.assetId &&
          a.status === 'ACTIVE' &&
          (a.signal === 'BUY' || a.signal === 'SELL')
      );

    for (const sig of activeSignals) {
      const matchingRule = rules.find(
        (r) => r.timeframe === sig.timeframe || r.assetId === quote.assetId
      );
      if (!matchingRule) continue;

      const slLevel = parseNumericLevel(sig.stopLoss);
      if (slLevel === null) continue;

      const isInvalidated =
        (sig.signal === 'BUY' && livePrice <= slLevel) ||
        (sig.signal === 'SELL' && livePrice >= slLevel);

      if (isInvalidated) {
        const updated = this.store.updateAnalysisStatus(sig.id, 'INVALIDATED');
        if (updated) {
          this.broadcast({ type: 'signal:updated', payload: updated });
        }
        const dec = quote.assetId.includes('JPY') ? 3 : livePrice < 5 ? 4 : 2;
        this.emitSmartNotification(
          {
            assetId: quote.assetId,
            symbol: quote.symbol,
            timeframe: sig.timeframe,
            category: 'SCENARIO_INVALIDATION',
            ruleId: matchingRule.id,
            title: `Scénario invalidé · ${quote.symbol} (${sig.timeframe})`,
            message: `Un scénario précédemment identifié (${sig.signal} @ ${sig.entryZone}) vient d'être invalidé : le cours (${fmt(
              livePrice,
              dec
            )}) a franchi le seuil d'invalidation (${sig.stopLoss}).`,
            severity: 'error',
            entryHint: fmt(livePrice, dec),
          },
          `inv:${sig.id}`
        );
      }
    }
  }

  /**
   * Evaluates all enabled categories on real OHLCV chart data for a given rule & asset.
   */
  async evaluateRuleForAsset(
    rule: SmartAlertRule,
    assetId: string,
    forceScan = false
  ): Promise<AppNotification[]> {
    const chartData: ChartDataResponse =
      await this.providerManager.getChartData(assetId, rule.timeframe);
    if (chartData.candles.length < 22) return [];

    const quote = this.providerManager.getQuote(assetId);
    const latestCandle = chartData.candles[chartData.candles.length - 1];
    const prevCandle = chartData.candles[chartData.candles.length - 2];
    const price = quote?.price ?? latestCandle.close;
    const dec = chartData.asset.decimals;
    const ind = chartData.indicators;
    const isHighSens = rule.sensitivity === 'HIGH';
    const createdNotifications: AppNotification[] = [];

    const maybeBypassCooldownKey = (suffix: string) =>
      forceScan
        ? `force:${rule.id}:${assetId}:${rule.timeframe}:${suffix}:${Math.floor(Date.now() / 15000)}`
        : `${rule.id}:${assetId}:${rule.timeframe}:${suffix}`;

    // 1. Approche d'une résistance ou d'un support
    if (rule.categories.includes('RESISTANCE_SUPPORT')) {
      const isForex = chartData.asset.category === 'FOREX';
      const maxDistPct = isForex
        ? isHighSens
          ? 0.45
          : 0.25
        : isHighSens
          ? 1.15
          : 0.65;

      const resistance =
        ind.resistanceLevels[0] ??
        (quote?.high24h && quote.high24h > price ? quote.high24h : null);
      const support =
        ind.supportLevels[0] ??
        (quote?.low24h && quote.low24h < price ? quote.low24h : null);

      if (resistance && resistance > price) {
        const distPct = ((resistance - price) / price) * 100;
        if (distPct <= maxDistPct && latestCandle.close >= prevCandle.close * 0.999) {
          const notif = this.emitSmartNotification(
            {
              assetId,
              symbol: chartData.asset.symbol,
              timeframe: rule.timeframe,
              category: 'RESISTANCE_SUPPORT',
              ruleId: rule.id,
              title: `${chartData.asset.symbol} approche d'une résistance (${rule.timeframe})`,
              message: `${chartData.asset.symbol} évolue à ${fmt(
                price,
                dec
              )}, à seulement ${distPct.toFixed(2)}% sous la résistance clé ${fmt(
                resistance,
                dec
              )}.`,
              severity: 'warning',
              entryHint: fmt(resistance, dec),
            },
            maybeBypassCooldownKey('res')
          );
          if (notif) createdNotifications.push(notif);
        }
      }

      if (support && support < price) {
        const distPct = ((price - support) / price) * 100;
        if (distPct <= maxDistPct && latestCandle.close <= prevCandle.close * 1.001) {
          const notif = this.emitSmartNotification(
            {
              assetId,
              symbol: chartData.asset.symbol,
              timeframe: rule.timeframe,
              category: 'RESISTANCE_SUPPORT',
              ruleId: rule.id,
              title: `${chartData.asset.symbol} approche d'un support (${rule.timeframe})`,
              message: `${chartData.asset.symbol} teste la proximité du support clé ${fmt(
                support,
                dec
              )} (cours actuel ${fmt(price, dec)}, écart ${distPct.toFixed(2)}%).`,
              severity: 'warning',
              entryHint: fmt(support, dec),
            },
            maybeBypassCooldownKey('sup')
          );
          if (notif) createdNotifications.push(notif);
        }
      }
    }

    // 2. Changement de momentum (MACD histogram flip / RSI shift / EMA cross)
    if (rule.categories.includes('MOMENTUM_SHIFT')) {
      const macdArr = chartData.series.macd;
      const rsiArr = chartData.series.rsi14;
      const ema20Arr = chartData.series.ema20;
      const ema50Arr = chartData.series.ema50;

      let momentumReason: string | null = null;
      let side: 'LONG' | 'SHORT' | undefined;

      if (macdArr.length >= 3) {
        const mPrev = macdArr[macdArr.length - 2];
        const mCurr = macdArr[macdArr.length - 1];
        if (mPrev.histogram <= 0 && mCurr.histogram > 0) {
          momentumReason = 'basculage haussier du MACD (histogramme positif)';
          side = 'LONG';
        } else if (mPrev.histogram >= 0 && mCurr.histogram < 0) {
          momentumReason = 'basculage baissier du MACD (histogramme négatif)';
          side = 'SHORT';
        }
      }

      if (!momentumReason && rsiArr.length >= 4) {
        const rOld = rsiArr[rsiArr.length - 4].value;
        const rPrev = rsiArr[rsiArr.length - 2].value;
        const rCurr = rsiArr[rsiArr.length - 1].value;
        const delta = rCurr - rOld;
        const shiftMin = isHighSens ? 4.5 : 6.5;

        if (rPrev < 50 && rCurr >= 50) {
          momentumReason = `franchissement haussier de la zone neutre RSI(14) à ${rCurr.toFixed(1)}`;
          side = 'LONG';
        } else if (rPrev > 50 && rCurr <= 50) {
          momentumReason = `cassure baissière de la zone neutre RSI(14) à ${rCurr.toFixed(1)}`;
          side = 'SHORT';
        } else if (Math.abs(delta) >= shiftMin) {
          momentumReason = `${
            delta > 0 ? 'accélération haussière' : 'perte de momentum'
          } sur le RSI(14) (${delta > 0 ? '+' : ''}${delta.toFixed(1)} pts -> ${rCurr.toFixed(1)})`;
          side = delta > 0 ? 'LONG' : 'SHORT';
        }
      }

      if (!momentumReason && ema20Arr.length >= 2 && ema50Arr.length >= 2) {
        const e20Prev = ema20Arr[ema20Arr.length - 2].value;
        const e20Curr = ema20Arr[ema20Arr.length - 1].value;
        const e50Prev = ema50Arr[ema50Arr.length - 2].value;
        const e50Curr = ema50Arr[ema50Arr.length - 1].value;
        if (e20Prev <= e50Prev && e20Curr > e50Curr) {
          momentumReason = 'croisement haussier EMA 20 / EMA 50';
          side = 'LONG';
        } else if (e20Prev >= e50Prev && e20Curr < e50Curr) {
          momentumReason = 'croisement baissier EMA 20 / EMA 50';
          side = 'SHORT';
        }
      }

      if (momentumReason) {
        const notif = this.emitSmartNotification(
          {
            assetId,
            symbol: chartData.asset.symbol,
            timeframe: rule.timeframe,
            category: 'MOMENTUM_SHIFT',
            ruleId: rule.id,
            title: `${chartData.asset.symbol} montre un changement de momentum (${rule.timeframe})`,
            message: `Changement de dynamique détecté à ${fmt(
              price,
              dec
            )} : ${momentumReason}.`,
            severity: side === 'LONG' ? 'positive' : side === 'SHORT' ? 'error' : 'info',
            suggestedSide: side,
            entryHint: fmt(price, dec),
          },
          maybeBypassCooldownKey(`mom:${side ?? 'n'}`)
        );
        if (notif) createdNotifications.push(notif);
      }
    }

    // 3. Forte volatilité
    if (rule.categories.includes('HIGH_VOLATILITY')) {
      const lookback = chartData.candles.slice(-22, -2);
      const avgRangePct =
        lookback.reduce((sum, c) => sum + ((c.high - c.low) / c.close) * 100, 0) /
        Math.max(1, lookback.length);
      const currRangePct =
        ((latestCandle.high - latestCandle.low) / latestCandle.close) * 100;
      const ratio = avgRangePct > 0 ? currRangePct / avgRangePct : 1;

      const isForex = chartData.asset.category === 'FOREX';
      const volPctLimit = isForex
        ? isHighSens
          ? 0.18
          : 0.28
        : isHighSens
          ? 0.9
          : 1.4;
      const ratioLimit = isHighSens ? 1.4 : 1.7;

      const highVolPct =
        ind.volatilityPct !== null && ind.volatilityPct >= volPctLimit;
      const rangeExpansion = ratio >= ratioLimit;

      if (rangeExpansion || highVolPct) {
        const details = rangeExpansion
          ? `amplitude récente ${ratio.toFixed(1)}× supérieure à la moyenne (${currRangePct.toFixed(2)}%)`
          : `volatilité ATR(14) élevée à ${ind.volatilityPct?.toFixed(2)}%`;

        const notif = this.emitSmartNotification(
          {
            assetId,
            symbol: chartData.asset.symbol,
            timeframe: rule.timeframe,
            category: 'HIGH_VOLATILITY',
            ruleId: rule.id,
            title: `${chartData.asset.symbol} présente une forte volatilité (${rule.timeframe})`,
            message: `${chartData.asset.symbol} à ${fmt(
              price,
              dec
            )} : ${details}. Surveillez l'écartement des stops.`,
            severity: 'warning',
            entryHint: fmt(price, dec),
          },
          maybeBypassCooldownKey('vol')
        );
        if (notif) createdNotifications.push(notif);
      }
    }

    // 4. Configuration technique détectée
    if (rule.categories.includes('TECHNICAL_PATTERN')) {
      const candlePatterns = detectCandlestickStructures(chartData.candles);
      const combinedPatterns = Array.from(
        new Set([...candlePatterns, ...ind.detectedPatterns])
      );

      if (combinedPatterns.length > 0) {
        const primary = combinedPatterns[0];
        const lower = primary.toLowerCase();
        const side: 'LONG' | 'SHORT' | undefined =
          lower.includes('haussier') ||
          lower.includes('golden') ||
          lower.includes('marteau') ||
          lower.includes('survente')
            ? 'LONG'
            : lower.includes('baissier') ||
                lower.includes('death') ||
                lower.includes('étoile') ||
                lower.includes('surachat')
              ? 'SHORT'
              : undefined;

        const notif = this.emitSmartNotification(
          {
            assetId,
            symbol: chartData.asset.symbol,
            timeframe: rule.timeframe,
            category: 'TECHNICAL_PATTERN',
            ruleId: rule.id,
            title: `Configuration technique détectée · ${chartData.asset.symbol} (${rule.timeframe})`,
            message: `Une configuration technique vient d'être détectée sur ${chartData.asset.symbol} (${rule.timeframe}) à ${fmt(
              price,
              dec
            )} : ${primary}.`,
            severity: side === 'LONG' ? 'positive' : side === 'SHORT' ? 'error' : 'info',
            suggestedSide: side,
            entryHint: fmt(price, dec),
          },
          maybeBypassCooldownKey(`pat:${primary.slice(0, 18)}`)
        );
        if (notif) createdNotifications.push(notif);
      }
    }

    // 5. Invalidation d'un scénario précédemment identifié
    if (rule.categories.includes('SCENARIO_INVALIDATION')) {
      const activeScenarios: AiAnalysisResult[] = this.store
        .getState()
        .analyses.filter(
          (a) =>
            a.assetId === assetId &&
            a.status === 'ACTIVE' &&
            (a.signal === 'BUY' || a.signal === 'SELL')
        );

      for (const sig of activeScenarios) {
        const slLevel = parseNumericLevel(sig.stopLoss);
        if (slLevel === null) continue;
        const invalidated =
          (sig.signal === 'BUY' && price <= slLevel) ||
          (sig.signal === 'SELL' && price >= slLevel);

        if (invalidated) {
          const updated = this.store.updateAnalysisStatus(sig.id, 'INVALIDATED');
          if (updated) {
            this.broadcast({ type: 'signal:updated', payload: updated });
          }
          const notif = this.emitSmartNotification(
            {
              assetId,
              symbol: chartData.asset.symbol,
              timeframe: sig.timeframe,
              category: 'SCENARIO_INVALIDATION',
              ruleId: rule.id,
              title: `Scénario invalidé · ${chartData.asset.symbol} (${sig.timeframe})`,
              message: `Un scénario précédemment identifié (${sig.signal} @ ${sig.entryZone}) vient d'être invalidé au cours de ${fmt(
                price,
                dec
              )} (seuil ${sig.stopLoss}).`,
              severity: 'error',
              entryHint: fmt(price, dec),
            },
            `inv:${sig.id}`
          );
          if (notif) createdNotifications.push(notif);
        }
      }
    }

    return createdNotifications;
  }

  /**
   * Evaluates all active custom Smart Alert rules (or a specific rule by ID).
   */
  async scanRules(ruleId?: string, forceScan = false): Promise<AppNotification[]> {
    const state = this.store.getState();
    const targets = ruleId
      ? state.smartAlertRules.filter((r) => r.id === ruleId)
      : state.smartAlertRules.filter((r) => r.active);

    const emitted: AppNotification[] = [];

    for (const rule of targets) {
      const assetIds =
        rule.assetId === 'WATCHLIST'
          ? state.watchlist.slice(0, 6)
          : [rule.assetId];

      for (const assetId of assetIds) {
        try {
          const res = await this.evaluateRuleForAsset(rule, assetId, forceScan);
          emitted.push(...res);
        } catch {
          // Keep resilient across feeds
        }
      }
    }

    return emitted;
  }
}
