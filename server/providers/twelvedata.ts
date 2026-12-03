import WebSocket from 'ws';
import {
  AssetDefinition,
  FeedStatus,
  MarketQuote,
  OhlcvCandle,
  Timeframe,
} from '../../src/types/market.ts';

const TWELVE_DATA_REST = 'https://api.twelvedata.com';
const TWELVE_DATA_WS = 'wss://ws.twelvedata.com/v1/quotes/price';

const TIMEFRAME_MAP: Record<Timeframe, string> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '4h': '4h',
  '1D': '1day',
  '1W': '1week',
};

interface CachedEntry<T> {
  value: T;
  fetchedAt: number;
}

export interface TwelveDataPriceUpdate {
  symbol: string;
  price: number;
  timestamp: number;
}

export class TwelveDataProvider {
  private ws: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private destroyed = false;
  private subscribedSymbols: string[] = [];

  private quoteCache = new Map<string, CachedEntry<MarketQuote>>();
  private seriesCache = new Map<
    string,
    CachedEntry<{ candles: OhlcvCandle[]; lastUpdatedAt: string }>
  >();

  public wsConnected = false;
  public lastMessageAt: string | null = null;
  public lastError: string | undefined;
  public rateLimitNote: string | undefined;

  private onPriceCb?: (update: TwelveDataPriceUpdate) => void;
  private onStatusCb?: (status: FeedStatus, error?: string) => void;

  constructor(callbacks?: {
    onPrice?: (update: TwelveDataPriceUpdate) => void;
    onStatus?: (status: FeedStatus, error?: string) => void;
  }) {
    this.onPriceCb = callbacks?.onPrice;
    this.onStatusCb = callbacks?.onStatus;
  }

  isConfigured(): boolean {
    const key = process.env.TWELVE_DATA_API_KEY?.trim();
    return Boolean(key && key.length > 0 && key !== 'MY_TWELVE_DATA_API_KEY');
  }

  private getApiKey(): string | null {
    const key = process.env.TWELVE_DATA_API_KEY?.trim();
    if (!key || key === 'MY_TWELVE_DATA_API_KEY') return null;
    return key;
  }

  private unconfiguredQuote(asset: AssetDefinition): MarketQuote {
    return {
      assetId: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      category: asset.category,
      provider: 'twelvedata',
      providerSymbol: asset.providerSymbol,
      price: null,
      change: null,
      changePercent: null,
      high24h: null,
      low24h: null,
      volume24h: null,
      status: 'DATA UNAVAILABLE',
      marketState: 'UNKNOWN',
      lastUpdatedAt: null,
      requiresConfig: true,
      errorReason:
        'Configuration requise : TWELVE_DATA_API_KEY absente dans les variables serveur.',
    };
  }

  async fetchQuotes(assets: AssetDefinition[]): Promise<MarketQuote[]> {
    const tdAssets = assets.filter((a) => a.provider === 'twelvedata');
    if (tdAssets.length === 0) return [];

    const apiKey = this.getApiKey();
    if (!apiKey) {
      this.lastError = 'TWELVE_DATA_API_KEY non configurée';
      return tdAssets.map((a) => this.unconfiguredQuote(a));
    }

    const now = Date.now();
    const CACHE_TTL_MS = 60_000; // Respect Twelve Data free-tier credit limits (8 req/min)
    const results: MarketQuote[] = [];
    const staleAssets: AssetDefinition[] = [];

    for (const asset of tdAssets) {
      const cached = this.quoteCache.get(asset.providerSymbol);
      if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
        results.push(cached.value);
      } else {
        staleAssets.push(asset);
      }
    }

    if (staleAssets.length === 0) {
      return results;
    }

