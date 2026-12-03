import {
  AssetDefinition,
  ChartDataResponse,
  FeedStatus,
  MarketQuote,
  ProviderHealth,
  SystemHealthResponse,
  Timeframe,
} from '../../src/types/market.ts';
import { computeTechnicalIndicators } from '../analysis/indicators.ts';
import { TRACKED_ASSETS, findAssetById } from './assets.ts';
import { BinanceProvider } from './binance.ts';
import { TwelveDataProvider } from './twelvedata.ts';
import { YahooFinanceProvider } from './yahoo.ts';
import { getCachedGroqModel } from '../ai/groq.ts';

type Listener = (event: {
  type: 'quote:update' | 'candle:update' | 'health:update';
  payload: unknown;
}) => void;

export class MarketProviderManager {
  private quotes = new Map<string, MarketQuote>();
  private listeners = new Set<Listener>();
  private pollTimer: NodeJS.Timeout | null = null;
  private nonCryptoPollTimer: NodeJS.Timeout | null = null;

  public readonly binance: BinanceProvider;
  public readonly twelvedata: TwelveDataProvider;
  public readonly yahoo: YahooFinanceProvider;

  constructor() {
    this.yahoo = new YahooFinanceProvider();

    this.binance = new BinanceProvider({
      onTicker: (tick) => {
        const asset = TRACKED_ASSETS.find(
          (a) =>
            a.provider === 'binance' &&
            a.providerSymbol.toUpperCase() === tick.symbol.toUpperCase()
        );
        if (!asset) return;

        const prev = this.quotes.get(asset.id);
        const change = tick.price - tick.open;
        const changePercent = tick.open > 0 ? (change / tick.open) * 100 : 0;

        const updated: MarketQuote = {
          assetId: asset.id,
          symbol: asset.symbol,
          name: asset.name,
          category: asset.category,
          provider: 'binance',
          providerSymbol: asset.providerSymbol,
          price: tick.price,
          change,
          changePercent,
          high24h: tick.high,
          low24h: tick.low,
          volume24h: tick.volume,
          status: 'LIVE DATA',
          marketState: 'OPEN',
          lastUpdatedAt: new Date(tick.eventTime).toISOString(),
        };

        if (prev?.price === updated.price && prev?.status === 'LIVE DATA') {
          this.quotes.set(asset.id, updated);
          return;
        }
        this.quotes.set(asset.id, updated);
        this.emit({ type: 'quote:update', payload: updated });
      },
      onKline: (kline) => {
        const asset = TRACKED_ASSETS.find(
          (a) =>
            a.provider === 'binance' &&
            a.providerSymbol.toUpperCase() === kline.symbol.toUpperCase()
        );
        if (!asset) return;
        this.emit({
          type: 'candle:update',
          payload: {
            assetId: asset.id,
            provider: 'binance',
            timeframe: kline.timeframe,
            candle: kline.candle,
            lastUpdatedAt: new Date(kline.eventTime).toISOString(),
          },
        });
      },
      onTrade: (trade) => {
        const asset = TRACKED_ASSETS.find(
          (a) =>
            a.provider === 'binance' &&
            a.providerSymbol.toUpperCase() === trade.symbol.toUpperCase()
        );
        if (!asset) return;
        const prev = this.quotes.get(asset.id);
        if (!prev || prev.price === trade.price) return;

        const openRef =
          prev.price !== null && prev.change !== null
            ? prev.price - prev.change
            : null;
        const change =
          openRef !== null ? trade.price - openRef : prev.change;
        const changePercent =
          openRef !== null && openRef > 0 && change !== null
            ? (change / openRef) * 100
            : prev.changePercent;

        const updated: MarketQuote = {
          ...prev,
          price: trade.price,
          change,
          changePercent,
          high24h:
            prev.high24h !== null
              ? Math.max(prev.high24h, trade.price)
              : trade.price,
          low24h:
            prev.low24h !== null
              ? Math.min(prev.low24h, trade.price)
              : trade.price,
          status: 'LIVE DATA',
          marketState: 'OPEN',
          lastUpdatedAt: new Date(trade.eventTime).toISOString(),
        };

        this.quotes.set(asset.id, updated);
        this.emit({ type: 'quote:update', payload: updated });
      },
      onStatus: () => {
        this.emitHealth();
      },
    });

    this.twelvedata = new TwelveDataProvider({
      onPrice: (tick) => {
        const asset = TRACKED_ASSETS.find(
          (a) =>
            a.provider === 'twelvedata' &&
            a.providerSymbol.toUpperCase() === tick.symbol.toUpperCase()
        );
        if (!asset) return;

        const prev = this.quotes.get(asset.id);
        const openRef =
          prev && prev.price !== null && prev.change !== null
            ? prev.price - prev.change
            : null;
        const change =
          openRef !== null ? tick.price - openRef : (prev?.change ?? null);
        const changePercent =
          openRef !== null && openRef > 0 && change !== null
            ? (change / openRef) * 100
            : (prev?.changePercent ?? null);

        const updated: MarketQuote = {
          assetId: asset.id,
          symbol: asset.symbol,
          name: asset.name,
          category: asset.category,
          provider: 'twelvedata',
          providerSymbol: asset.providerSymbol,
          price: tick.price,
          change,
          changePercent,
          high24h:
            prev?.high24h !== null && prev?.high24h !== undefined
              ? Math.max(prev.high24h, tick.price)
              : null,
          low24h:
            prev?.low24h !== null && prev?.low24h !== undefined
              ? Math.min(prev.low24h, tick.price)
              : null,
          volume24h: prev?.volume24h ?? null,
          status: 'LIVE DATA',
          marketState: 'OPEN',
          lastUpdatedAt: new Date(tick.timestamp).toISOString(),
        };

        this.quotes.set(asset.id, updated);
        this.emit({ type: 'quote:update', payload: updated });
      },
      onStatus: () => {
        this.emitHealth();
      },
    });
  }

