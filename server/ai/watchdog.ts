import {
  AiAnalysisResult,
  AppNotification,
  MarketQuote,
  SignalDirection,
  Timeframe,
  WatchdogStatus,
} from '../../src/types/market.ts';
import { MarketProviderManager } from '../providers/manager.ts';
import { LensStore } from '../store/persistence.ts';
import { buildQuantitativeMarketAnalysis } from './analyzer.ts';
import { SmartAlertEngine } from './smartAlerts.ts';

const WATCHDOG_PRIORITY_ASSETS = [
  'BTC/USD',
  'ETH/USD',
  'SOL/USD',
  'EUR/USD',
  'XAU/USD',
  'NASDAQ',
  'GBP/USD',
  'USD/JPY',
  'S&P 500',
  'NVDA',
  'AAPL',
];

const SCAN_INTERVAL_SEC = 15;
const QUOTE_SHOCK_WINDOW_MS = 120_000;
const QUOTE_ALERT_COOLDOWN_MS = 240_000;
const SIGNAL_COOLDOWN_MS = 180_000;

function fmt(val: number, decimals: number): string {
  return val.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export class AutonomousAiWatchdog {
  private providerManager: MarketProviderManager;
  private store: LensStore;
  private broadcast: (event: { type: string; payload: unknown }) => void;
  private smartAlerts?: SmartAlertEngine;

  private active = true;
  private runningNow = false;
  private loopTimer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private urgentDebounceTimer: NodeJS.Timeout | null = null;

  private cursor = 0;
  private urgentQueue: string[] = [];
  private baselineByAsset = new Map<string, { price: number; ts: number }>();
  private lastQuoteAlertAt = new Map<string, number>();
  private lastSignalByAsset = new Map<
    string,
    { signal: SignalDirection; ts: number }
  >();

  private currentAssetId: string | null = null;
  private lastAnalyzedAssetId: string | null = null;
  private lastScanAt: string | null = null;
  private nextScanAt: string | null = null;
  private totalScans = 0;
  private totalSignalsEmitted = 0;
  private lastSignalSummary: string | null = null;

  constructor(
    providerManager: MarketProviderManager,
    store: LensStore,
    broadcast: (event: { type: string; payload: unknown }) => void,
    smartAlerts?: SmartAlertEngine
  ) {
    this.providerManager = providerManager;
    this.store = store;
    this.broadcast = broadcast;
    this.smartAlerts = smartAlerts;
  }

  getStatus(): WatchdogStatus {
    return {
      active: this.active,
      runningNow: this.runningNow,
      currentAssetId: this.currentAssetId,
      lastAnalyzedAssetId: this.lastAnalyzedAssetId,
      lastScanAt: this.lastScanAt,
      nextScanAt: this.nextScanAt,
      intervalSec: SCAN_INTERVAL_SEC,
      totalScans: this.totalScans,
      totalSignalsEmitted: this.totalSignalsEmitted,
      lastSignalSummary: this.lastSignalSummary,
    };
  }

  private emitStatus(): void {
    this.broadcast({
      type: 'watchdog:status',
      payload: this.getStatus(),
    });
  }

  start(): void {
    this.active = true;
    const scheduleNext = () => {
      this.nextScanAt = new Date(
        Date.now() + SCAN_INTERVAL_SEC * 1000
      ).toISOString();
      this.emitStatus();
    };

    // Rapid startup burst across leading markets so user sees live BUY/SELL signals right away
    this.startupTimer = setTimeout(async () => {
      for (let i = 0; i < 5; i++) {
        if (!this.active || this.totalSignalsEmitted >= 2) break;
        await this.runCycle(false);
        await new Promise((r) => setTimeout(r, 600));
      }
      scheduleNext();
    }, 3500);

    this.loopTimer = setInterval(() => {
      if (!this.active) return;
      void this.runCycle(false).finally(scheduleNext);
    }, SCAN_INTERVAL_SEC * 1000);

    scheduleNext();
  }

  stop(): void {
    this.active = false;
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.loopTimer) clearInterval(this.loopTimer);
    if (this.urgentDebounceTimer) clearTimeout(this.urgentDebounceTimer);
    this.emitStatus();
  }

  setActive(active: boolean): WatchdogStatus {
    this.active = active;
    if (active && !this.runningNow) {
      void this.runCycle(false);
    } else {
      this.emitStatus();
    }
    return this.getStatus();
  }

  triggerImmediateScan(assetId?: string): void {
    if (assetId && !this.urgentQueue.includes(assetId)) {
      this.urgentQueue.unshift(assetId);
    }
    if (!this.runningNow) {
      void this.runCycle(Boolean(assetId));
    }
  }

  /**
   * Called on every live quote tick (Binance WS / Yahoo polling).
   * Detects rapid drops/surges in real time and immediately queues AI inspection.
   */
  onQuoteUpdate(quote: MarketQuote): void {
    if (!this.active || quote.price === null) return;
    const now = Date.now();
    const livePrice = quote.price;

    const prev = this.baselineByAsset.get(quote.assetId);
    if (!prev || now - prev.ts > QUOTE_SHOCK_WINDOW_MS) {
      this.baselineByAsset.set(quote.assetId, { price: livePrice, ts: now });
    } else {
      const pctMove = ((livePrice - prev.price) / prev.price) * 100;
      const lastAlert = this.lastQuoteAlertAt.get(quote.assetId) ?? 0;

      if (Math.abs(pctMove) >= 0.35 && now - lastAlert >= QUOTE_ALERT_COOLDOWN_MS) {
        this.lastQuoteAlertAt.set(quote.assetId, now);
        this.baselineByAsset.set(quote.assetId, { price: livePrice, ts: now });

        const isDrop = pctMove < 0;
        const decimals = quote.assetId.includes('JPY') ? 3 : quote.price < 5 ? 4 : 2;
        const notif = this.store.addNotification({
          type: 'SIGNAL',
          title: `${isDrop ? 'Alerte baisse rapide' : 'Alerte hausse rapide'} · ${quote.symbol} (${pctMove >= 0 ? '+' : ''}${pctMove.toFixed(2)}%)`,
          message: `Mouvement détecté en direct sur ${quote.symbol} à ${fmt(
            livePrice,
            decimals
          )}. L'IA analyse l'opportunité ${isDrop ? 'SELL / Rebond BUY' : 'BUY'} maintenant.`,
          assetId: quote.assetId,
          suggestedSide: isDrop ? 'SHORT' : 'LONG',
          entryHint: fmt(livePrice, decimals),
          whenHint: 'Immédiat (mouvement détecté en direct)',
          actionLabel: 'Ouvrir dans MT5',
          severity: isDrop ? 'error' : 'positive',
        });
        this.broadcast({ type: 'notification:new', payload: notif });

        if (!this.urgentQueue.includes(quote.assetId)) {
          this.urgentQueue.unshift(quote.assetId);
        }
        if (!this.urgentDebounceTimer && !this.runningNow) {
          this.urgentDebounceTimer = setTimeout(() => {
            this.urgentDebounceTimer = null;
            void this.runCycle(true);
          }, 1500);
        }
        return;
      }
    }

    // Also monitor strong 24h moves on assets that haven't had a recent quote alert
    if (
      quote.changePercent !== null &&
      Math.abs(quote.changePercent) >= 3.0
    ) {
      const lastAlert = this.lastQuoteAlertAt.get(quote.assetId) ?? 0;
      if (now - lastAlert >= QUOTE_ALERT_COOLDOWN_MS * 2) {
        this.lastQuoteAlertAt.set(quote.assetId, now);
        const isDrop = quote.changePercent < 0;
        const decimals = quote.assetId.includes('JPY') ? 3 : quote.price < 5 ? 4 : 2;
        const notif = this.store.addNotification({
          type: 'SIGNAL',
          title: `${isDrop ? 'Forte baisse 24h' : 'Forte hausse 24h'} · ${quote.symbol} (${quote.changePercent >= 0 ? '+' : ''}${quote.changePercent.toFixed(2)}%)`,
          message: `${quote.symbol} évolue à ${fmt(
            livePrice,
            decimals
          )}. Surveillance IA active pour point d'entrée.`,
          assetId: quote.assetId,
          suggestedSide: isDrop ? 'SHORT' : 'LONG',
          entryHint: fmt(livePrice, decimals),
          whenHint: 'Sur confirmation bougie 15m',
          actionLabel: 'Ouvrir dans MT5',
          severity: isDrop ? 'error' : 'positive',
        });
        this.broadcast({ type: 'notification:new', payload: notif });
      }
    }
  }

  private async runCycle(urgentTrigger: boolean): Promise<void> {
    if (!this.active || this.runningNow) return;
    this.runningNow = true;

    const isUrgent = urgentTrigger || this.urgentQueue.length > 0;
    const assetId =
      this.urgentQueue.shift() ??
      WATCHDOG_PRIORITY_ASSETS[this.cursor++ % WATCHDOG_PRIORITY_ASSETS.length];

    this.currentAssetId = assetId;
    this.emitStatus();

    try {
      const timeframe: Timeframe = '15m';
      let chartData = await this.providerManager.getChartData(assetId, timeframe);
      if (chartData.candles.length < 20) {
        chartData = await this.providerManager.getChartData(assetId, '1h');
      }

      if (chartData.candles.length < 20) {
        return;
      }

      const quote = this.providerManager.getQuote(assetId);
      // Quantitative engine runs continuously 24/7 with zero Groq TPM burn,
      // keeping Groq quota dedicated to user-initiated analyses & reports.
      const result: AiAnalysisResult = buildQuantitativeMarketAnalysis(
        chartData,
        quote
      );

      this.totalScans += 1;
      this.lastAnalyzedAssetId = assetId;
      this.lastScanAt = new Date().toISOString();

      const now = Date.now();
      const lastEmitted = this.lastSignalByAsset.get(assetId);
      const isActionable =
        (result.signal === 'BUY' || result.signal === 'SELL') &&
        result.confidence >= 55;
      const directionFlipped =
        lastEmitted && lastEmitted.signal !== result.signal;
      const cooldownPassed =
        !lastEmitted || now - lastEmitted.ts >= SIGNAL_COOLDOWN_MS;

      if (isActionable && (isUrgent || directionFlipped || cooldownPassed)) {
        this.lastSignalByAsset.set(assetId, {
          signal: result.signal,
          ts: now,
        });
        this.totalSignalsEmitted += 1;
        this.lastSignalSummary = `${result.signal} ${result.symbol} (${result.confidence}%) @ ${result.entryZone}`;

        this.store.addAnalysis(result);
        this.broadcast({ type: 'signal:new', payload: result });

        const notif: AppNotification = this.store.addNotification({
          type: 'SIGNAL',
          title: `Signal IA ${result.signal} · ${result.symbol} (${result.confidence}%)`,
          message: `${result.setupDetected} · Entrée : ${result.entryZone} | SL : ${result.stopLoss} | TP : ${result.takeProfit}.`,
          assetId: result.assetId,
          suggestedSide: result.signal === 'BUY' ? 'LONG' : 'SHORT',
          entryHint: result.entryZone,
          whenHint: `${result.timeframe} · R:R ${result.riskReward}`,
          actionLabel: 'Ouvrir dans MT5',
          severity: result.signal === 'BUY' ? 'positive' : 'error',
        });
        this.broadcast({ type: 'notification:new', payload: notif });
      }

      // Evaluate any active Smart Alert rules targeting this asset (or WATCHLIST)
      if (this.smartAlerts) {
        const st = this.store.getState();
        const matchingRules = st.smartAlertRules.filter(
          (r) =>
            r.active &&
            (r.assetId === assetId ||
              (r.assetId === 'WATCHLIST' && st.watchlist.includes(assetId)))
        );
        for (const rule of matchingRules) {
          await this.smartAlerts.evaluateRuleForAsset(rule, assetId, false);
        }
      }
    } catch {
      // Keep loop resilient 24/7
    } finally {
      this.runningNow = false;
      this.currentAssetId = null;
      this.emitStatus();
    }
  }
}
