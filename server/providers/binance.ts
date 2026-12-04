import WebSocket from 'ws';
import {
  AssetDefinition,
  FeedStatus,
  MarketQuote,
  OhlcvCandle,
  Timeframe,
} from '../../src/types/market.ts';

const REST_BASES = [
  'https://data-api.binance.vision',
  'https://api1.binance.com',
  'https://api2.binance.com',
  'https://api3.binance.com',
  'https://api.binance.com',
];

const WS_BASES = [
  'wss://data-stream.binance.vision',
  'wss://stream.binance.com:9443',
];

const TIMEFRAME_MAP: Record<Timeframe, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '4h': '4h',
  '1D': '1d',
  '1W': '1w',
};

export interface BinanceTickerUpdate {
  symbol: string;
  price: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  eventTime: number;
}

export interface BinanceKlineUpdate {
  symbol: string;
  timeframe: Timeframe;
  candle: OhlcvCandle;
  eventTime: number;
}

export interface BinanceTradeUpdate {
  symbol: string;
  price: number;
  eventTime: number;
}

export class BinanceProvider {
  private activeRestBaseIdx = 0;
  private activeWsBaseIdx = 0;
  private ws: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private destroyed = false;
  private subscribedSymbols: string[] = [];
  private activeKlineStreams: Set<string> = new Set();
  private activeTradeStreams: Set<string> = new Set();
  private lastTradeEmitMs: Map<string, number> = new Map();

  public wsConnected = false;
  public lastMessageAt: string | null = null;
  public lastError: string | undefined;

  private onTickerCb?: (update: BinanceTickerUpdate) => void;
  private onKlineCb?: (update: BinanceKlineUpdate) => void;
  private onTradeCb?: (update: BinanceTradeUpdate) => void;
  private onStatusCb?: (status: FeedStatus, error?: string) => void;

  constructor(callbacks?: {
    onTicker?: (update: BinanceTickerUpdate) => void;
    onKline?: (update: BinanceKlineUpdate) => void;
    onTrade?: (update: BinanceTradeUpdate) => void;
    onStatus?: (status: FeedStatus, error?: string) => void;
  }) {
    this.onTickerCb = callbacks?.onTicker;
    this.onKlineCb = callbacks?.onKline;
    this.onTradeCb = callbacks?.onTrade;
    this.onStatusCb = callbacks?.onStatus;
  }