  async start(): Promise<void> {
    for (const asset of TRACKED_ASSETS) {
      const effectiveProvider =
        asset.provider === 'binance'
          ? 'binance'
          : this.twelvedata.isConfigured()
            ? 'twelvedata'
            : 'yahoo';

      this.quotes.set(asset.id, {
        assetId: asset.id,
        symbol: asset.symbol,
        name: asset.name,
        category: asset.category,
        provider: effectiveProvider,
        providerSymbol:
          effectiveProvider === 'yahoo' && asset.yahooSymbol
            ? asset.yahooSymbol
            : asset.providerSymbol,
        price: null,
        change: null,
        changePercent: null,
        high24h: null,
        low24h: null,
        volume24h: null,
        status: 'DATA UNAVAILABLE',
        marketState: 'UNKNOWN',
        lastUpdatedAt: null,
      });
    }

    await Promise.allSettled([this.refreshBinance(), this.refreshNonCrypto()]);

    const binanceSymbols = TRACKED_ASSETS.filter(
      (a) => a.provider === 'binance'
    ).map((a) => a.providerSymbol);
    this.binance.connectWebSocket(binanceSymbols);

    if (this.twelvedata.isConfigured()) {
      const tdSymbols = TRACKED_ASSETS.filter(
        (a) => a.provider === 'twelvedata'
      ).map((a) => a.providerSymbol);
      this.twelvedata.connectWebSocket(tdSymbols);
    }

    this.pollTimer = setInterval(() => {
      void this.refreshBinance();
    }, 30_000);

    // Poll Yahoo Finance every 12s (key-free) or Twelve Data every 65s
    this.nonCryptoPollTimer = setInterval(
      () => {
        void this.refreshNonCrypto();
      },
      this.twelvedata.isConfigured() ? 65_000 : 12_000
    );
  }

  async refreshBinance(): Promise<void> {
    const quotes = await this.binance.fetchQuotes(TRACKED_ASSETS);
    for (const q of quotes) {
      const existing = this.quotes.get(q.assetId);
      if (
        existing &&
        existing.status === 'LIVE DATA' &&
        this.binance.wsConnected &&
        existing.price !== null &&
        q.status !== 'CONNECTION ERROR'
      ) {
        continue;
      }
      this.quotes.set(q.assetId, q);
      this.emit({ type: 'quote:update', payload: q });
    }
    this.emitHealth();
  }

