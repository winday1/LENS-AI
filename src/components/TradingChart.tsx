import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarSeries,
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineSeries,
  UTCTimestamp,
  createChart,
} from 'lightweight-charts';
import {
  AlertTriangle,
  BrainCircuit,
  Crosshair,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import { ChartDataResponse, OhlcvCandle, Timeframe } from '../types/market.ts';
import {
  TIMEFRAMES,
  formatPrice,
  formatTimeShort,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

type ChartStyleType = 'candles' | 'line' | 'bars';
type ChartEngineMode = 'sync' | 'tradingview';
type TickDirection = 'up' | 'down' | 'flat';

const TV_INTERVAL_MAP: Record<Timeframe, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '4h': '240',
  '1D': 'D',
  '1W': 'W',
};

const TIMEFRAME_DURATION_SEC: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
  '1W': 604800,
};

interface TradingChartProps {
  height?: number;
  onRunAiAnalysis?: (assetId: string, timeframe: Timeframe) => void;
  analyzing?: boolean;
}

export const TradingChart: React.FC<TradingChartProps> = ({
  height = 460,
  onRunAiAnalysis,
  analyzing = false,
}) => {
  const {
    assets,
    quotesMap,
    selectedAssetId,
    setSelectedAssetId,
    selectedTimeframe,
    setSelectedTimeframe,
    latestCandleEvent,
    transportMode,
    settings,
  } = useLens();

  const [engineMode, setEngineMode] = useState<ChartEngineMode>(
    settings.preferredChartEngine ?? 'sync'
  );
  const [chartType, setChartType] = useState<ChartStyleType>('candles');
  const [showEma20, setShowEma20] = useState(true);
  const [showEma50, setShowEma50] = useState(true);
  const [showSma20, setShowSma20] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [showRsi, setShowRsi] = useState(true);
  const [showMacd, setShowMacd] = useState(false);

  const [chartData, setChartData] = useState<ChartDataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [assetFilter, setAssetFilter] = useState('');
  const [assetDropdownOpen, setAssetDropdownOpen] = useState(false);
  const [tickDirection, setTickDirection] = useState<TickDirection>('flat');
  const [liveCandle, setLiveCandle] = useState<OhlcvCandle | null>(null);

  const mainContainerRef = useRef<HTMLDivElement>(null);
  const rsiContainerRef = useRef<HTMLDivElement>(null);
  const macdContainerRef = useRef<HTMLDivElement>(null);
  const tvWidgetRef = useRef<HTMLDivElement>(null);
  const liveBeaconRef = useRef<HTMLDivElement>(null);

  const mainChartRef = useRef<IChartApi | null>(null);
  const primarySeriesRef = useRef<
    ISeriesApi<'Candlestick' | 'Line' | 'Bar'> | null
  >(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const livePriceLineRef = useRef<IPriceLine | null>(null);

  const activeCandleRef = useRef<OhlcvCandle | null>(null);
  const displayedCloseRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const totalBarsRef = useRef<number>(0);

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? assets[0],
    [assets, selectedAssetId]
  );

  const liveQuote = quotesMap[selectedAssetId];

  const fetchChartData = useCallback(
    async (assetId: string, tf: Timeframe, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch(
          `/api/markets/chart?asset=${encodeURIComponent(assetId)}&timeframe=${encodeURIComponent(tf)}`
        );
        if (res.ok) {
          const data = (await res.json()) as ChartDataResponse;
          setChartData(data);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void fetchChartData(selectedAssetId, selectedTimeframe, false);
  }, [selectedAssetId, selectedTimeframe, fetchChartData]);

  // Silent chart polling in Vercel Serverless HTTPS mode so candles & indicators stay live
  useEffect(() => {
    if (transportMode !== 'http' || engineMode !== 'sync') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchChartData(selectedAssetId, selectedTimeframe, true);
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [transportMode, engineMode, selectedAssetId, selectedTimeframe, fetchChartData]);

  // Position the glowing live beacon at the exact active candle tip
  const updateBeaconPosition = useCallback(
    (candle: OhlcvCandle | null, closePrice: number | null) => {
      const beacon = liveBeaconRef.current;
      const chart = mainChartRef.current;
      const series = primarySeriesRef.current;
      if (!beacon || !chart || !series || !candle || closePrice === null) {
        if (beacon) beacon.style.opacity = '0';
        return;
      }

      const x = chart.timeScale().timeToCoordinate(candle.time as UTCTimestamp);
      const y = series.priceToCoordinate(closePrice);

      if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
        beacon.style.opacity = '0';
        return;
      }

      const bullish = closePrice >= candle.open;
      beacon.style.opacity = '1';
      beacon.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      beacon.dataset.bullish = bullish ? '1' : '0';
    },
    []
  );

  // Smoothly animate the rightmost candlestick up or down using 60fps rAF interpolation
  const animateToCandle = useCallback(
    (target: OhlcvCandle) => {
      const series = primarySeriesRef.current;
      if (!series) return;

      const prevTarget = activeCandleRef.current;
      const startClose = displayedCloseRef.current ?? prevTarget?.close ?? target.close;

      if (target.close > startClose) {
        setTickDirection('up');
      } else if (target.close < startClose) {
        setTickDirection('down');
      }

      const isNewBar = !prevTarget || target.time > prevTarget.time;
      if (isNewBar && prevTarget) {
        totalBarsRef.current += 1;
      }

      activeCandleRef.current = { ...target };
      setLiveCandle({ ...target });

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      const applyFrame = (closeVal: number) => {
        const frameHigh = Math.max(target.open, target.high, closeVal);
        const frameLow = Math.min(target.open, target.low, closeVal);
        const t = target.time as UTCTimestamp;

        try {
          if (chartType === 'line') {
            (series as ISeriesApi<'Line'>).update({
              time: t,
              value: closeVal,
            });
          } else {
            (series as ISeriesApi<'Candlestick' | 'Bar'>).update({
              time: t,
              open: target.open,
              high: frameHigh,
              low: frameLow,
              close: closeVal,
            });
          }

          if (livePriceLineRef.current) {
            livePriceLineRef.current.applyOptions({
              price: closeVal,
              color: closeVal >= target.open ? '#10B981' : '#EF4444',
            });
          }

          displayedCloseRef.current = closeVal;
          updateBeaconPosition(target, closeVal);
        } catch {
          // Ignore out-of-order updates across chart rebuild boundaries
        }
      };

      if (isNewBar || Math.abs(target.close - startClose) < 1e-12) {
        applyFrame(target.close);
        return;
      }

      const durationMs = 260;
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        const interpClose = startClose + (target.close - startClose) * eased;

        applyFrame(interpClose);

        if (progress < 1) {
          rafIdRef.current = requestAnimationFrame(step);
        } else {
          rafIdRef.current = null;
        }
      };

      rafIdRef.current = requestAnimationFrame(step);
    },
    [chartType, updateBeaconPosition]
  );

  // 1) Apply Binance real-time WebSocket kline updates
  useEffect(() => {
    if (
      engineMode !== 'sync' ||
      !latestCandleEvent ||
      latestCandleEvent.assetId !== selectedAssetId ||
      latestCandleEvent.timeframe !== selectedTimeframe ||
      !primarySeriesRef.current
    ) {
      return;
    }

    const c = latestCandleEvent.candle;
    const prev = activeCandleRef.current;

    if (prev && c.time < prev.time) {
      return;
    }

    // Preserve any fresher intra-bar high/low captured from aggTrade ticks
    const merged: OhlcvCandle =
      prev && c.time === prev.time
        ? {
            time: c.time,
            open: c.open,
            high: Math.max(c.high, prev.high),
            low: Math.min(c.low, prev.low),
            close: c.close,
            volume: Math.max(c.volume, prev.volume),
          }
        : c;

    animateToCandle(merged);

    if (volumeSeriesRef.current && showVolume) {
      try {
        volumeSeriesRef.current.update({
          time: merged.time as UTCTimestamp,
          value: merged.volume,
          color:
            merged.close >= merged.open
              ? 'rgba(16, 185, 129, 0.38)'
              : 'rgba(239, 68, 68, 0.38)',
        });
      } catch {
        // ignore
      }
    }
  }, [
    latestCandleEvent,
    selectedAssetId,
    selectedTimeframe,
    engineMode,
    showVolume,
    animateToCandle,
  ]);

  // 2) Drive real-time forming candle movement from live quote ticks (all providers + aggTrade)
  useEffect(() => {
    if (
      engineMode !== 'sync' ||
      !liveQuote ||
      liveQuote.assetId !== selectedAssetId ||
      liveQuote.price === null ||
      !primarySeriesRef.current ||
      !activeCandleRef.current
    ) {
      return;
    }

    const price = liveQuote.price;
    const cur = activeCandleRef.current;
    const dur = TIMEFRAME_DURATION_SEC[selectedTimeframe] ?? 3600;
    const tickSec = liveQuote.lastUpdatedAt
      ? Math.floor(Date.parse(liveQuote.lastUpdatedAt) / 1000)
      : Math.floor(Date.now() / 1000);
    const bucketTime = Math.floor(tickSec / dur) * dur;

    if (bucketTime > cur.time) {
      const nextCandle: OhlcvCandle = {
        time: bucketTime,
        open: cur.close,
        high: Math.max(cur.close, price),
        low: Math.min(cur.close, price),
        close: price,
        volume: 0,
      };
      animateToCandle(nextCandle);
    } else if (price !== cur.close) {
      const updatedCandle: OhlcvCandle = {
        ...cur,
        high: Math.max(cur.high, price),
        low: Math.min(cur.low, price),
        close: price,
      };
      animateToCandle(updatedCandle);
    }
  }, [
    liveQuote,
    selectedAssetId,
    selectedTimeframe,
    engineMode,
    animateToCandle,
  ]);

  // Render TradingView Lightweight Charts (Synchronized Real Data Mode)
  useEffect(() => {
    if (engineMode !== 'sync' || !mainContainerRef.current) return;
    if (!chartData || chartData.candles.length === 0) return;

    const container = mainContainerRef.current;
    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: '#080808' },
        textColor: '#858585',
        fontFamily: 'JetBrains Mono, monospace',
      },
      grid: {
        vertLines: { color: '#141414' },
        horzLines: { color: '#141414' },
      },
      width: container.clientWidth,
      height,
      crosshair: {
        vertLine: { color: '#FFD400', width: 1, style: 2 },
        horzLine: { color: '#FFD400', width: 1, style: 2 },
      },
      rightPriceScale: {
        borderColor: '#1E1E1E',
        autoScale: true,
        scaleMargins: { top: 0.14, bottom: 0.18 },
      },
      timeScale: {
        borderColor: '#1E1E1E',
        timeVisible: true,
        secondsVisible: selectedTimeframe === '1m' || selectedTimeframe === '5m',
        rightOffset: 6,
        barSpacing: 11,
        minBarSpacing: 4,
        shiftVisibleRangeOnNewBar: true,
      },
    });

    mainChartRef.current = chart;

    const candles = chartData.candles;
    totalBarsRef.current = candles.length;
    const lastCandle = candles[candles.length - 1];
    let primary: ISeriesApi<'Candlestick' | 'Line' | 'Bar'>;

    if (chartType === 'candles') {
      primary = chart.addSeries(CandlestickSeries, {
        upColor: '#10B981',
        downColor: '#EF4444',
        borderUpColor: '#10B981',
        borderDownColor: '#EF4444',
        wickUpColor: '#10B981',
        wickDownColor: '#EF4444',
        priceLineVisible: false,
      });
      primary.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    } else if (chartType === 'bars') {
      primary = chart.addSeries(BarSeries, {
        upColor: '#10B981',
        downColor: '#EF4444',
        priceLineVisible: false,
      });
      primary.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    } else {
      primary = chart.addSeries(LineSeries, {
        color: '#FFD400',
        lineWidth: 2,
        priceLineVisible: false,
      });
      primary.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        }))
      );
    }

    primarySeriesRef.current = primary;

    livePriceLineRef.current = primary.createPriceLine({
      price: lastCandle.close,
      color: lastCandle.close >= lastCandle.open ? '#10B981' : '#EF4444',
      lineWidth: 1,
      lineStyle: 2,
      axisLabelVisible: true,
      title: 'LIVE',
    });

    activeCandleRef.current = { ...lastCandle };
    displayedCloseRef.current = lastCandle.close;
    setLiveCandle({ ...lastCandle });

    if (showVolume && candles.some((c) => c.volume > 0)) {
      const vol = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
      });
      vol.priceScale().applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
      });
      vol.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color:
            c.close >= c.open
              ? 'rgba(16, 185, 129, 0.35)'
              : 'rgba(239, 68, 68, 0.35)',
        }))
      );
      volumeSeriesRef.current = vol;
    } else {
      volumeSeriesRef.current = null;
    }

    if (showEma20 && chartData.series.ema20.length > 0) {
      const ema20 = chart.addSeries(LineSeries, {
        color: '#FFD400',
        lineWidth: 1,
        title: 'EMA20',
      });
      ema20.setData(
        chartData.series.ema20.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      );
    }

    if (showEma50 && chartData.series.ema50.length > 0) {
      const ema50 = chart.addSeries(LineSeries, {
        color: '#38BDF8',
        lineWidth: 1,
        title: 'EMA50',
      });
      ema50.setData(
        chartData.series.ema50.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      );
    }

    if (showSma20 && chartData.series.sma20.length > 0) {
      const sma20 = chart.addSeries(LineSeries, {
        color: '#A78BFA',
        lineWidth: 1,
        title: 'SMA20',
      });
      sma20.setData(
        chartData.series.sma20.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      );
    }

    if (showBollinger && chartData.series.bollinger.length > 0) {
      const bbUpper = chart.addSeries(LineSeries, {
        color: 'rgba(245, 184, 0, 0.55)',
        lineWidth: 1,
        title: 'BB Sup',
      });
      const bbLower = chart.addSeries(LineSeries, {
        color: 'rgba(245, 184, 0, 0.55)',
        lineWidth: 1,
        title: 'BB Inf',
      });
      bbUpper.setData(
        chartData.series.bollinger.map((b) => ({
          time: b.time as UTCTimestamp,
          value: b.upper,
        }))
      );
      bbLower.setData(
        chartData.series.bollinger.map((b) => ({
          time: b.time as UTCTimestamp,
          value: b.lower,
        }))
      );
    }

    // Zoom to recent ~52 candlesticks so vertical moves & wicks are crisp and lively
    const visibleBars = Math.min(candles.length, 52);
    const initialLogicalRange = {
      from: Math.max(0, candles.length - visibleBars),
      to: candles.length + 5,
    };
    chart.timeScale().setVisibleLogicalRange(initialLogicalRange);

    // RSI sub-chart
    let rsiChart: IChartApi | null = null;
    if (showRsi && rsiContainerRef.current && chartData.series.rsi14.length > 0) {
      rsiChart = createChart(rsiContainerRef.current, {
        layout: {
          background: { type: ColorType.Solid, color: '#080808' },
          textColor: '#858585',
          fontFamily: 'JetBrains Mono, monospace',
        },
        grid: {
          vertLines: { color: '#141414' },
          horzLines: { color: '#141414' },
        },
        width: rsiContainerRef.current.clientWidth,
        height: 110,
        rightPriceScale: { borderColor: '#1E1E1E' },
        timeScale: { borderColor: '#1E1E1E', visible: false, rightOffset: 6 },
      });
      const rsiSeries = rsiChart.addSeries(LineSeries, {
        color: '#FFD400',
        lineWidth: 1,
        title: 'RSI(14)',
      });
      rsiSeries.setData(
        chartData.series.rsi14.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      );
      rsiSeries.createPriceLine({
        price: 70,
        color: 'rgba(239,68,68,0.45)',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: '70',
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: 'rgba(16,185,129,0.45)',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: '30',
      });
      rsiChart.timeScale().setVisibleLogicalRange(initialLogicalRange);
    }

    // MACD sub-chart
    let macdChart: IChartApi | null = null;
    if (showMacd && macdContainerRef.current && chartData.series.macd.length > 0) {
      macdChart = createChart(macdContainerRef.current, {
        layout: {
          background: { type: ColorType.Solid, color: '#080808' },
          textColor: '#858585',
          fontFamily: 'JetBrains Mono, monospace',
        },
        grid: {
          vertLines: { color: '#141414' },
          horzLines: { color: '#141414' },
        },
        width: macdContainerRef.current.clientWidth,
        height: 120,
        rightPriceScale: { borderColor: '#1E1E1E' },
        timeScale: {
          borderColor: '#1E1E1E',
          visible: true,
          timeVisible: true,
          rightOffset: 6,
        },
      });
      const hist = macdChart.addSeries(HistogramSeries, { title: 'Hist' });
      hist.setData(
        chartData.series.macd.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.histogram,
          color:
            p.histogram >= 0
              ? 'rgba(16, 185, 129, 0.5)'
              : 'rgba(239, 68, 68, 0.5)',
        }))
      );
      const macdLine = macdChart.addSeries(LineSeries, {
        color: '#FFD400',
        lineWidth: 1,
        title: 'MACD',
      });
      macdLine.setData(
        chartData.series.macd.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.macd,
        }))
      );
      const sigLine = macdChart.addSeries(LineSeries, {
        color: '#38BDF8',
        lineWidth: 1,
        title: 'Signal',
      });
      sigLine.setData(
        chartData.series.macd.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.signal,
        }))
      );
      macdChart.timeScale().setVisibleLogicalRange(initialLogicalRange);
    }

    // Keep beacon & sub-charts aligned on pan/zoom
    const handleRangeChange = (range: { from: number; to: number } | null) => {
      if (range) {
        rsiChart?.timeScale().setVisibleLogicalRange(range);
        macdChart?.timeScale().setVisibleLogicalRange(range);
      }
      updateBeaconPosition(activeCandleRef.current, displayedCloseRef.current);
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);

    // Position live candle beacon after initial chart frame
    requestAnimationFrame(() => {
      updateBeaconPosition(activeCandleRef.current, displayedCloseRef.current);
    });

    const handleResize = () => {
      if (mainContainerRef.current) {
        chart.applyOptions({ width: mainContainerRef.current.clientWidth });
      }
      if (rsiChart && rsiContainerRef.current) {
        rsiChart.applyOptions({ width: rsiContainerRef.current.clientWidth });
      }
      if (macdChart && macdContainerRef.current) {
        macdChart.applyOptions({ width: macdContainerRef.current.clientWidth });
      }
      updateBeaconPosition(activeCandleRef.current, displayedCloseRef.current);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      chart.remove();
      rsiChart?.remove();
      macdChart?.remove();
      mainChartRef.current = null;
      primarySeriesRef.current = null;
      volumeSeriesRef.current = null;
      livePriceLineRef.current = null;
    };
  }, [
    engineMode,
    chartData,
    chartType,
    height,
    selectedTimeframe,
    showEma20,
    showEma50,
    showSma20,
    showBollinger,
    showVolume,
    showRsi,
    showMacd,
    updateBeaconPosition,
  ]);

  // Official TradingView Advanced Real-Time Chart Widget embed
  useEffect(() => {
    if (engineMode !== 'tradingview' || !tvWidgetRef.current || !selectedAsset) {
      return;
    }

    const container = tvWidgetRef.current;
    container.innerHTML = '';

    const widgetWrapper = document.createElement('div');
    widgetWrapper.className = 'tradingview-widget-container__widget';
    widgetWrapper.style.height = '100%';
    widgetWrapper.style.width = '100%';
    container.appendChild(widgetWrapper);

    const script = document.createElement('script');
    script.src =
      'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: selectedAsset.tradingViewSymbol,
      interval: TV_INTERVAL_MAP[selectedTimeframe] ?? '60',
      timezone: 'Europe/Paris',
      theme: 'dark',
      style: chartType === 'line' ? '2' : chartType === 'bars' ? '0' : '1',
      locale: 'fr',
      backgroundColor: '#080808',
      gridColor: '#141414',
      allow_symbol_change: true,
      calendar: false,
      studies: [
        ...(showRsi ? ['STD;RSI'] : []),
        ...(showMacd ? ['STD;MACD'] : []),
        ...(showBollinger ? ['STD;Bollinger_Bands'] : []),
        ...(showEma20 ? ['STD;EMA'] : []),
      ],
      support_host: 'https://www.tradingview.com',
    });

    container.appendChild(script);

    return () => {
      container.innerHTML = '';
    };
  }, [
    engineMode,
    selectedAsset,
    selectedTimeframe,
    chartType,
    showRsi,
    showMacd,
    showBollinger,
    showEma20,
  ]);

  const handleRecenterChart = () => {
    const chart = mainChartRef.current;
    const total = totalBarsRef.current;
    if (!chart || total === 0) return;
    const visibleBars = Math.min(total, 52);
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, total - visibleBars),
      to: total + 5,
    });
    chart.priceScale('right').applyOptions({ autoScale: true });
    updateBeaconPosition(activeCandleRef.current, displayedCloseRef.current);
  };

  const filteredAssets = useMemo(() => {
    const q = assetFilter.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter(
      (a) =>
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.providerSymbol.toLowerCase().includes(q)
    );
  }, [assets, assetFilter]);

  const activeStatus =
    liveQuote?.status ?? chartData?.status ?? 'DATA UNAVAILABLE';
  const decimals = selectedAsset?.decimals ?? 2;
  const isCandleBullish = liveCandle ? liveCandle.close >= liveCandle.open : true;

  return (
    <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
      {/* Chart Top Toolbar */}
      <div className="p-4 border-b border-[#1F1F1F] flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Asset selector + Price + Provenance */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <button
                type="button"
                onClick={() => setAssetDropdownOpen((v) => !v)}
                className="px-3 py-2 bg-[#080808] border border-[#262626] hover:border-[#FFD400] rounded-lg text-sm font-bold text-white flex items-center gap-2 whitespace-nowrap min-h-[40px]"
              >
                <span>{selectedAsset?.symbol ?? selectedAssetId}</span>
                <span className="text-xs font-normal text-[#858585]">▼</span>
              </button>

              {assetDropdownOpen && (
                <div className="absolute left-0 mt-1.5 w-72 bg-[#111111] border border-[#2A2A2A] rounded-lg shadow-2xl z-40 overflow-hidden">
                  <div className="p-2 border-b border-[#1E1E1E] flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-[#858585]" />
                    <input
                      type="text"
                      value={assetFilter}
                      onChange={(e) => setAssetFilter(e.target.value)}
                      placeholder="Filtrer actif..."
                      className="w-full bg-transparent text-xs text-white placeholder-[#858585] outline-none"
                    />
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-[#1A1A1A]">
                    {filteredAssets.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          setSelectedAssetId(a.id);
                          setAssetDropdownOpen(false);
                          setAssetFilter('');
                        }}
                        className={`w-full px-3 py-2 text-left text-xs hover:bg-[#191919] flex items-center justify-between ${
                          a.id === selectedAssetId ? 'bg-[#171717]' : ''
                        }`}
                      >
                        <div>
                          <div className="font-semibold text-white">
                            {a.symbol}
                          </div>
                          <div className="text-[#858585]">{a.name}</div>
                        </div>
                        <span className="text-[11px] text-[#858585]">
                          {getProviderLabel(a.provider)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="font-mono tabular-nums">
              <div className="flex items-center gap-2">
                <span
                  className={`text-lg font-bold transition-colors duration-200 ${
                    tickDirection === 'up'
                      ? 'text-emerald-400'
                      : tickDirection === 'down'
                        ? 'text-red-400'
                        : 'text-white'
                  }`}
                >
                  {liveQuote && liveQuote.price !== null
                    ? formatPrice(liveQuote.price, decimals)
                    : 'DATA UNAVAILABLE'}
                </span>
                {liveQuote && liveQuote.price !== null && tickDirection !== 'flat' && (
                  <span
                    className={`text-xs font-bold ${
                      tickDirection === 'up' ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {tickDirection === 'up' ? '▲' : '▼'}
                  </span>
                )}
              </div>
              <div className="text-xs text-[#858585] flex items-center gap-2">
                <span>
                  {selectedAsset
                    ? `${getProviderLabel(selectedAsset.provider)} (${selectedAsset.providerSymbol})`
                    : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span className={getStatusColorClass(activeStatus)}>
                  {activeStatus}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {formatTimeShort(
                    liveQuote?.lastUpdatedAt ?? chartData?.lastUpdatedAt
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Engine Mode + AI Trigger */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 bg-[#080808] border border-[#242424] rounded-lg">
              <button
                type="button"
                onClick={() => setEngineMode('sync')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  engineMode === 'sync'
                    ? 'bg-[#FFD400] text-[#080808] font-semibold'
                    : 'text-[#858585] hover:text-white'
                }`}
              >
                LENS Sync Chart
              </button>
              <button
                type="button"
                onClick={() => setEngineMode('tradingview')}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  engineMode === 'tradingview'
                    ? 'bg-[#FFD400] text-[#080808] font-semibold'
                    : 'text-[#858585] hover:text-white'
                }`}
              >
                TradingView Widget
              </button>
            </div>

            {onRunAiAnalysis && (
              <button
                type="button"
                disabled={analyzing}
                onClick={() => onRunAiAnalysis(selectedAssetId, selectedTimeframe)}
                className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-60 text-[#080808] font-semibold text-xs rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap min-h-[38px]"
              >
                <BrainCircuit className="w-4 h-4" />
                <span>{analyzing ? 'Analyse IA...' : 'Analyser avec LENS AI'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Second Row: Timeframes + Chart Type + Indicators */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1A1A1A]">
          {/* Timeframes */}
          <div className="flex flex-wrap items-center gap-1">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setSelectedTimeframe(tf)}
                className={`px-2.5 py-1.5 rounded text-xs font-mono transition-colors whitespace-nowrap ${
                  selectedTimeframe === tf
                    ? 'bg-[#FFD400] text-[#080808] font-semibold'
                    : 'bg-[#080808] text-[#858585] hover:text-white border border-[#1E1E1E]'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Chart Style + Indicators */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['candles', 'Chandeliers'],
                ['line', 'Ligne'],
                ['bars', 'Barres'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setChartType(id)}
                className={`px-2.5 py-1.5 rounded text-xs transition-colors whitespace-nowrap ${
                  chartType === id
                    ? 'bg-[#242424] text-white font-medium'
                    : 'text-[#858585] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}

            <span className="text-[#2A2A2A] mx-1">|</span>

            {[
              { label: 'EMA20', active: showEma20, toggle: () => setShowEma20((v) => !v) },
              { label: 'EMA50', active: showEma50, toggle: () => setShowEma50((v) => !v) },
              { label: 'SMA20', active: showSma20, toggle: () => setShowSma20((v) => !v) },
              { label: 'BB', active: showBollinger, toggle: () => setShowBollinger((v) => !v) },
              { label: 'Vol', active: showVolume, toggle: () => setShowVolume((v) => !v) },
              { label: 'RSI', active: showRsi, toggle: () => setShowRsi((v) => !v) },
              { label: 'MACD', active: showMacd, toggle: () => setShowMacd((v) => !v) },
            ].map((ind) => (
              <button
                key={ind.label}
                type="button"
                onClick={ind.toggle}
                className={`px-2 py-1 rounded text-xs font-mono transition-colors whitespace-nowrap ${
                  ind.active
                    ? 'bg-[#FFD400]/15 text-[#FFD400] border border-[#FFD400]/40'
                    : 'text-[#858585] hover:text-white border border-transparent'
                }`}
              >
                {ind.label}
              </button>
            ))}

            {engineMode === 'sync' && (
              <button
                type="button"
                title="Recentrer sur les bougies actives"
                aria-label="Recentrer sur les bougies actives"
                onClick={handleRecenterChart}
                className="p-1.5 text-[#858585] hover:text-[#FFD400] rounded"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              aria-label="Recharger le graphique"
              onClick={() => void fetchChartData(selectedAssetId, selectedTimeframe)}
              className="p-1.5 text-[#858585] hover:text-white rounded"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Chart Canvas Area */}
      {engineMode === 'tradingview' ? (
        <div
          ref={tvWidgetRef}
          style={{ height: `${height + (showRsi ? 110 : 0)}px` }}
          className="w-full bg-[#080808]"
        />
      ) : (
        <div className="bg-[#080808] relative">
          {loading && !chartData && (
            <div
              style={{ height: `${height}px` }}
              className="flex items-center justify-center text-sm text-[#858585]"
            >
              Chargement des bougies réelles ({selectedAsset?.symbol})...
            </div>
          )}

          {!loading && (!chartData || chartData.candles.length === 0) && (
            <div
              style={{ height: `${height}px` }}
              className="flex flex-col items-center justify-center p-6 text-center gap-3"
            >
              <AlertTriangle className="w-8 h-8 text-[#FFD400]" />
              <div className="text-base font-semibold text-white">
                {chartData?.status ?? 'DATA UNAVAILABLE'}
              </div>
              <p className="text-xs text-[#858585] max-w-md leading-relaxed">
                {chartData?.errorReason ??
                  'Les données historiques de cet actif sont actuellement indisponibles. Aucune donnée fictive n’est générée.'}
              </p>
              {chartData?.requiresConfig && (
                <div className="text-xs text-[#FFD400] bg-[#141414] border border-[#262626] rounded-lg px-4 py-2.5 max-w-md">
                  Flux momentanément indisponible. Vous pouvez basculer sur
                  l’onglet <span className="font-semibold">TradingView Widget</span>.
                </div>
              )}
            </div>
          )}

          {chartData && chartData.candles.length > 0 && (
            <div>
              <div className="relative w-full">
                {/* Live Forming Candle OHLC Overlay */}
                {liveCandle && (
                  <div className="pointer-events-none absolute top-2.5 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 bg-[#080808]/80 backdrop-blur-sm border border-[#1E1E1E] rounded px-2.5 py-1 text-[11px] font-mono tabular-nums">
                    <span className="flex items-center gap-1.5 font-semibold text-white">
                      <span
                        className={`w-2 h-2 rounded-full animate-pulse ${
                          isCandleBullish ? 'bg-emerald-400' : 'bg-red-400'
                        }`}
                      />
                      <span>{selectedAsset?.symbol}</span>
                      <span className="text-[#858585]">{selectedTimeframe}</span>
                    </span>
                    <span className="text-[#858585]">
                      O <span className="text-white">{formatPrice(liveCandle.open, decimals)}</span>
                    </span>
                    <span className="text-[#858585]">
                      H <span className="text-emerald-400">{formatPrice(liveCandle.high, decimals)}</span>
                    </span>
                    <span className="text-[#858585]">
                      B <span className="text-red-400">{formatPrice(liveCandle.low, decimals)}</span>
                    </span>
                    <span className="text-[#858585]">
                      C{' '}
                      <span className={isCandleBullish ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                        {formatPrice(liveCandle.close, decimals)}
                      </span>
                    </span>
                  </div>
                )}

                {/* Chart Canvas */}
                <div ref={mainContainerRef} className="w-full" />

                {/* Glowing Animated Beacon on the Live Forming Candle */}
                <div
                  ref={liveBeaconRef}
                  style={{ opacity: 0 }}
                  className="pointer-events-none absolute top-0 left-0 z-10 -ml-2 -mt-2 w-4 h-4 flex items-center justify-center transition-opacity duration-200 group"
                >
                  <span
                    className={`absolute inset-0 rounded-full animate-ping opacity-60 ${
                      isCandleBullish ? 'bg-emerald-400' : 'bg-red-400'
                    }`}
                  />
                  <span
                    className={`relative w-2 h-2 rounded-full ring-2 ring-[#080808] ${
                      isCandleBullish ? 'bg-emerald-400' : 'bg-red-400'
                    }`}
                  />
                </div>
              </div>

              {showRsi && (
                <div className="border-t border-[#181818]">
                  <div className="px-3 py-1 text-[11px] font-mono text-[#858585] flex items-center justify-between">
                    <span>RSI (14)</span>
                    <span className="text-white tabular-nums">
                      {chartData.indicators.rsi14 !== null
                        ? chartData.indicators.rsi14.toFixed(2)
                        : '—'}
                    </span>
                  </div>
                  <div ref={rsiContainerRef} className="w-full" />
                </div>
              )}
              {showMacd && (
                <div className="border-t border-[#181818]">
                  <div className="px-3 py-1 text-[11px] font-mono text-[#858585] flex items-center justify-between">
                    <span>MACD (12, 26, 9)</span>
                    <span className="text-white tabular-nums">
                      {chartData.indicators.macd
                        ? `${chartData.indicators.macd.macd.toFixed(4)} / Sig ${chartData.indicators.macd.signal.toFixed(4)}`
                        : '—'}
                    </span>
                  </div>
                  <div ref={macdContainerRef} className="w-full" />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
