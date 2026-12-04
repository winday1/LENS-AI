import {
  AiAnalysisResult,
  ChartDataResponse,
  MarketQuote,
  OhlcvCandle,
  WatchtowerEvent,
  WatchtowerEventType,
  WatchtowerRule,
  WatchtowerSystemStatus,
} from '../../src/types/market.ts';
import { WebPushService } from '../notifications/webPush.ts';
import { findAssetById } from '../providers/assets.ts';
import { MarketProviderManager } from '../providers/manager.ts';
import { LensStore } from '../store/persistence.ts';
import { analyzeMarketWithGemini, buildQuantitativeMarketAnalysis } from './analyzer.ts';
import { callGroqJson } from './groq.ts';

const WATCHTOWER_INTERVAL_MS = 25_000;
const EVENT_COOLDOWN_MS = 12 * 60_000; // 12 min anti-spam per (ruleId + eventType)
const GROQ_INTERPRET_COOLDOWN_MS = 8 * 60_000;

const NON_ADVISORY_NOTE =
  "Observation technique descriptive (non prescriptive) basée sur les flux réels ; ne constitue pas un conseil d'investissement.";

function fmt(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function detectPatterns(candles: OhlcvCandle[]): string[] {
  if (candles.length < 3) return [];
  const prev = candles[candles.length - 2];
  const curr = candles[candles.length - 1];
  const prevBody = Math.abs(prev.close - prev.open);
  const currBody = Math.abs(curr.close - curr.open);
  const currRange = Math.max(curr.high - curr.low, 1e-9);
  const found: string[] = [];

  if (
    prev.close < prev.open &&
    curr.close > curr.open &&
    curr.open <= prev.close &&
    curr.close >= prev.open &&
    currBody > prevBody * 1.05
  ) {
    found.push('Avalement haussier (Bullish Engulfing)');
  } else if (
    prev.close > prev.open &&
    curr.close < curr.open &&
    curr.open >= prev.close &&
    curr.close <= prev.open &&
    currBody > prevBody * 1.05
  ) {
    found.push('Avalement baissier (Bearish Engulfing)');
  }

  const lowerShadow = Math.min(curr.open, curr.close) - curr.low;
  const upperShadow = curr.high - Math.max(curr.open, curr.close);
  if (lowerShadow > currBody * 2.1 && upperShadow < currRange * 0.25) {
    found.push('Marteau de rejet acheteur (Hammer)');
  } else if (upperShadow > currBody * 2.1 && lowerShadow < currRange * 0.25) {
    found.push('Étoile filante / Rejet vendeur (Shooting Star)');
  }

  return found;
}

export class WatchtowerEngine {
  private providerManager: MarketProviderManager;
  private store: LensStore;
  private webPush: WebPushService;
  private broadcast: (event: { type: string; payload: unknown }) => void;

  private running = false;
  private scanningNow = false;
  private timer: NodeJS.Timeout | null = null;
  private lastCycleAt: string | null = null;

  private eventCooldowns = new Map<string, number>();
  private lastGroqByRule = new Map<string, number>();
  private tickBaselineByAsset = new Map<string, { price: number; ts: number }>();

  constructor(
    providerManager: MarketProviderManager,
    store: LensStore,
    webPush: WebPushService,
    broadcast: (event: { type: string; payload: unknown }) => void
  ) {
    this.providerManager = providerManager;
    this.store = store;
    this.webPush = webPush;
    this.broadcast = broadcast;
  }

  start(): void {
    if (this.providerManager.isServerlessRuntime) {
      this.running = true;
      return;
    }
    if (this.timer) clearInterval(this.timer);
    this.running = true;
    this.timer = setInterval(() => {
      void this.scanAllRules(false);
    }, WATCHTOWER_INTERVAL_MS);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getStatus(): WatchtowerSystemStatus {
    const st = this.store.getState();
    return {
      running: this.running || this.providerManager.isServerlessRuntime,
      runtimeMode: this.providerManager.isServerlessRuntime
        ? 'vercel-serverless'
        : 'node-ws',
      supabaseConfigured: this.store.supabase.isConfigured(),
      supabaseSyncOk: this.store.supabase.connected,
      supabaseLastSyncAt: this.store.supabase.lastSyncAt,
      supabaseError: this.store.supabase.lastError,
      webPushReady: this.webPush.isReady(),
      pushSubscribersCount: st.pushSubscriptions.length,
      lastCycleAt: this.lastCycleAt,
      activeRulesCount: st.watchtowerRules.filter((r) => r.active).length,
      totalRulesCount: st.watchtowerRules.length,
      totalEventsCount: st.watchtowerEvents.length,
    };
  }

  private canTrigger(key: string, force: boolean): boolean {
    if (force) return true;
    const prev = this.eventCooldowns.get(key) ?? 0;
    return Date.now() - prev >= EVENT_COOLDOWN_MS;
  }

  private markTriggered(key: string): void {
    this.eventCooldowns.set(key, Date.now());
  }

  private async buildGroqExplanation(params: {
    rule: WatchtowerRule;
    eventType: WatchtowerEventType;
    title: string;
    observedData: string;
    observedPrice: number | null;
    fallbackText: string;
    useGroq: boolean;
  }): Promise<string> {
    const { rule, eventType, title, observedData, observedPrice, fallbackText, useGroq } =
      params;

    const now = Date.now();
    const prevGroq = this.lastGroqByRule.get(rule.id) ?? 0;
    const allowGroq =
      useGroq &&
      process.env.GROQ_API_KEY?.trim() &&
      now - prevGroq >= GROQ_INTERPRET_COOLDOWN_MS;

    if (!allowGroq) {
      return `${fallbackText} (${NON_ADVISORY_NOTE})`;
    }

    this.lastGroqByRule.set(rule.id, now);
    try {
      const sys =
        'Tu es le module de surveillance Watchtower de LENS AI. ' +
        'Explique en français (2 phrases claires max) la signification technique de l’événement observé en te basant STRICTEMENT sur les données fournies. ' +
        'N’invente jamais de prix. Ne donne aucune certitude ni instruction d’achat/vente. ' +
        'Retourne uniquement un objet JSON valide avec ta phrase complète dans le champ "explanation", exemple : {"explanation":"Le cours évolue sous l’EMA20 avec un RSI neutre à 48."}';
      const payload = {
        asset: rule.symbol,
        timeframe: rule.timeframe,
        eventType,
        title,
        observedPrice,
        observedData,
      };
      const out = await callGroqJson<{ explanation?: string }>(
        sys,
        JSON.stringify(payload)
      );
      const cleaned = out.explanation?.trim() ?? '';
      if (
        cleaned.length >= 20 &&
        cleaned.toLowerCase() !== 'string' &&
        !cleaned.includes('votre explication')
      ) {
        return `${cleaned} (${NON_ADVISORY_NOTE})`;
      }
    } catch {
      // Fall back safely to real observed-data explanation
    }

    return `${fallbackText} (${NON_ADVISORY_NOTE})`;
  }

  private async persistAndNotifyEvent(params: {
    rule: WatchtowerRule;
    eventType: WatchtowerEventType;
    title: string;
    observedData: string;
    observedPrice: number | null;
    aiExplanation: string;
    severity: WatchtowerEvent['severity'];
    linkedAnalysisId?: string;
    sendPush: boolean;
  }): Promise<WatchtowerEvent> {
    // 1. PERSIST EVENT FIRST (Store + Supabase) before sending any notifications
    const savedEvent = await this.store.recordWatchtowerEvent({
      ruleId: params.rule.id,
      assetId: params.rule.assetId,
      symbol: params.rule.symbol,
      timeframe: params.rule.timeframe,
      eventType: params.eventType,
      title: params.title,
      observedData: params.observedData,
      observedPrice: params.observedPrice,
      aiExplanation: params.aiExplanation,
      severity: params.severity,
      linkedAnalysisId: params.linkedAnalysisId,
      pushedAt: null,
    });

    // 2. Broadcast Watchtower updates over WS if connected
    const rules = this.store.getState().watchtowerRules;
    const status = this.getStatus();
    this.broadcast({
      type: 'watchtower:event',
      payload: { event: savedEvent, rules, status },
    });
    this.broadcast({
      type: 'watchtower:rules',
      payload: { rules, status },
    });

    // 3. Record in-app Smart Alert notification
    if (this.store.getState().settings.notificationsEnabled) {
      const notif = this.store.addNotification({
        type: 'SMART_ALERT',
        title: `WATCHTOWER · ${params.title}`,
        message: `${params.observedData} — ${params.aiExplanation}`,
        assetId: params.rule.assetId,
        timeframe: params.rule.timeframe,
        severity: params.severity,
      });
      this.broadcast({ type: 'notification:new', payload: notif });
    }

    // 4. Dispatch Web Push for background notifications
    if (params.sendPush && this.webPush.isReady()) {
      const pushRes = await this.webPush.sendToAll({
        title: `WATCHTOWER · ${params.rule.symbol}`,
        body: `${params.title} — ${params.observedData}`,
        assetId: params.rule.assetId,
        tag: `wt-${params.rule.id}-${params.eventType}`,
      });
      if (pushRes.sent > 0) {
        savedEvent.pushedAt = new Date().toISOString();
      }
    }

    return savedEvent;
  }

  /**
   * Real-time tick evaluation (called on live quote updates in Node mode or warm refresh).
   */
  async evaluateQuoteTick(quote: MarketQuote): Promise<void> {
    if (quote.price === null) return;
    const price = quote.price;
    const rules = this.store
      .getState()
      .watchtowerRules.filter((r) => r.active && r.assetId === quote.assetId);

    if (rules.length === 0) return;
    const asset = findAssetById(quote.assetId);
    const dec = asset?.decimals ?? 2;

    // Baseline check for tick-level Market Movement
    const now = Date.now();
    const prevTick = this.tickBaselineByAsset.get(quote.assetId);
    let pctTickMove = 0;
    if (!prevTick || now - prevTick.ts > 120_000) {
      this.tickBaselineByAsset.set(quote.assetId, { price, ts: now });
    } else {
      pctTickMove = ((price - prevTick.price) / prevTick.price) * 100;
    }

    for (const rule of rules) {
      // Price Monitoring
      const pm = rule.options.priceMonitoring;
      if (pm.enabled && pm.targetPrice !== null && Number.isFinite(pm.targetPrice)) {
        const hit =
          (pm.condition === 'ABOVE' && price >= pm.targetPrice) ||
          (pm.condition === 'BELOW' && price <= pm.targetPrice);

        const cdKey = `${rule.id}:PRICE_MONITORING`;
        if (hit && this.canTrigger(cdKey, false)) {
          this.markTriggered(cdKey);
          const dirLabel = pm.condition === 'ABOVE' ? 'au-dessus de' : 'sous';
          const title = `Seuil de prix atteint (${pm.condition === 'ABOVE' ? '≥' : '≤'} ${fmt(pm.targetPrice, dec)})`;
          const observedData = `Cours réel : ${fmt(price, dec)} (${dirLabel} seuil ${fmt(pm.targetPrice, dec)})`;
          const fallbackText = `Le cours réel de ${rule.symbol} a atteint ${fmt(price, dec)}, franchissant le seuil configuré de ${fmt(pm.targetPrice, dec)}.`;
          const aiExplanation = await this.buildGroqExplanation({
            rule,
            eventType: 'PRICE_MONITORING',
            title,
            observedData,
            observedPrice: price,
            fallbackText,
            useGroq: rule.options.aiAnalysisMonitoring.enabled,
          });
          await this.persistAndNotifyEvent({
            rule,
            eventType: 'PRICE_MONITORING',
            title,
            observedData,
            observedPrice: price,
            aiExplanation,
            severity: pm.condition === 'ABOVE' ? 'positive' : 'warning',
            sendPush: true,
          });
        }
      }

      // Tick-level Market Movement
      if (rule.options.marketMovement.enabled && Math.abs(pctTickMove) >= 0.45) {
        const cdKey = `${rule.id}:MARKET_MOVEMENT`;
        if (this.canTrigger(cdKey, false)) {
          this.markTriggered(cdKey);
          this.tickBaselineByAsset.set(quote.assetId, { price, ts: now });
          const isUp = pctTickMove > 0;
          const title = `Mouvement rapide ${isUp ? 'haussier' : 'baissier'} (${isUp ? '+' : ''}${pctTickMove.toFixed(2)}%)`;
          const observedData = `Cours : ${fmt(price, dec)} · Impulsion ${isUp ? '+' : ''}${pctTickMove.toFixed(2)}% en < 2 min`;
          const fallbackText = `${rule.symbol} enregistre une variation rapide de ${pctTickMove.toFixed(2)}% sur le flux temps réel autour de ${fmt(price, dec)}.`;
          const aiExplanation = await this.buildGroqExplanation({
            rule,
            eventType: 'MARKET_MOVEMENT',
            title,
            observedData,
            observedPrice: price,
            fallbackText,
            useGroq: rule.options.aiAnalysisMonitoring.enabled,
          });
          await this.persistAndNotifyEvent({
            rule,
            eventType: 'MARKET_MOVEMENT',
            title,
            observedData,
            observedPrice: price,
            aiExplanation,
            severity: isUp ? 'positive' : 'error',
            sendPush: true,
          });
        }
      }
    }
  }

  /**
   * Evaluates a single WatchtowerRule against real OHLCV chart data + real quote.
   */
  async evaluateRule(
    rule: WatchtowerRule,
    forceScan = false
  ): Promise<WatchtowerEvent[]> {
    const chartData: ChartDataResponse =
      await this.providerManager.getChartData(rule.assetId, rule.timeframe);
    const quote = this.providerManager.getQuote(rule.assetId);

    const nowIso = new Date().toISOString();
    await this.store.updateWatchtowerRule(rule.id, { lastCheckedAt: nowIso });

    if (chartData.candles.length < 22) {
      return [];
    }

    const latest = chartData.candles[chartData.candles.length - 1];
    const prev = chartData.candles[chartData.candles.length - 2];
    const price = quote?.price ?? latest.close;
    const dec = chartData.asset.decimals;
    const ind = chartData.indicators;
    const emitted: WatchtowerEvent[] = [];

    // 1. Price Monitoring
    const pm = rule.options.priceMonitoring;
    if (pm.enabled && pm.targetPrice !== null && Number.isFinite(pm.targetPrice)) {
      const hit =
        (pm.condition === 'ABOVE' && price >= pm.targetPrice) ||
        (pm.condition === 'BELOW' && price <= pm.targetPrice);
      const cdKey = `${rule.id}:PRICE_MONITORING`;
      if (hit && this.canTrigger(cdKey, forceScan)) {
        this.markTriggered(cdKey);
        const title = `Seuil de prix atteint (${pm.condition === 'ABOVE' ? '≥' : '≤'} ${fmt(pm.targetPrice, dec)})`;
        const observedData = `Prix réel : ${fmt(price, dec)} · Seuil ${pm.condition === 'ABOVE' ? 'supérieur' : 'inférieur'} : ${fmt(pm.targetPrice, dec)}`;
        const fallbackText = `Le cours réel de ${rule.symbol} (${fmt(price, dec)}) a franchi le seuil défini de ${fmt(pm.targetPrice, dec)}.`;
        const aiExplanation = await this.buildGroqExplanation({
          rule,
          eventType: 'PRICE_MONITORING',
          title,
          observedData,
          observedPrice: price,
          fallbackText,
          useGroq: rule.options.aiAnalysisMonitoring.enabled,
        });
        emitted.push(
          await this.persistAndNotifyEvent({
            rule,
            eventType: 'PRICE_MONITORING',
            title,
            observedData,
            observedPrice: price,
            aiExplanation,
            severity: pm.condition === 'ABOVE' ? 'positive' : 'warning',
            sendPush: true,
          })
        );
      }
    }

    // 2. Market Movement Detection (candle impulse or 24h shift)
    if (rule.options.marketMovement.enabled) {
      const candlePct =
        prev.close > 0 ? ((latest.close - prev.close) / prev.close) * 100 : 0;
      const threshold = chartData.asset.category === 'FOREX' ? 0.18 : 0.6;
      const cdKey = `${rule.id}:MARKET_MOVEMENT`;
      if (
        (Math.abs(candlePct) >= threshold ||
          (quote?.changePercent !== null &&
            quote?.changePercent !== undefined &&
            Math.abs(quote.changePercent) >= 2.5)) &&
        this.canTrigger(cdKey, forceScan)
      ) {
        this.markTriggered(cdKey);
        const isUp = candlePct >= 0;
        const title = `Mouvement de marché ${isUp ? 'haussier' : 'baissier'} (${rule.timeframe})`;
        const observedData = `Cours : ${fmt(price, dec)} · Bougie ${rule.timeframe} : ${candlePct >= 0 ? '+' : ''}${candlePct.toFixed(2)}%${quote?.changePercent !== null && quote?.changePercent !== undefined ? ` · 24h : ${quote.changePercent >= 0 ? '+' : ''}${quote.changePercent.toFixed(2)}%` : ''}`;
        const fallbackText = `${rule.symbol} montre une impulsion directionnelle de ${candlePct >= 0 ? '+' : ''}${candlePct.toFixed(2)}% sur l'unité ${rule.timeframe} au cours réel de ${fmt(price, dec)}.`;
        const aiExplanation = await this.buildGroqExplanation({
          rule,
          eventType: 'MARKET_MOVEMENT',
          title,
          observedData,
          observedPrice: price,
          fallbackText,
          useGroq: rule.options.aiAnalysisMonitoring.enabled,
        });
        emitted.push(
          await this.persistAndNotifyEvent({
            rule,
            eventType: 'MARKET_MOVEMENT',
            title,
            observedData,
            observedPrice: price,
            aiExplanation,
            severity: isUp ? 'positive' : 'error',
            sendPush: true,
          })
        );
      }
    }

    // 3. Volatility Monitoring
    if (rule.options.volatilityMonitoring.enabled && ind.volatilityPct !== null) {
      const volLimit = chartData.asset.category === 'FOREX' ? 0.35 : 1.15;
      const cdKey = `${rule.id}:VOLATILITY_MONITORING`;
      if (ind.volatilityPct >= volLimit && this.canTrigger(cdKey, forceScan)) {
        this.markTriggered(cdKey);
        const title = `Forte volatilité détectée (${rule.timeframe})`;
        const observedData = `Volatilité mesurée : ${ind.volatilityPct.toFixed(2)}% · ATR(14) : ${fmt(ind.atr14, dec)} · Cours : ${fmt(price, dec)}`;
        const fallbackText = `La volatilité relative de ${rule.symbol} atteint ${ind.volatilityPct.toFixed(2)}% (ATR ${fmt(ind.atr14, dec)}), traduisant un élargissement notable des amplitudes sur ${rule.timeframe}.`;
        const aiExplanation = await this.buildGroqExplanation({
          rule,
          eventType: 'VOLATILITY_MONITORING',
          title,
          observedData,
          observedPrice: price,
          fallbackText,
          useGroq: rule.options.aiAnalysisMonitoring.enabled,
        });
        emitted.push(
          await this.persistAndNotifyEvent({
            rule,
            eventType: 'VOLATILITY_MONITORING',
            title,
            observedData,
            observedPrice: price,
            aiExplanation,
            severity: 'warning',
            sendPush: true,
          })
        );
      }
    }

    // 4. Trend Change Detection
    if (rule.options.trendChange.enabled) {
      const macdArr = chartData.series.macd;
      const ema20Arr = chartData.series.ema20;
      const ema50Arr = chartData.series.ema50;
      const rsiArr = chartData.series.rsi14;
      let reason: string | null = null;
      let isBull = true;

      if (macdArr.length >= 2) {
        const mPrev = macdArr[macdArr.length - 2];
        const mCurr = macdArr[macdArr.length - 1];
        if (mPrev.histogram <= 0 && mCurr.histogram > 0) {
          reason = 'Croisement MACD haussier (histogramme passé positif)';
          isBull = true;
        } else if (mPrev.histogram >= 0 && mCurr.histogram < 0) {
          reason = 'Croisement MACD baissier (histogramme passé négatif)';
          isBull = false;
        }
      }

      if (!reason && ema20Arr.length >= 2 && ema50Arr.length >= 2) {
        const e20p = ema20Arr[ema20Arr.length - 2].value;
        const e50p = ema50Arr[ema50Arr.length - 2].value;
        const e20c = ema20Arr[ema20Arr.length - 1].value;
        const e50c = ema50Arr[ema50Arr.length - 1].value;
        if (e20p <= e50p && e20c > e50c) {
          reason = 'Croisement EMA20 au-dessus de EMA50';
          isBull = true;
        } else if (e20p >= e50p && e20c < e50c) {
          reason = 'Croisement EMA20 sous EMA50';
          isBull = false;
        }
      }

      if (!reason && rsiArr.length >= 2) {
        const rPrev = rsiArr[rsiArr.length - 2].value;
        const rCurr = rsiArr[rsiArr.length - 1].value;
        if (rPrev < 50 && rCurr >= 50) {
          reason = `RSI(14) franchit le pivot 50 à la hausse (${rCurr.toFixed(1)})`;
          isBull = true;
        } else if (rPrev > 50 && rCurr <= 50) {
          reason = `RSI(14) casse le pivot 50 à la baisse (${rCurr.toFixed(1)})`;
          isBull = false;
        }
      }

      const cdKey = `${rule.id}:TREND_CHANGE`;
      if (reason && this.canTrigger(cdKey, forceScan)) {
        this.markTriggered(cdKey);
        const title = `Changement de tendance observé (${rule.timeframe})`;
        const observedData = `${reason} · Cours : ${fmt(price, dec)} · RSI(14) : ${ind.rsi14 !== null ? ind.rsi14.toFixed(1) : '—'}`;
        const fallbackText = `${rule.symbol} présente un signal technique de transition (${reason}) au cours de ${fmt(price, dec)}.`;
        const aiExplanation = await this.buildGroqExplanation({
          rule,
          eventType: 'TREND_CHANGE',
          title,
          observedData,
          observedPrice: price,
          fallbackText,
          useGroq: rule.options.aiAnalysisMonitoring.enabled,
        });
        emitted.push(
          await this.persistAndNotifyEvent({
            rule,
            eventType: 'TREND_CHANGE',
            title,
            observedData,
            observedPrice: price,
            aiExplanation,
            severity: isBull ? 'positive' : 'error',
            sendPush: true,
          })
        );
      }
    }

    // 5. Technical Pattern Detection
    if (rule.options.technicalPattern.enabled) {
      const patterns = Array.from(
        new Set([...detectPatterns(chartData.candles), ...ind.detectedPatterns])
      );
      const cdKey = `${rule.id}:TECHNICAL_PATTERN`;
      if (patterns.length > 0 && this.canTrigger(cdKey, forceScan)) {
        this.markTriggered(cdKey);
        const primaryPattern = patterns[0];
        const title = `Configuration technique détectée : ${primaryPattern}`;
        const observedData = `Figure : ${primaryPattern} · Cours : ${fmt(price, dec)} · Supports : ${ind.supportLevels[0] ? fmt(ind.supportLevels[0], dec) : '—'} / Résistance : ${ind.resistanceLevels[0] ? fmt(ind.resistanceLevels[0], dec) : '—'}`;
        const fallbackText = `La figure « ${primaryPattern} » a été identifiée sur ${rule.symbol} (${rule.timeframe}) près de ${fmt(price, dec)}.`;
        const aiExplanation = await this.buildGroqExplanation({
          rule,
          eventType: 'TECHNICAL_PATTERN',
          title,
          observedData,
          observedPrice: price,
          fallbackText,
          useGroq: rule.options.aiAnalysisMonitoring.enabled,
        });
        emitted.push(
          await this.persistAndNotifyEvent({
            rule,
            eventType: 'TECHNICAL_PATTERN',
            title,
            observedData,
            observedPrice: price,
            aiExplanation,
            severity: 'info',
            sendPush: true,
          })
        );
      }
    }

    // 6. AI Analysis Monitoring
    if (rule.options.aiAnalysisMonitoring.enabled) {
      const cdKey = `${rule.id}:AI_ANALYSIS`;
      if (this.canTrigger(cdKey, forceScan)) {
        this.markTriggered(cdKey);
        let analysis: AiAnalysisResult;
        try {
          analysis = await analyzeMarketWithGemini(chartData, quote);
        } catch {
          analysis = buildQuantitativeMarketAnalysis(chartData, quote);
        }
        this.store.addAnalysis(analysis);
        this.broadcast({ type: 'signal:new', payload: analysis });

        const title = `Analyse IA Watchtower · Biais ${analysis.marketBias} (${analysis.confidence}%)`;
        const observedData = `Cours : ${fmt(price, dec)} · Setup : ${analysis.setupDetected} · RSI(14) : ${ind.rsi14 !== null ? ind.rsi14.toFixed(1) : '—'} · R:R ${analysis.riskReward}`;
        const aiExplanation = await this.buildGroqExplanation({
          rule,
          eventType: 'AI_ANALYSIS',
          title,
          observedData,
          observedPrice: price,
          fallbackText: `${rule.symbol} (${rule.timeframe}) présente une configuration « ${analysis.setupDetected} » avec un biais technique ${analysis.marketBias} et un RSI(14) à ${ind.rsi14 !== null ? ind.rsi14.toFixed(1) : '—'}.`,
          useGroq: true,
        });

        emitted.push(
          await this.persistAndNotifyEvent({
            rule,
            eventType: 'AI_ANALYSIS',
            title,
            observedData,
            observedPrice: price,
            aiExplanation,
            severity:
              analysis.signal === 'BUY'
                ? 'positive'
                : analysis.signal === 'SELL'
                  ? 'error'
                  : 'info',
            linkedAnalysisId: analysis.id,
            sendPush: analysis.confidence >= 65,
          })
        );
      }
    }

    return emitted;
  }

  async scanAllRules(
    forceScan = false,
    targetRuleId?: string
  ): Promise<WatchtowerEvent[]> {
    if (this.scanningNow && !forceScan) return [];
    this.scanningNow = true;
    const allEvents: WatchtowerEvent[] = [];

    try {
      await this.providerManager.ensureWarmQuotes(10_000);
      const rules = this.store.getState().watchtowerRules.filter((r) => {
        if (targetRuleId) return r.id === targetRuleId;
        return r.active;
      });

      // Limit batch size on scheduled scans to respect API rate limits cleanly
      const batch = targetRuleId ? rules : rules.slice(0, 8);
      for (const rule of batch) {
        try {
          const events = await this.evaluateRule(rule, forceScan);
          allEvents.push(...events);
        } catch {
          // Keep resilient across individual asset errors
        }
      }
      this.lastCycleAt = new Date().toISOString();
    } finally {
      this.scanningNow = false;
    }

    return allEvents;
  }
}