  async refreshNonCrypto(): Promise<void> {
    if (this.twelvedata.isConfigured()) {
      const quotes = await this.twelvedata.fetchQuotes(TRACKED_ASSETS);
      for (const q of quotes) {
        this.quotes.set(q.assetId, q);
        this.emit({ type: 'quote:update', payload: q });
      }
    } else {
      const quotes = await this.yahoo.fetchQuotes(TRACKED_ASSETS);
      for (const q of quotes) {
        this.quotes.set(q.assetId, q);
        this.emit({ type: 'quote:update', payload: q });
      }
    }
    this.emitHealth();
  }

  // Backward-compatible alias
  async refreshTwelveData(): Promise<void> {
    await this.refreshNonCrypto();
  }

  getAssets(): AssetDefinition[] {
    const tdActive = this.twelvedata.isConfigured();
    return TRACKED_ASSETS.map((a) => {
      if (a.provider === 'binance' || tdActive || !a.yahooSymbol) return a;
      return {
        ...a,
        provider: 'yahoo',
        providerSymbol: a.yahooSymbol,
      };
    });
  }

  getAllQuotes(): MarketQuote[] {
    return this.getAssets().map(
      (a) =>
        this.quotes.get(a.id) ?? {
          assetId: a.id,
          symbol: a.symbol,
          name: a.name,
          category: a.category,
          provider: a.provider,
          providerSymbol: a.providerSymbol,
          price: null,
          change: null,
          changePercent: null,
          high24h: null,
          low24h: null,
          volume24h: null,
          status: 'DATA UNAVAILABLE',
          marketState: 'UNKNOWN',
          lastUpdatedAt: null,
        }
    );
  }

  getQuote(assetId: string): MarketQuote | undefined {
    const asset = findAssetById(assetId);
    if (!asset) return undefined;
    return this.quotes.get(asset.id);
  }

