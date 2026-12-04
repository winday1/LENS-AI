import {
  AssetDefinition,
  MarketQuote,
  OhlcvCandle,
  Timeframe,
} from '../../src/types/market.ts';

const YAHOO_CHART_BASES = [
  'https://query1.finance.yahoo.com/v8/finance/chart',
  'https://query2.finance.yahoo.com/v8/finance/chart',
];

const TIMEFRAME_CONFIG: Record<
  Timeframe,
  { interval: string; range: string; aggregate4h?: boolean }
> = {
  '1m': { interval: '1m', range: '1d' },
  '5m': { interval: '5m', range: '5d' },
  '15m': { interval: '15m', range: '5d' },
  '30m': { interval: '30m', range: '1mo' },
  '1h': { interval: '60m', range: '1mo' },
  '4h': { interval: '60m', range: '3mo', aggregate4h: true },
  '1D': { interval: '1d', range: '1y' },
  '1W': { interval: '1wk', range: '3y' },
};

interface YahooChartJson {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        regularMarketPrice?: number;
        regularMarketChange?: number;
        regularMarketChangePercent?: number;
        fulldayPrice?: number;
        fulldayChange?: number;
        fulldayChangePercent?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketVolume?: number;
        regularMarketTime?: number;
        marketState?: string;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
    error?: { description?: string };
  };
}