    // Batch quote endpoint supports comma-separated symbols in 1 API request
    try {
      const symbolsParam = staleAssets.map((a) => a.providerSymbol).join(',');
      const url = `${TWELVE_DATA_REST}/quote?symbol=${encodeURIComponent(symbolsParam)}&apikey=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const raw = (await res.json()) as Record<string, unknown>;

      if (!res.ok || raw.status === 'error') {
        const msg = String(raw.message ?? `Twelve Data HTTP ${res.status}`);
        this.lastError = msg;
        if (msg.toLowerCase().includes('credit') || res.status === 429) {
          this.rateLimitNote = msg;
        }
        return [
          ...results,
          ...staleAssets.map((asset) => {
            const previous = this.quoteCache.get(asset.providerSymbol)?.value;
            if (previous && previous.price !== null) {
              return {
                ...previous,
                status: 'DELAYED DATA' as FeedStatus,
                errorReason: msg,
              };
            }
            return {
              assetId: asset.id,
              symbol: asset.symbol,
              name: asset.name,
              category: asset.category,
              provider: 'twelvedata' as const,
              providerSymbol: asset.providerSymbol,
              price: null,
              change: null,
              changePercent: null,
              high24h: null,
              low24h: null,
              volume24h: null,
              status: 'CONNECTION ERROR' as FeedStatus,
              marketState: 'UNKNOWN' as const,
              lastUpdatedAt: null,
              errorReason: msg,
            };
          }),
        ];
      }

      const nowIso = new Date().toISOString();
      this.lastMessageAt = nowIso;
      this.lastError = undefined;
      this.rateLimitNote = undefined;

      // Single-symbol call returns object directly; multi-symbol returns keyed dictionary
      const isSingle = staleAssets.length === 1 && 'symbol' in raw;

      for (const asset of staleAssets) {
        const entry = (
          isSingle ? raw : raw[asset.providerSymbol]
        ) as Record<string, unknown> | undefined;

        if (!entry || entry.status === 'error') {
          const errMsg = entry?.message
            ? String(entry.message)
            : `Données indisponibles pour ${asset.providerSymbol}`;
          results.push({
            assetId: asset.id,
            symbol: asset.symbol,
            name: asset.name,
            category: asset.category,
            provider: 'twelvedata',
            providerSymbol: asset.providerSymbol,
            price: null,
            change: null,
            changePercent: null,
            high24h: null,
            low24h: null,
            volume24h: null,
            status: 'DATA UNAVAILABLE',
            marketState: 'UNKNOWN',
            lastUpdatedAt: null,
            errorReason: errMsg,
          });
          continue;
        }

        const price = Number.parseFloat(String(entry.close ?? entry.price ?? ''));
        const change = Number.parseFloat(String(entry.change ?? ''));
        const changePercent = Number.parseFloat(
          String(entry.percent_change ?? '')
        );
        const high = Number.parseFloat(String(entry.high ?? ''));
        const low = Number.parseFloat(String(entry.low ?? ''));
        const volume = Number.parseFloat(String(entry.volume ?? ''));
        const isOpen = entry.is_market_open === true;
        const tsNum = Number(entry.timestamp ?? 0);
        const updatedIso =
          tsNum > 0 ? new Date(tsNum * 1000).toISOString() : nowIso;

        const quote: MarketQuote = {
          assetId: asset.id,
          symbol: asset.symbol,
          name: asset.name,
          category: asset.category,
          provider: 'twelvedata',
          providerSymbol: asset.providerSymbol,
          price: Number.isFinite(price) ? price : null,
          change: Number.isFinite(change) ? change : null,
          changePercent: Number.isFinite(changePercent) ? changePercent : null,
          high24h: Number.isFinite(high) ? high : null,
          low24h: Number.isFinite(low) ? low : null,
          volume24h: Number.isFinite(volume) ? volume : null,
          status: this.wsConnected && isOpen ? 'LIVE DATA' : 'DELAYED DATA',
          marketState:
            typeof entry.is_market_open === 'boolean'
              ? isOpen
                ? 'OPEN'
                : 'CLOSED'
              : 'UNKNOWN',
          lastUpdatedAt: updatedIso,
        };

        this.quoteCache.set(asset.providerSymbol, {
          value: quote,
          fetchedAt: now,
        });
        results.push(quote);
      }

      return results;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur réseau Twelve Data';
      this.lastError = msg;
      return [
        ...results,
        ...staleAssets.map((asset) => ({
          assetId: asset.id,
          symbol: asset.symbol,
          name: asset.name,
          category: asset.category,
          provider: 'twelvedata' as const,
          providerSymbol: asset.providerSymbol,
          price: null,
          change: null,
          changePercent: null,
          high24h: null,
          low24h: null,
          volume24h: null,
          status: 'CONNECTION ERROR' as FeedStatus,
          marketState: 'UNKNOWN' as const,
          lastUpdatedAt: null,
          errorReason: msg,
        })),
      ];
    }
  }

  async fetchTimeSeries(
    providerSymbol: string,
    timeframe: Timeframe,
    outputsize = 180
  ): Promise<{ candles: OhlcvCandle[]; lastUpdatedAt: string }> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new Error(
        'CONFIGURATION_REQUIRED:TWELVE_DATA_API_KEY absente dans les variables serveur.'
      );
    }

    const cacheKey = `${providerSymbol}:${timeframe}`;
    const cached = this.seriesCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 45_000) {
      return cached.value;
    }

    const interval = TIMEFRAME_MAP[timeframe] ?? '1h';
    const url = `${TWELVE_DATA_REST}/time_series?symbol=${encodeURIComponent(
      providerSymbol
    )}&interval=${encodeURIComponent(interval)}&outputsize=${outputsize}&apikey=${encodeURIComponent(
      apiKey
    )}`;

    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const raw = (await res.json()) as {
      status?: string;
      message?: string;
      values?: Array<{
        datetime: string;
        open: string;
        high: string;
        low: string;
        close: string;
        volume?: string;
      }>;
    };

    if (!res.ok || raw.status === 'error' || !Array.isArray(raw.values)) {
      const msg = raw.message ?? `Twelve Data HTTP ${res.status}`;
      this.lastError = msg;
      throw new Error(msg);
    }

    // Twelve Data returns newest first; Lightweight Charts requires ascending time
    const candles: OhlcvCandle[] = raw.values
      .map((bar) => {
        const parsedMs = Date.parse(
          bar.datetime.includes('T')
            ? `${bar.datetime}Z`
            : `${bar.datetime.replace(' ', 'T')}Z`
        );
        return {
          time: Math.floor((Number.isFinite(parsedMs) ? parsedMs : Date.now()) / 1000),
          open: Number.parseFloat(bar.open),
          high: Number.parseFloat(bar.high),
          low: Number.parseFloat(bar.low),
          close: Number.parseFloat(bar.close),
          volume: bar.volume ? Number.parseFloat(bar.volume) || 0 : 0,
        };
      })
      .filter((c) => Number.isFinite(c.close))
      .sort((a, b) => a.time - b.time);

    const nowIso = new Date().toISOString();
    this.lastMessageAt = nowIso;
    this.lastError = undefined;
    const result = { candles, lastUpdatedAt: nowIso };
    this.seriesCache.set(cacheKey, { value: result, fetchedAt: Date.now() });
    return result;
  }

  connectWebSocket(symbols: string[]): void {
    this.subscribedSymbols = Array.from(new Set(symbols));
    const apiKey = this.getApiKey();
    if (!apiKey || this.subscribedSymbols.length === 0) {
      this.wsConnected = false;
      return;
    }
    this.openStream(apiKey);
  }

  private openStream(apiKey: string): void {
    if (this.destroyed) return;
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.terminate();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    try {
      const ws = new WebSocket(
        `${TWELVE_DATA_WS}?apikey=${encodeURIComponent(apiKey)}`
      );
      this.ws = ws;

      ws.on('open', () => {
        this.wsConnected = true;
        this.reconnectAttempt = 0;
        this.lastError = undefined;
        ws.send(
          JSON.stringify({
            action: 'subscribe',
            params: { symbols: this.subscribedSymbols.join(',') },
          })
        );
        this.onStatusCb?.('LIVE DATA');

        if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ action: 'heartbeat' }));
          }
        }, 10_000);
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            event?: string;
            symbol?: string;
            price?: number;
            timestamp?: number;
            message?: string;
          };

          if (msg.event === 'price' && msg.symbol && typeof msg.price === 'number') {
            this.lastMessageAt = new Date().toISOString();
            this.onPriceCb?.({
              symbol: msg.symbol,
              price: msg.price,
              timestamp: msg.timestamp ? msg.timestamp * 1000 : Date.now(),
            });
          } else if (msg.event === 'subscribe-status' && msg.message) {
            this.rateLimitNote = msg.message;
          }
        } catch {
          // ignore malformed frames
        }
      });

      ws.on('error', (err) => {
        this.wsConnected = false;
        this.lastError = err.message;
        this.onStatusCb?.('CONNECTION ERROR', err.message);
      });

      ws.on('close', () => {
        this.wsConnected = false;
        if (this.heartbeatTimer) {
          clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        if (!this.destroyed && this.isConfigured()) {
          this.onStatusCb?.('DELAYED DATA', 'WebSocket Twelve Data déconnecté');
          this.scheduleReconnect();
        }
      });
    } catch (err) {
      this.wsConnected = false;
      this.lastError = err instanceof Error ? err.message : String(err);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer) return;
    this.reconnectAttempt += 1;
    const delayMs = Math.min(45000, 3000 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      const key = this.getApiKey();
      if (key) this.openStream(key);
    }, delayMs);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.terminate();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