  private async fetchWithFallback(path: string): Promise<Response> {
    let lastErr: Error | null = null;
    for (let i = 0; i < REST_BASES.length; i++) {
      const idx = (this.activeRestBaseIdx + i) % REST_BASES.length;
      const base = REST_BASES[idx];
      const url = `${base}${path}`;
      const headers: Record<string, string> = {};
      if (process.env.BINANCE_API_KEY) {
        headers['X-MBX-APIKEY'] = process.env.BINANCE_API_KEY;
      }

      try {
        const res = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          this.activeRestBaseIdx = idx;
          this.lastError = undefined;
          return res;
        }
        const body = await res.text();
        lastErr = new Error(`Binance HTTP ${res.status}: ${body.slice(0, 140)}`);
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      }
    }
    this.lastError = lastErr?.message ?? 'Binance REST unreachable';
    throw lastErr ?? new Error('Binance REST unreachable');
  }

  async fetchQuotes(assets: AssetDefinition[]): Promise<MarketQuote[]> {
    const binanceAssets = assets.filter((a) => a.provider === 'binance');
    if (binanceAssets.length === 0) return [];

    try {
      const symbolsParam = encodeURIComponent(
        JSON.stringify(binanceAssets.map((a) => a.providerSymbol))
      );
      const res = await this.fetchWithFallback(`/api/v3/ticker/24hr?symbols=${symbolsParam}`);
      const data = (await res.json()) as Array<{
        symbol: string;
        lastPrice: string;
        priceChange: string;
        priceChangePercent: string;
        highPrice: string;
        lowPrice: string;
        volume: string;
        closeTime: number;
      }>;

      const nowIso = new Date().toISOString();
      this.lastMessageAt = nowIso;

      const bySymbol = new Map(data.map((d) => [d.symbol.toUpperCase(), d]));
      return binanceAssets.map((asset) => {
        const row = bySymbol.get(asset.providerSymbol.toUpperCase());
        if (!row) {
          return {
            assetId: asset.id,
            symbol: asset.symbol,
            name: asset.name,
            category: asset.category,
            provider: 'binance',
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
            errorReason: `Symbole ${asset.providerSymbol} absent de la réponse Binance`,
          };
        }

        const price = Number.parseFloat(row.lastPrice);
        const change = Number.parseFloat(row.priceChange);
        const changePercent = Number.parseFloat(row.priceChangePercent);

        return {
          assetId: asset.id,
          symbol: asset.symbol,
          name: asset.name,
          category: asset.category,
          provider: 'binance',
          providerSymbol: asset.providerSymbol,
          price: Number.isFinite(price) ? price : null,
          change: Number.isFinite(change) ? change : null,
          changePercent: Number.isFinite(changePercent) ? changePercent : null,
          high24h: Number.isFinite(Number.parseFloat(row.highPrice))
            ? Number.parseFloat(row.highPrice)
            : null,
          low24h: Number.isFinite(Number.parseFloat(row.lowPrice))
            ? Number.parseFloat(row.lowPrice)
            : null,
          volume24h: Number.isFinite(Number.parseFloat(row.volume))
            ? Number.parseFloat(row.volume)
            : null,
          status:
            this.wsConnected ||
            (row.closeTime && Date.now() - row.closeTime < 90_000)
              ? 'LIVE DATA'
              : 'DELAYED DATA',
          marketState: 'OPEN',
          lastUpdatedAt: row.closeTime
            ? new Date(row.closeTime).toISOString()
            : nowIso,
        };
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Erreur réseau Binance';
      this.lastError = reason;
      return binanceAssets.map((asset) => ({
        assetId: asset.id,
        symbol: asset.symbol,
        name: asset.name,
        category: asset.category,
        provider: 'binance',
        providerSymbol: asset.providerSymbol,
        price: null,
        change: null,
        changePercent: null,
        high24h: null,
        low24h: null,
        volume24h: null,
        status: 'CONNECTION ERROR',
        marketState: 'UNKNOWN',
        lastUpdatedAt: null,
        errorReason: reason,
      }));
    }
  }

  async fetchKlines(
    providerSymbol: string,
    timeframe: Timeframe,
    limit = 220
  ): Promise<{ candles: OhlcvCandle[]; lastUpdatedAt: string }> {
    const interval = TIMEFRAME_MAP[timeframe] ?? '1h';
    const res = await this.fetchWithFallback(
      `/api/v3/klines?symbol=${encodeURIComponent(providerSymbol)}&interval=${encodeURIComponent(interval)}&limit=${limit}`
    );
    const raw = (await res.json()) as Array<
      [number, string, string, string, string, string, number, ...unknown[]]
    >;

    const candles: OhlcvCandle[] = raw.map((bar) => ({
      time: Math.floor(bar[0] / 1000),
      open: Number.parseFloat(bar[1]),
      high: Number.parseFloat(bar[2]),
      low: Number.parseFloat(bar[3]),
      close: Number.parseFloat(bar[4]),
      volume: Number.parseFloat(bar[5]),
    }));

    const nowIso = new Date().toISOString();
    this.lastMessageAt = nowIso;
    return { candles, lastUpdatedAt: nowIso };
  }

  connectWebSocket(symbols: string[]): void {
    this.subscribedSymbols = Array.from(
      new Set(symbols.map((s) => s.toLowerCase()))
    );
    this.openStream();
  }

  subscribeKline(providerSymbol: string, timeframe: Timeframe): void {
    const lower = providerSymbol.toLowerCase();
    const interval = TIMEFRAME_MAP[timeframe] ?? '1h';
    const klineStream = `${lower}@kline_${interval}`;
    const tradeStream = `${lower}@aggTrade`;

    const toSubscribe: string[] = [];
    const toUnsubscribe: string[] = [];

    if (!this.activeKlineStreams.has(klineStream)) {
      if (this.activeKlineStreams.size >= 4) {
        const oldest = this.activeKlineStreams.values().next().value;
        if (oldest) {
          this.activeKlineStreams.delete(oldest);
          toUnsubscribe.push(oldest);
        }
      }
      this.activeKlineStreams.add(klineStream);
      toSubscribe.push(klineStream);
    }

    if (!this.activeTradeStreams.has(tradeStream)) {
      if (this.activeTradeStreams.size >= 3) {
        const oldestTrade = this.activeTradeStreams.values().next().value;
        if (oldestTrade) {
          this.activeTradeStreams.delete(oldestTrade);
          toUnsubscribe.push(oldestTrade);
        }
      }
      this.activeTradeStreams.add(tradeStream);
      toSubscribe.push(tradeStream);
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (toUnsubscribe.length > 0) {
        this.ws.send(
          JSON.stringify({
            method: 'UNSUBSCRIBE',
            params: toUnsubscribe,
            id: Date.now(),
          })
        );
      }
      if (toSubscribe.length > 0) {
        this.ws.send(
          JSON.stringify({
            method: 'SUBSCRIBE',
            params: toSubscribe,
            id: Date.now() + 1,
          })
        );
      }
    }
  }

  private openStream(): void {
    if (this.destroyed || this.subscribedSymbols.length === 0) return;

    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.terminate();
      } catch {
        // ignore cleanup error
      }
      this.ws = null;
    }

    const base = WS_BASES[this.activeWsBaseIdx % WS_BASES.length];
    const tickerStreams = this.subscribedSymbols.map((s) => `${s}@ticker`);
    const allStreams = [
      ...tickerStreams,
      ...Array.from(this.activeKlineStreams),
      ...Array.from(this.activeTradeStreams),
    ];
    const url = `${base}/stream?streams=${allStreams.join('/')}`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.on('open', () => {
        this.wsConnected = true;
        this.reconnectAttempt = 0;
        this.lastError = undefined;
        this.onStatusCb?.('LIVE DATA');
      });

      ws.on('message', (raw) => {
        try {
          const parsed = JSON.parse(raw.toString()) as {
            stream?: string;
            data?: Record<string, unknown>;
          };
          const payload = parsed.data ?? (parsed as Record<string, unknown>);
          const eventType = payload.e as string | undefined;

          if (eventType === '24hrTicker') {
            this.lastMessageAt = new Date().toISOString();
            const sym = String(payload.s ?? '');
            const price = Number.parseFloat(String(payload.c ?? ''));
            const open = Number.parseFloat(String(payload.o ?? ''));
            const high = Number.parseFloat(String(payload.h ?? ''));
            const low = Number.parseFloat(String(payload.l ?? ''));
            const volume = Number.parseFloat(String(payload.v ?? ''));
            if (sym && Number.isFinite(price)) {
              this.onTickerCb?.({
                symbol: sym,
                price,
                open: Number.isFinite(open) ? open : price,
                high: Number.isFinite(high) ? high : price,
                low: Number.isFinite(low) ? low : price,
                volume: Number.isFinite(volume) ? volume : 0,
                eventTime: Number(payload.E ?? Date.now()),
              });
            }
          } else if (eventType === 'kline' && payload.k) {
            this.lastMessageAt = new Date().toISOString();
            const k = payload.k as Record<string, unknown>;
            const interval = String(k.i ?? '1h');
            const tfEntry = Object.entries(TIMEFRAME_MAP).find(
              ([, v]) => v === interval
            );
            if (!tfEntry) return;
            const timeframe = tfEntry[0] as Timeframe;
            const candle: OhlcvCandle = {
              time: Math.floor(Number(k.t) / 1000),
              open: Number.parseFloat(String(k.o)),
              high: Number.parseFloat(String(k.h)),
              low: Number.parseFloat(String(k.l)),
              close: Number.parseFloat(String(k.c)),
              volume: Number.parseFloat(String(k.v)),
            };
            if (Number.isFinite(candle.close)) {
              this.onKlineCb?.({
                symbol: String(payload.s ?? k.s ?? ''),
                timeframe,
                candle,
                eventTime: Number(payload.E ?? Date.now()),
              });
            }
          } else if (eventType === 'aggTrade') {
            const sym = String(payload.s ?? '').toUpperCase();
            const price = Number.parseFloat(String(payload.p ?? ''));
            if (sym && Number.isFinite(price)) {
              const now = Date.now();
              const prevEmit = this.lastTradeEmitMs.get(sym) ?? 0;
              if (now - prevEmit >= 160) {
                this.lastTradeEmitMs.set(sym, now);
                this.lastMessageAt = new Date().toISOString();
                this.onTradeCb?.({
                  symbol: sym,
                  price,
                  eventTime: Number(payload.E ?? payload.T ?? now),
                });
              }
            }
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
        if (!this.destroyed) {
          this.onStatusCb?.('DELAYED DATA', 'WebSocket Binance déconnecté');
          this.scheduleReconnect();
        }
      });
    } catch (err) {
      this.wsConnected = false;
      this.lastError = err instanceof Error ? err.message : String(err);
      this.onStatusCb?.('CONNECTION ERROR', this.lastError);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer) return;
    this.reconnectAttempt += 1;
    // Rotate WS endpoint if first failed
    this.activeWsBaseIdx = (this.activeWsBaseIdx + 1) % WS_BASES.length;
    const delayMs = Math.min(30000, 1500 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openStream();
    }, delayMs);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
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