function aggregateFourHourCandles(hourly: OhlcvCandle[]): OhlcvCandle[] {
  const buckets = new Map<number, OhlcvCandle>();
  for (const bar of hourly) {
    const bucketTime = Math.floor(bar.time / (4 * 3600)) * (4 * 3600);
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume += bar.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export class YahooFinanceProvider {
  public lastMessageAt: string | null = null;
  public lastError: string | undefined;
  private activeBaseIdx = 0;

  private seriesCache = new Map<
    string,
    { fetchedAt: number; candles: OhlcvCandle[]; lastUpdatedAt: string }
  >();

  private async fetchChartJson(
    yahooSymbol: string,
    interval: string,
    range: string
  ): Promise<YahooChartJson> {
    let lastErr: Error | null = null;

    for (let i = 0; i < YAHOO_CHART_BASES.length; i++) {
      const idx = (this.activeBaseIdx + i) % YAHOO_CHART_BASES.length;
      const base = YAHOO_CHART_BASES[idx];
      const url = `${base}/${encodeURIComponent(
        yahooSymbol
      )}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;

      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'application/json,text/plain,*/*',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(7000),
        });
        if (res.ok) {
          this.activeBaseIdx = idx;
          return (await res.json()) as YahooChartJson;
        }
        lastErr = new Error(`Yahoo Finance HTTP ${res.status}`);
      } catch (err) {
        lastErr =
          err instanceof Error ? err : new Error('Yahoo Finance network error');
      }
    }

    throw lastErr ?? new Error('Yahoo Finance unreachable');
  }

  async fetchQuotes(assets: AssetDefinition[]): Promise<MarketQuote[]> {
    const targets = assets.filter((a) => a.yahooSymbol);
    const results = await Promise.all(
      targets.map(async (asset): Promise<MarketQuote> => {
        const ySym = asset.yahooSymbol!;
        try {
          const json = await this.fetchChartJson(ySym, '1d', '5d');
          const result = json.chart?.result?.[0];
          const meta = result?.meta;
          if (!meta || typeof meta.regularMarketPrice !== 'number') {
            return {
              assetId: asset.id,
              symbol: asset.symbol,
              name: asset.name,
              category: asset.category,
              provider: 'yahoo',
              providerSymbol: ySym,
              price: null,
              change: null,
              changePercent: null,
              high24h: null,
              low24h: null,
              volume24h: null,
              status: 'DATA UNAVAILABLE',
              marketState: 'UNKNOWN',
              lastUpdatedAt: null,
              errorReason:
                json.chart?.error?.description ??
                `Aucune cotation retournée pour ${ySym}`,
            };
          }

          const price = meta.regularMarketPrice;
          const prevClose =
            meta.chartPreviousClose ?? meta.previousClose ?? null;
          const change =
            typeof meta.fulldayChange === 'number'
              ? meta.fulldayChange
              : typeof meta.regularMarketChange === 'number'
                ? meta.regularMarketChange
                : prevClose !== null
                  ? price - prevClose
                  : null;
          const changePercent =
            typeof meta.fulldayChangePercent === 'number'
              ? meta.fulldayChangePercent
              : typeof meta.regularMarketChangePercent === 'number'
                ? meta.regularMarketChangePercent
                : prevClose && prevClose > 0 && change !== null
                  ? (change / prevClose) * 100
                  : null;

          const updatedIso = meta.regularMarketTime
            ? new Date(meta.regularMarketTime * 1000).toISOString()
            : new Date().toISOString();
          this.lastMessageAt = new Date().toISOString();
          this.lastError = undefined;

          const isRegularOpen =
            meta.marketState === 'REGULAR' ||
            meta.marketState === 'PRE' ||
            meta.marketState === 'POST' ||
            asset.category === 'FOREX' ||
            asset.category === 'COMMODITIES';

          const ageSec = meta.regularMarketTime
            ? Math.abs(Date.now() / 1000 - meta.regularMarketTime)
            : 0;

          return {
            assetId: asset.id,
            symbol: asset.symbol,
            name: asset.name,
            category: asset.category,
            provider: 'yahoo',
            providerSymbol: ySym,
            price,
            change,
            changePercent,
            high24h:
              typeof meta.regularMarketDayHigh === 'number'
                ? meta.regularMarketDayHigh
                : null,
            low24h:
              typeof meta.regularMarketDayLow === 'number'
                ? meta.regularMarketDayLow
                : null,
            volume24h:
              typeof meta.regularMarketVolume === 'number'
                ? meta.regularMarketVolume
                : null,
            status: ageSec < 300 && isRegularOpen ? 'LIVE DATA' : 'DELAYED DATA',
            marketState: isRegularOpen ? 'OPEN' : 'CLOSED',
            lastUpdatedAt: updatedIso,
          };
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Erreur réseau Yahoo Finance';
          this.lastError = msg;
          return {
            assetId: asset.id,
            symbol: asset.symbol,
            name: asset.name,
            category: asset.category,
            provider: 'yahoo',
            providerSymbol: ySym,
            price: null,
            change: null,
            changePercent: null,
            high24h: null,
            low24h: null,
            volume24h: null,
            status: 'CONNECTION ERROR',
            marketState: 'UNKNOWN',
            lastUpdatedAt: null,
            errorReason: msg,
          };
        }
      })
    );
    return results;
  }

  async fetchTimeSeries(
    yahooSymbol: string,
    timeframe: Timeframe
  ): Promise<{ candles: OhlcvCandle[]; lastUpdatedAt: string }> {
    const cacheKey = `${yahooSymbol}:${timeframe}`;
    const cached = this.seriesCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 25_000) {
      return { candles: cached.candles, lastUpdatedAt: cached.lastUpdatedAt };
    }

    const cfg = TIMEFRAME_CONFIG[timeframe] ?? TIMEFRAME_CONFIG['1h'];
    const json = await this.fetchChartJson(yahooSymbol, cfg.interval, cfg.range);
    const result = json.chart?.result?.[0];
    const timestamps = result?.timestamp ?? [];
    const quote = result?.indicators?.quote?.[0];

    if (!result || !quote || timestamps.length === 0) {
      throw new Error(
        json.chart?.error?.description ??
          `Données historiques indisponibles pour ${yahooSymbol}`
      );
    }

    const rawCandles: OhlcvCandle[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const o = quote.open?.[i];
      const h = quote.high?.[i];
      const l = quote.low?.[i];
      const c = quote.close?.[i];
      const v = quote.volume?.[i] ?? 0;
      if (
        typeof o === 'number' &&
        typeof h === 'number' &&
        typeof l === 'number' &&
        typeof c === 'number' &&
        Number.isFinite(c)
      ) {
        rawCandles.push({
          time: timestamps[i],
          open: o,
          high: h,
          low: l,
          close: c,
          volume: typeof v === 'number' && Number.isFinite(v) ? v : 0,
        });
      }
    }

    const candles = cfg.aggregate4h
      ? aggregateFourHourCandles(rawCandles)
      : rawCandles;

    const nowIso = new Date().toISOString();
    this.lastMessageAt = nowIso;
    this.lastError = undefined;
    this.seriesCache.set(cacheKey, {
      fetchedAt: Date.now(),
      candles,
      lastUpdatedAt: nowIso,
    });
    return { candles, lastUpdatedAt: nowIso };
  }
}