  async getChartData(
    assetId: string,
    timeframe: Timeframe
  ): Promise<ChartDataResponse> {
    const rawAsset = findAssetById(assetId);
    if (!rawAsset) {
      throw new Error(`Actif inconnu : ${assetId}`);
    }

    const useYahoo =
      rawAsset.provider !== 'binance' &&
      !this.twelvedata.isConfigured() &&
      Boolean(rawAsset.yahooSymbol);

    const effectiveAsset: AssetDefinition = useYahoo
      ? {
          ...rawAsset,
          provider: 'yahoo',
          providerSymbol: rawAsset.yahooSymbol!,
        }
      : rawAsset;

    try {
      if (effectiveAsset.provider === 'binance') {
        this.binance.subscribeKline(effectiveAsset.providerSymbol, timeframe);
        const { candles, lastUpdatedAt } = await this.binance.fetchKlines(
          effectiveAsset.providerSymbol,
          timeframe,
          220
        );
        const { snapshot, series } = computeTechnicalIndicators(candles);
        return {
          asset: effectiveAsset,
          timeframe,
          provider: 'binance',
          providerSymbol: effectiveAsset.providerSymbol,
          status: this.binance.wsConnected ? 'LIVE DATA' : 'DELAYED DATA',
          lastUpdatedAt,
          candles,
          indicators: snapshot,
          series,
        };
      }

      if (effectiveAsset.provider === 'yahoo') {
        const { candles, lastUpdatedAt } = await this.yahoo.fetchTimeSeries(
          effectiveAsset.providerSymbol,
          timeframe
        );
        const { snapshot, series } = computeTechnicalIndicators(candles);
        const quote = this.quotes.get(effectiveAsset.id);
        return {
          asset: effectiveAsset,
          timeframe,
          provider: 'yahoo',
          providerSymbol: effectiveAsset.providerSymbol,
          status: quote?.status === 'LIVE DATA' ? 'LIVE DATA' : 'DELAYED DATA',
          lastUpdatedAt,
          candles,
          indicators: snapshot,
          series,
        };
      }

      const { candles, lastUpdatedAt } = await this.twelvedata.fetchTimeSeries(
        effectiveAsset.providerSymbol,
        timeframe,
        180
      );
      const { snapshot, series } = computeTechnicalIndicators(candles);
      return {
        asset: effectiveAsset,
        timeframe,
        provider: 'twelvedata',
        providerSymbol: effectiveAsset.providerSymbol,
        status: this.twelvedata.wsConnected ? 'LIVE DATA' : 'DELAYED DATA',
        lastUpdatedAt,
        candles,
        indicators: snapshot,
        series,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const requiresConfig = msg.startsWith('CONFIGURATION_REQUIRED:');
      const cleanMsg = msg.replace('CONFIGURATION_REQUIRED:', '');
      const { snapshot, series } = computeTechnicalIndicators([]);

      return {
        asset: effectiveAsset,
        timeframe,
        provider: effectiveAsset.provider,
        providerSymbol: effectiveAsset.providerSymbol,
        status: requiresConfig ? 'DATA UNAVAILABLE' : 'CONNECTION ERROR',
        lastUpdatedAt: null,
        candles: [],
        indicators: snapshot,
        series,
        errorReason: cleanMsg,
        requiresConfig,
      };
    }
  }

  getHealth(): SystemHealthResponse {
    const binanceStatus: FeedStatus = this.binance.wsConnected
      ? 'LIVE DATA'
      : this.binance.lastError
        ? 'CONNECTION ERROR'
        : this.binance.lastMessageAt
          ? 'DELAYED DATA'
          : 'CONNECTION ERROR';

    const tdConfigured = this.twelvedata.isConfigured();
    const providers: ProviderHealth[] = [
      {
        provider: 'binance',
        label: 'Binance Market Data',
        status: binanceStatus,
        wsConnected: this.binance.wsConnected,
        configured: true,
        lastMessageAt: this.binance.lastMessageAt,
        errorMessage: this.binance.lastError,
      },
    ];

    if (tdConfigured) {
      const tdStatus: FeedStatus = this.twelvedata.wsConnected
        ? 'LIVE DATA'
        : this.twelvedata.lastError
          ? 'CONNECTION ERROR'
          : 'DELAYED DATA';
      providers.push({
        provider: 'twelvedata',
        label: 'Twelve Data',
        status: tdStatus,
        wsConnected: this.twelvedata.wsConnected,
        configured: true,
        lastMessageAt: this.twelvedata.lastMessageAt,
        errorMessage: this.twelvedata.lastError,
        rateLimitNote: this.twelvedata.rateLimitNote,
      });
    } else {
      const yahooStatus: FeedStatus = this.yahoo.lastError
        ? 'CONNECTION ERROR'
        : this.yahoo.lastMessageAt
          ? 'LIVE DATA'
          : 'DELAYED DATA';
      providers.push({
        provider: 'yahoo',
        label: 'Yahoo Finance (Sans clé API)',
        status: yahooStatus,
        wsConnected: false,
        configured: true,
        lastMessageAt: this.yahoo.lastMessageAt,
        errorMessage: this.yahoo.lastError,
      });
    }

    let overallStatus: FeedStatus = 'CONNECTION ERROR';
    if (providers.some((p) => p.status === 'LIVE DATA')) {
      overallStatus = 'LIVE DATA';
    } else if (providers.some((p) => p.status === 'DELAYED DATA')) {
      overallStatus = 'DELAYED DATA';
    }

    const groqKey = process.env.GROQ_API_KEY?.trim();
    const groqConfigured = Boolean(groqKey && groqKey !== 'MY_GROQ_API_KEY');
    const fallbackKey = process.env.GEMINI_API_KEY?.trim();
    const fallbackConfigured = Boolean(
      fallbackKey && fallbackKey !== 'MY_GEMINI_API_KEY'
    );

    const activeGroqModel = getCachedGroqModel();
    const aiConfigured = groqConfigured || fallbackConfigured;
    const aiEngineLabel = groqConfigured
      ? activeGroqModel
        ? `Groq Cloud (${activeGroqModel})`
        : 'Groq Cloud AI'
      : fallbackConfigured
        ? 'LENS AI Cloud Engine'
        : 'Groq Cloud AI';

    const supabaseConfigured = Boolean(
      process.env.SUPABASE_URL?.trim() &&
        process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    );

    return {
      overallStatus,
      providers,
      aiConfigured,
      aiEngineLabel,
      supabaseConfigured,
      serverTime: new Date().toISOString(),
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: {
    type: 'quote:update' | 'candle:update' | 'health:update';
    payload: unknown;
  }): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private emitHealth(): void {
    this.emit({ type: 'health:update', payload: this.getHealth() });
  }

  destroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.nonCryptoPollTimer) clearInterval(this.nonCryptoPollTimer);
    this.binance.destroy();
    this.twelvedata.destroy();
  }
}
