import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AiAnalysisResult,
  AppNotification,
  AssetDefinition,
  DeepAnalysisStepId,
  DeepAnalysisStepStatus,
  DemoPosition,
  MarketQuote,
  Mt5OrderType,
  OhlcvCandle,
  PendingMt5Order,
  PriceAlert,
  SmartAlertCategory,
  SmartAlertRule,
  SystemHealthResponse,
  Timeframe,
  UserSettings,
  WatchdogStatus,
  WatchtowerEvent,
  WatchtowerOptionsConfig,
  WatchtowerRule,
  WatchtowerSystemStatus,
} from '../types/market.ts';
import { NavPageId } from '../utils/format.ts';
import {
  initBellUnlockListeners,
  playNotificationBell,
  playSignalBell,
} from '../utils/sound.ts';

interface LiveCandleEvent {
  assetId: string;
  provider: 'binance' | 'twelvedata' | 'yahoo';
  timeframe: Timeframe;
  candle: OhlcvCandle;
  lastUpdatedAt: string;
}

export type TransportMode = 'connecting' | 'ws' | 'http';

interface LensContextValue {
  activePage: NavPageId;
  setActivePage: (page: NavPageId) => void;
  selectedAssetId: string;
  setSelectedAssetId: (assetId: string) => void;
  selectedTimeframe: Timeframe;
  setSelectedTimeframe: (tf: Timeframe) => void;
  focusedAnalysisId: string | null;
  setFocusedAnalysisId: (id: string | null) => void;
  openAnalysisInAnalyzer: (
    assetId: string,
    timeframe?: Timeframe,
    analysisId?: string
  ) => void;
  assets: AssetDefinition[];
  quotes: MarketQuote[];
  quotesMap: Record<string, MarketQuote>;
  health: SystemHealthResponse | null;
  watchdog: WatchdogStatus | null;
  wsConnected: boolean;
  transportMode: TransportMode;
  latestCandleEvent: LiveCandleEvent | null;
  watchlist: string[];
  analyses: AiAnalysisResult[];
  demoPositions: DemoPosition[];
  pendingOrders: PendingMt5Order[];
  demoCashBalance: number;
  alerts: PriceAlert[];
  smartAlertRules: SmartAlertRule[];
  notifications: AppNotification[];
  arrivalToasts: AppNotification[];
  dismissArrivalToast: (id: string) => void;
  settings: UserSettings;
  toggleWatchdog: (active: boolean) => Promise<void>;
  triggerWatchdogScan: (assetId?: string) => Promise<void>;
  unreadCount: number;
  loadingInitial: boolean;
  refreshMarkets: () => Promise<void>;
  toggleWatchlist: (assetId: string) => Promise<void>;
  runAiAnalysis: (
    assetId: string,
    timeframe: Timeframe
  ) => Promise<AiAnalysisResult>;
  runDeepAnalysis: (
    assetId: string,
    timeframe: Timeframe,
    onStep: (
      stepId: DeepAnalysisStepId,
      status: DeepAnalysisStepStatus,
      detail: string
    ) => void
  ) => Promise<AiAnalysisResult>;
  askLens: (params: {
    question: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    analysis: AiAnalysisResult;
  }) => Promise<string>;
  runAiScan: (
    assetIds: string[],
    timeframe: Timeframe
  ) => Promise<{
    results: AiAnalysisResult[];
    errors: Array<{ assetId: string; error: string }>;
  }>;
  updateSignalStatus: (
    id: string,
    status: AiAnalysisResult['status']
  ) => Promise<void>;
  openDemoPosition: (params: {
    assetId: string;
    orderType?: Mt5OrderType;
    side?: 'LONG' | 'SHORT';
    lots: number;
    triggerPrice?: number | null;
    stopLoss?: number | null;
    takeProfit?: number | null;
    comment?: string;
    signalId?: string;
  }) => Promise<void>;
  modifyDemoPosition: (
    id: string,
    stopLoss: number | null,
    takeProfit: number | null
  ) => Promise<void>;
  cancelPendingOrder: (id: string) => Promise<void>;
  closeDemoPosition: (id: string) => Promise<void>;
  resetDemoAccount: () => Promise<void>;
  createAlert: (params: {
    assetId: string;
    condition: 'ABOVE' | 'BELOW';
    targetPrice: number;
  }) => Promise<void>;
  deleteAlert: (id: string) => Promise<void>;
  createSmartAlertRule: (params: {
    assetId: string;
    timeframe: Timeframe;
    categories: SmartAlertCategory[];
    sensitivity: 'NORMAL' | 'HIGH';
  }) => Promise<AppNotification[]>;
  updateSmartAlertRule: (
    id: string,
    partial: Partial<
      Pick<SmartAlertRule, 'active' | 'timeframe' | 'categories' | 'sensitivity'>
    >
  ) => Promise<void>;
  deleteSmartAlertRule: (id: string) => Promise<void>;
  scanSmartAlerts: (ruleId?: string) => Promise<AppNotification[]>;
  // Watchtower & Web Push
  watchtowerRules: WatchtowerRule[];
  watchtowerEvents: WatchtowerEvent[];
  watchtowerStatus: WatchtowerSystemStatus | null;
  webPushSupported: boolean;
  webPushEnabled: boolean;
  webPushBusy: boolean;
  refreshWatchtower: () => Promise<void>;
  createWatchtowerRule: (params: {
    assetId: string;
    timeframe: Timeframe;
    active?: boolean;
    options: WatchtowerOptionsConfig;
  }) => Promise<WatchtowerEvent[]>;
  updateWatchtowerRule: (
    id: string,
    partial: Partial<{
      active: boolean;
      timeframe: Timeframe;
      options: WatchtowerOptionsConfig;
    }>
  ) => Promise<void>;
  deleteWatchtowerRule: (id: string) => Promise<void>;
  scanWatchtower: (ruleId?: string, force?: boolean) => Promise<WatchtowerEvent[]>;
  enableWebPush: () => Promise<boolean>;
  disableWebPush: () => Promise<void>;
  testWebPush: () => Promise<{ sent: number; failed: number }>;
  markAllNotificationsRead: () => Promise<void>;
  clearNotifications: () => Promise<void>;
  updateSettings: (partial: Partial<UserSettings>) => Promise<void>;
}

const DEFAULT_SETTINGS: UserSettings = {
  displayName: 'Franck M.',
  email: 'franckmby326@gmail.com',
  role: 'Analyste Quantitatif',
  defaultTimeframe: '1h',
  autoRefreshIntervalSec: 30,
  demoBalanceInitial: 100000,
  notificationsEnabled: true,
  signalMinConfidence: 60,
  preferredChartEngine: 'sync',
};

const LensContext = createContext<LensContextValue | null>(null);

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export const LensProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [selectedAssetId, setSelectedAssetId] = useState<string>('BTC/USD');
  const [selectedTimeframe, setSelectedTimeframe] = useState<Timeframe>('1h');
  const [focusedAnalysisId, setFocusedAnalysisId] = useState<string | null>(null);

  const [assets, setAssets] = useState<AssetDefinition[]>([]);
  const [quotesMap, setQuotesMap] = useState<Record<string, MarketQuote>>({});
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [watchdog, setWatchdog] = useState<WatchdogStatus | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [transportMode, setTransportMode] = useState<TransportMode>('connecting');
  const [latestCandleEvent, setLatestCandleEvent] =
    useState<LiveCandleEvent | null>(null);

  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [analyses, setAnalyses] = useState<AiAnalysisResult[]>([]);
  const [demoPositions, setDemoPositions] = useState<DemoPosition[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingMt5Order[]>([]);
  const [demoCashBalance, setDemoCashBalance] = useState<number>(100000);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [smartAlertRules, setSmartAlertRules] = useState<SmartAlertRule[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [arrivalToasts, setArrivalToasts] = useState<AppNotification[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(true);

  const [watchtowerRules, setWatchtowerRules] = useState<WatchtowerRule[]>([]);
  const [watchtowerEvents, setWatchtowerEvents] = useState<WatchtowerEvent[]>([]);
  const [watchtowerStatus, setWatchtowerStatus] =
    useState<WatchtowerSystemStatus | null>(null);

  const [webPushSupported, setWebPushSupported] = useState<boolean>(false);
  const [webPushEnabled, setWebPushEnabled] = useState<boolean>(false);
  const [webPushBusy, setWebPushBusy] = useState<boolean>(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const wsEverOpenedRef = useRef<boolean>(false);
  const wsFailCountRef = useRef<number>(0);
  const arrivalTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    return initBellUnlockListeners();
  }, []);

  // Check existing Service Worker / Web Push subscription status
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      setWebPushSupported(false);
      return;
    }

    setWebPushSupported(true);
    navigator.serviceWorker
      .getRegistration('/sw.js')
      .then((reg) => {
        if (!reg) return;
        return reg.pushManager.getSubscription();
      })
      .then((sub) => {
        if (sub && Notification.permission === 'granted') {
          setWebPushEnabled(true);
        }
      })
      .catch(() => {
        // Ignore SW check issues in unsupported private browsing modes
      });
  }, []);

  const dismissArrivalToast = useCallback((id: string) => {
    setArrivalToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const openAnalysisInAnalyzer = useCallback(
    (assetId: string, timeframe?: Timeframe, analysisId?: string) => {
      setSelectedAssetId(assetId);
      if (timeframe) {
        setSelectedTimeframe(timeframe);
      }
      setFocusedAnalysisId(analysisId ?? null);
      setActivePage('ai-analyzer');
    },
    []
  );

  const applyStatePayload = useCallback(
    (s: {
      watchlist?: string[];
      analyses?: AiAnalysisResult[];
      demoPositions?: DemoPosition[];
      pendingOrders?: PendingMt5Order[];
      demoCashBalance?: number;
      alerts?: PriceAlert[];
      smartAlertRules?: SmartAlertRule[];
      watchtowerRules?: WatchtowerRule[];
      watchtowerEvents?: WatchtowerEvent[];
      watchtowerStatus?: WatchtowerSystemStatus;
      notifications?: AppNotification[];
      settings?: UserSettings;
      watchdog?: WatchdogStatus;
    }) => {
      if (s.watchlist) setWatchlist(s.watchlist);
      if (s.analyses) setAnalyses(s.analyses);
      if (s.demoPositions) setDemoPositions(s.demoPositions);
      if (s.pendingOrders) setPendingOrders(s.pendingOrders);
      if (typeof s.demoCashBalance === 'number') {
        setDemoCashBalance(s.demoCashBalance);
      }
      if (s.alerts) setAlerts(s.alerts);
      if (s.smartAlertRules) setSmartAlertRules(s.smartAlertRules);
      if (s.watchtowerRules) setWatchtowerRules(s.watchtowerRules);
      if (s.watchtowerEvents) setWatchtowerEvents(s.watchtowerEvents);
      if (s.watchtowerStatus) setWatchtowerStatus(s.watchtowerStatus);
      if (s.notifications) setNotifications(s.notifications);
      if (s.watchdog) setWatchdog(s.watchdog);
      if (s.settings) {
        setSettings(s.settings);
      }
    },
    []
  );

  const loadInitialData = useCallback(async () => {
    try {
      const [assetsRes, quotesRes, stateRes] = await Promise.all([
        fetch('/api/markets/assets'),
        fetch('/api/markets/quotes'),
        fetch('/api/state'),
      ]);

      if (assetsRes.ok) {
        const d = (await assetsRes.json()) as { assets: AssetDefinition[] };
        setAssets(d.assets);
      }

      if (quotesRes.ok) {
        const d = (await quotesRes.json()) as {
          quotes: MarketQuote[];
          health: SystemHealthResponse;
        };
        const map: Record<string, MarketQuote> = {};
        for (const q of d.quotes) map[q.assetId] = q;
        setQuotesMap(map);
        setHealth(d.health);
        if (d.health?.runtimeMode === 'vercel-serverless') {
          setTransportMode('http');
        }
      }

      if (stateRes.ok) {
        const s = (await stateRes.json()) as {
          watchlist: string[];
          analyses: AiAnalysisResult[];
          demoPositions: DemoPosition[];
          pendingOrders?: PendingMt5Order[];
          demoCashBalance: number;
          alerts: PriceAlert[];
          smartAlertRules?: SmartAlertRule[];
          watchtowerRules?: WatchtowerRule[];
          watchtowerEvents?: WatchtowerEvent[];
          watchtowerStatus?: WatchtowerSystemStatus;
          notifications: AppNotification[];
          settings: UserSettings;
          watchdog?: WatchdogStatus;
        };
        applyStatePayload(s);
        if (s.settings?.defaultTimeframe) {
          setSelectedTimeframe(s.settings.defaultTimeframe);
        }
      }
    } finally {
      setLoadingInitial(false);
    }
  }, [applyStatePayload]);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  // Proactive arrival AI notifications (once per session arrival)
  useEffect(() => {
    if (loadingInitial || arrivalTriggeredRef.current) return;
    arrivalTriggeredRef.current = true;

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/ai/arrival-insights', {
          method: 'POST',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          created?: AppNotification[];
          notifications?: AppNotification[];
        };
        if (data.notifications) {
          setNotifications(data.notifications);
        }
        const toShow =
          data.created && data.created.length > 0
            ? data.created
            : (data.notifications ?? []).filter((n) => !n.read).slice(0, 2);
        if (toShow.length > 0) {
          setArrivalToasts(toShow.slice(0, 2));
          playNotificationBell(toShow[0]);
        }
      } catch {
        // silent fallback if offline
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [loadingInitial]);

  const handleServerEvent = useCallback(
    (msg: { type: string; payload: unknown }) => {
      if (msg.type === 'init') {
        const payload = msg.payload as {
          quotes: MarketQuote[];
          health: SystemHealthResponse;
          watchdog?: WatchdogStatus;
          watchtowerStatus?: WatchtowerSystemStatus;
        };
        setQuotesMap((prev) => {
          const next = { ...prev };
          for (const q of payload.quotes) {
            const existing = prev[q.assetId];
            if (
              existing &&
              existing.provider === 'binance' &&
              existing.price !== null &&
              existing.lastUpdatedAt &&
              q.lastUpdatedAt &&
              Date.parse(existing.lastUpdatedAt) > Date.parse(q.lastUpdatedAt)
            ) {
              continue;
            }
            next[q.assetId] = q;
          }
          return next;
        });
        setHealth(payload.health);
        if (payload.watchdog) setWatchdog(payload.watchdog);
        if (payload.watchtowerStatus) {
          setWatchtowerStatus(payload.watchtowerStatus);
        }
      } else if (msg.type === 'quotes:batch') {
        const payload = msg.payload as {
          quotes: MarketQuote[];
          health: SystemHealthResponse;
        };
        setQuotesMap((prev) => {
          const next = { ...prev };
          for (const q of payload.quotes) {
            const existing = prev[q.assetId];
            if (
              existing &&
              existing.provider === 'binance' &&
              existing.price !== null &&
              existing.lastUpdatedAt &&
              q.lastUpdatedAt &&
              Date.parse(existing.lastUpdatedAt) > Date.parse(q.lastUpdatedAt)
            ) {
              continue;
            }
            next[q.assetId] = q;
          }
          return next;
        });
        if (payload.health) setHealth(payload.health);
      } else if (msg.type === 'quote:update') {
        const q = msg.payload as MarketQuote;
        setQuotesMap((prev) => ({ ...prev, [q.assetId]: q }));
      } else if (msg.type === 'candle:update') {
        setLatestCandleEvent(msg.payload as LiveCandleEvent);
      } else if (msg.type === 'health:update') {
        setHealth(msg.payload as SystemHealthResponse);
      } else if (msg.type === 'watchdog:status') {
        setWatchdog(msg.payload as WatchdogStatus);
      } else if (msg.type === 'signal:new') {
        const sig = msg.payload as AiAnalysisResult;
        setAnalyses((prev) => {
          if (prev.some((s) => s.id === sig.id)) return prev;
          return [sig, ...prev].slice(0, 100);
        });
        playSignalBell(sig.signal);
      } else if (msg.type === 'signal:updated') {
        const updated = msg.payload as AiAnalysisResult;
        setAnalyses((prev) =>
          prev.map((s) => (s.id === updated.id ? updated : s))
        );
      } else if (msg.type === 'smart-rules:update') {
        setSmartAlertRules(msg.payload as SmartAlertRule[]);
      } else if (msg.type === 'watchtower:rules') {
        const p = msg.payload as {
          rules: WatchtowerRule[];
          status: WatchtowerSystemStatus;
        };
        if (p.rules) setWatchtowerRules(p.rules);
        if (p.status) setWatchtowerStatus(p.status);
      } else if (msg.type === 'watchtower:event') {
        const p = msg.payload as {
          event: WatchtowerEvent;
          rules?: WatchtowerRule[];
          status?: WatchtowerSystemStatus;
        };
        if (p.event) {
          setWatchtowerEvents((prev) => {
            if (prev.some((e) => e.id === p.event.id)) return prev;
            return [p.event, ...prev].slice(0, 200);
          });
        }
        if (p.rules) setWatchtowerRules(p.rules);
        if (p.status) setWatchtowerStatus(p.status);
      } else if (msg.type === 'demo:update') {
        const d = msg.payload as {
          demoPositions: DemoPosition[];
          pendingOrders: PendingMt5Order[];
          demoCashBalance: number;
        };
        setDemoPositions(d.demoPositions);
        setPendingOrders(d.pendingOrders);
        setDemoCashBalance(d.demoCashBalance);
      } else if (msg.type === 'notification:new') {
        const notif = msg.payload as AppNotification;
        setNotifications((prev) => {
          if (prev.some((n) => n.id === notif.id)) return prev;
          return [notif, ...prev].slice(0, 100);
        });
        setArrivalToasts((prev) => {
          if (prev.some((n) => n.id === notif.id)) return prev;
          return [notif, ...prev].slice(0, 3);
        });
        playNotificationBell(notif);
      }
    },
    []
  );

  // Real-time WebSocket connection to LENS AI backend (switches immediately to SSE + Direct Stream on Vercel)
  useEffect(() => {
    if (health?.runtimeMode === 'vercel-serverless') {
      setTransportMode('http');
      return;
    }

    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        wsEverOpenedRef.current = true;
        wsFailCountRef.current = 0;
        setWsConnected(true);
        setTransportMode('ws');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            payload: unknown;
          };
          handleServerEvent(msg);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setWsConnected(false);
        wsFailCountRef.current += 1;

        // On Vercel Serverless, /ws fails immediately on first attempt -> switch right away to SSE + Direct WS
        if (!wsEverOpenedRef.current && wsFailCountRef.current >= 1) {
          setTransportMode('http');
          return;
        }

        reconnectTimerRef.current = window.setTimeout(connect, 2500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, [handleServerEvent, health?.runtimeMode]);

  // Serverless Real-Time Mode: SSE (/api/stream) + Direct Binance Public WebSocket + Fast Sync
  useEffect(() => {
    if (transportMode !== 'http') return;

    let unmounted = false;
    let eventSource: EventSource | null = null;
    let binanceWs: WebSocket | null = null;
    let binanceEndpointIdx = 0;
    let lastTradeUpdateMs = 0;

    const BINANCE_TF_MAP: Record<Timeframe, string> = {
      '1m': '1m',
      '5m': '5m',
      '15m': '15m',
      '30m': '30m',
      '1h': '1h',
      '4h': '4h',
      '1D': '1d',
      '1W': '1w',
    };

    const BINANCE_WS_ENDPOINTS = [
      'wss://data-stream.binance.vision/stream',
      'wss://stream.binance.com:9443/stream',
    ];

    const openSse = () => {
      if (unmounted || document.visibilityState !== 'visible') return;
      if (eventSource) return;
      try {
        const es = new EventSource('/api/stream');
        eventSource = es;
        es.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data as string) as {
              type: string;
              payload: unknown;
            };
            handleServerEvent(msg);
          } catch {
            // ignore
          }
        };
        es.onerror = () => {
          // Allow native EventSource retry, or reopen cleanly if closed
          if (es.readyState === EventSource.CLOSED) {
            eventSource = null;
            if (!unmounted && document.visibilityState === 'visible') {
              window.setTimeout(openSse, 2000);
            }
          }
        };
      } catch {
        // fallback polling continues cleanly
      }
    };

    const openDirectBinanceStream = () => {
      if (unmounted || document.visibilityState !== 'visible') return;
      const cryptoAssets = assets.filter((a) => a.provider === 'binance');
      if (cryptoAssets.length === 0) return;

      const streams = cryptoAssets.map(
        (a) => `${a.providerSymbol.toLowerCase()}@ticker`
      );
      const activeAsset = assets.find((a) => a.id === selectedAssetId);
      if (activeAsset && activeAsset.provider === 'binance') {
        const sym = activeAsset.providerSymbol.toLowerCase();
        const tf = BINANCE_TF_MAP[selectedTimeframe] ?? '1h';
        streams.push(`${sym}@kline_${tf}`);
        streams.push(`${sym}@aggTrade`);
      }

      const base =
        BINANCE_WS_ENDPOINTS[binanceEndpointIdx % BINANCE_WS_ENDPOINTS.length];
      try {
        const ws = new WebSocket(`${base}?streams=${streams.join('/')}`);
        binanceWs = ws;

        ws.onmessage = (ev) => {
          try {
            const parsed = JSON.parse(ev.data as string) as {
              data?: Record<string, unknown>;
            };
            const payload = parsed.data ?? (parsed as Record<string, unknown>);
            const evType = payload.e as string | undefined;

            if (evType === '24hrTicker') {
              const sym = String(payload.s ?? '').toUpperCase();
              const assetDef = cryptoAssets.find(
                (a) => a.providerSymbol.toUpperCase() === sym
              );
              const price = Number.parseFloat(String(payload.c ?? ''));
              const open = Number.parseFloat(String(payload.o ?? ''));
              const high = Number.parseFloat(String(payload.h ?? ''));
              const low = Number.parseFloat(String(payload.l ?? ''));
              const volume = Number.parseFloat(String(payload.v ?? ''));
              if (!assetDef || !Number.isFinite(price)) return;

              const change = Number.isFinite(open) ? price - open : null;
              const changePercent =
                change !== null && open > 0 ? (change / open) * 100 : null;
              const nowIso = new Date().toISOString();

              setQuotesMap((prev) => ({
                ...prev,
                [assetDef.id]: {
                  assetId: assetDef.id,
                  symbol: assetDef.symbol,
                  name: assetDef.name,
                  category: assetDef.category,
                  provider: 'binance',
                  providerSymbol: assetDef.providerSymbol,
                  price,
                  change,
                  changePercent,
                  high24h: Number.isFinite(high) ? high : null,
                  low24h: Number.isFinite(low) ? low : null,
                  volume24h: Number.isFinite(volume) ? volume : null,
                  status: 'LIVE DATA',
                  marketState: 'OPEN',
                  lastUpdatedAt: nowIso,
                },
              }));
            } else if (evType === 'aggTrade') {
              const now = Date.now();
              if (now - lastTradeUpdateMs < 150) return;
              lastTradeUpdateMs = now;
              const sym = String(payload.s ?? '').toUpperCase();
              const assetDef = cryptoAssets.find(
                (a) => a.providerSymbol.toUpperCase() === sym
              );
              const price = Number.parseFloat(String(payload.p ?? ''));
              if (!assetDef || !Number.isFinite(price)) return;

              const nowIso = new Date().toISOString();
              setQuotesMap((prev) => {
                const cur = prev[assetDef.id];
                if (!cur || cur.price === price) return prev;
                const openRef =
                  cur.price !== null && cur.change !== null
                    ? cur.price - cur.change
                    : null;
                const change = openRef !== null ? price - openRef : cur.change;
                const changePercent =
                  openRef !== null && openRef > 0 && change !== null
                    ? (change / openRef) * 100
                    : cur.changePercent;
                return {
                  ...prev,
                  [assetDef.id]: {
                    ...cur,
                    price,
                    change,
                    changePercent,
                    status: 'LIVE DATA',
                    lastUpdatedAt: nowIso,
                  },
                };
              });
            } else if (evType === 'kline' && payload.k) {
              const k = payload.k as Record<string, unknown>;
              const sym = String(payload.s ?? k.s ?? '').toUpperCase();
              const assetDef = cryptoAssets.find(
                (a) => a.providerSymbol.toUpperCase() === sym
              );
              if (!assetDef) return;
              const candle: OhlcvCandle = {
                time: Math.floor(Number(k.t) / 1000),
                open: Number.parseFloat(String(k.o)),
                high: Number.parseFloat(String(k.h)),
                low: Number.parseFloat(String(k.l)),
                close: Number.parseFloat(String(k.c)),
                volume: Number.parseFloat(String(k.v)),
              };
              if (!Number.isFinite(candle.close)) return;
              setLatestCandleEvent({
                assetId: assetDef.id,
                provider: 'binance',
                timeframe: selectedTimeframe,
                candle,
                lastUpdatedAt: new Date().toISOString(),
              });
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          binanceEndpointIdx += 1;
          ws.close();
        };
      } catch {
        // browser blocked direct WS; SSE + fast polling still keeps quotes updating
      }
    };

    const pollQuotes = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/markets/quotes?fast=1');
        if (res.ok) {
          const d = (await res.json()) as {
            quotes: MarketQuote[];
            health: SystemHealthResponse;
          };
          handleServerEvent({ type: 'quotes:batch', payload: d });
        }
      } catch {
        // ignore transient network errors
      }
    };

    const pollStateAndWatchtower = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const [stateRes, wtRes] = await Promise.all([
          fetch('/api/state'),
          fetch('/api/watchtower'),
        ]);
        if (stateRes.ok) {
          const s = (await stateRes.json()) as Parameters<
            typeof applyStatePayload
          >[0];
          applyStatePayload(s);
        }
        if (wtRes.ok) {
          const wt = (await wtRes.json()) as {
            rules: WatchtowerRule[];
            events: WatchtowerEvent[];
            status: WatchtowerSystemStatus;
          };
          if (wt.rules) setWatchtowerRules(wt.rules);
          if (wt.events) setWatchtowerEvents(wt.events);
          if (wt.status) setWatchtowerStatus(wt.status);
        }
      } catch {
        // ignore transient network errors
      }
    };

    openSse();
    openDirectBinanceStream();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        openSse();
        if (!binanceWs || binanceWs.readyState > WebSocket.OPEN) {
          openDirectBinanceStream();
        }
        void pollQuotes();
      } else {
        eventSource?.close();
        eventSource = null;
        binanceWs?.close();
        binanceWs = null;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const quoteTimer = window.setInterval(() => {
      void pollQuotes();
    }, 4500);

    const stateTimer = window.setInterval(() => {
      void pollStateAndWatchtower();
    }, 12000);

    return () => {
      unmounted = true;
      document.removeEventListener('visibilitychange', onVisibility);
      eventSource?.close();
      binanceWs?.close();
      clearInterval(quoteTimer);
      clearInterval(stateTimer);
    };
  }, [
    transportMode,
    assets,
    selectedAssetId,
    selectedTimeframe,
    applyStatePayload,
    handleServerEvent,
  ]);

  const quotes = useMemo(() => {
    if (assets.length === 0) return Object.values(quotesMap);
    return assets
      .map((a) => quotesMap[a.id])
      .filter((q): q is MarketQuote => Boolean(q));
  }, [assets, quotesMap]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const refreshMarkets = useCallback(async () => {
    const res = await fetch('/api/markets/refresh', { method: 'POST' });
    if (res.ok) {
      const d = (await res.json()) as {
        quotes: MarketQuote[];
        health: SystemHealthResponse;
      };
      const map: Record<string, MarketQuote> = {};
      for (const q of d.quotes) map[q.assetId] = q;
      setQuotesMap(map);
      setHealth(d.health);
    }
  }, []);

  const toggleWatchlist = useCallback(async (assetId: string) => {
    const res = await fetch('/api/watchlist/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId }),
    });
    if (res.ok) {
      const d = (await res.json()) as { watchlist: string[] };
      setWatchlist(d.watchlist);
    }
  }, []);

  const runAiAnalysis = useCallback(
    async (assetId: string, timeframe: Timeframe) => {
      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId, timeframe }),
      });
      const data = (await res.json()) as {
        analysis?: AiAnalysisResult;
        analyses?: AiAnalysisResult[];
        error?: string;
      };
      if (!res.ok || !data.analysis) {
        throw new Error(data.error ?? "Échec de l'analyse LENS AI.");
      }
      if (data.analyses) setAnalyses(data.analyses);
      return data.analysis;
    },
    []
  );

  const runDeepAnalysis = useCallback(
    async (
      assetId: string,
      timeframe: Timeframe,
      onStep: (
        stepId: DeepAnalysisStepId,
        status: DeepAnalysisStepStatus,
        detail: string
      ) => void
    ): Promise<AiAnalysisResult> => {
      const res = await fetch('/api/ai/deep-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId, timeframe }),
      });

      if (!res.ok || !res.body) {
        const text = await res.text();
        throw new Error(text || "Échec du Deep Analysis LENS AI.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalResult: AiAnalysisResult | null = null;

      const processLine = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        const evt = JSON.parse(trimmed) as {
          type: 'step' | 'complete' | 'error';
          stepId?: DeepAnalysisStepId;
          status?: DeepAnalysisStepStatus;
          detail?: string;
          analysis?: AiAnalysisResult;
          analyses?: AiAnalysisResult[];
          error?: string;
        };

        if (evt.type === 'step' && evt.stepId && evt.status) {
          onStep(evt.stepId, evt.status, evt.detail ?? '');
        } else if (evt.type === 'complete' && evt.analysis) {
          finalResult = evt.analysis;
          if (evt.analyses) setAnalyses(evt.analyses);
        } else if (evt.type === 'error') {
          throw new Error(evt.error ?? 'Erreur Deep Analysis.');
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          processLine(line);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        processLine(buffer);
      }

      if (!finalResult) {
        throw new Error('Rapport Deep Analysis incomplet.');
      }
      return finalResult;
    },
    []
  );

  const askLens = useCallback(
    async (params: {
      question: string;
      history: Array<{ role: 'user' | 'assistant'; content: string }>;
      analysis: AiAnalysisResult;
    }): Promise<string> => {
      const res = await fetch('/api/ai/ask-lens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: params.question,
          history: params.history,
          analysisId: params.analysis.id,
          analysis: params.analysis,
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        throw new Error(data.error ?? 'Erreur Ask LENS.');
      }
      return data.answer;
    },
    []
  );

  const runAiScan = useCallback(
    async (assetIds: string[], timeframe: Timeframe) => {
      const res = await fetch('/api/ai/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetIds, timeframe }),
      });
      const data = (await res.json()) as {
        results: AiAnalysisResult[];
        errors: Array<{ assetId: string; error: string }>;
        analyses: AiAnalysisResult[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Échec du scan multi-marchés.');
      }
      if (data.analyses) setAnalyses(data.analyses);
      return { results: data.results ?? [], errors: data.errors ?? [] };
    },
    []
  );

  const updateSignalStatus = useCallback(
    async (id: string, status: AiAnalysisResult['status']) => {
      const res = await fetch(`/api/signals/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        const d = (await res.json()) as { analyses: AiAnalysisResult[] };
        setAnalyses(d.analyses);
      }
    },
    []
  );

  const openDemoPosition = useCallback(
    async (params: {
      assetId: string;
      orderType?: Mt5OrderType;
      side?: 'LONG' | 'SHORT';
      lots: number;
      triggerPrice?: number | null;
      stopLoss?: number | null;
      takeProfit?: number | null;
      comment?: string;
      signalId?: string;
    }) => {
      const res = await fetch('/api/demo/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        demoPositions?: DemoPosition[];
        pendingOrders?: PendingMt5Order[];
        demoCashBalance?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Impossible d'exécuter l'ordre MT5.");
      }
      if (data.demoPositions) setDemoPositions(data.demoPositions);
      if (data.pendingOrders) setPendingOrders(data.pendingOrders);
      if (typeof data.demoCashBalance === 'number') {
        setDemoCashBalance(data.demoCashBalance);
      }
    },
    []
  );

  const modifyDemoPosition = useCallback(
    async (id: string, stopLoss: number | null, takeProfit: number | null) => {
      const res = await fetch(
        `/api/demo/position/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stopLoss, takeProfit }),
        }
      );
      const data = (await res.json()) as {
        demoPositions?: DemoPosition[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? 'Erreur modification SL/TP');
      if (data.demoPositions) setDemoPositions(data.demoPositions);
    },
    []
  );

  const cancelPendingOrder = useCallback(async (id: string) => {
    const res = await fetch(`/api/demo/pending/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as { pendingOrders: PendingMt5Order[] };
      setPendingOrders(data.pendingOrders);
    }
  }, []);

  const closeDemoPosition = useCallback(async (id: string) => {
    const res = await fetch(`/api/demo/close/${encodeURIComponent(id)}`, {
      method: 'POST',
    });
    const data = (await res.json()) as {
      demoPositions?: DemoPosition[];
      pendingOrders?: PendingMt5Order[];
      demoCashBalance?: number;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Impossible de clôturer la position.');
    }
    if (data.demoPositions) setDemoPositions(data.demoPositions);
    if (data.pendingOrders) setPendingOrders(data.pendingOrders);
    if (typeof data.demoCashBalance === 'number') {
      setDemoCashBalance(data.demoCashBalance);
    }
  }, []);

  const resetDemoAccount = useCallback(async () => {
    const res = await fetch('/api/demo/reset', { method: 'POST' });
    if (res.ok) {
      const d = (await res.json()) as {
        demoCashBalance: number;
        demoPositions: DemoPosition[];
        pendingOrders?: PendingMt5Order[];
      };
      setDemoCashBalance(d.demoCashBalance);
      setDemoPositions(d.demoPositions);
      setPendingOrders(d.pendingOrders ?? []);
    }
  }, []);

  const createAlert = useCallback(
    async (params: {
      assetId: string;
      condition: 'ABOVE' | 'BELOW';
      targetPrice: number;
    }) => {
      const res = await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        alerts?: PriceAlert[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Erreur création d'alerte.");
      if (data.alerts) setAlerts(data.alerts);
    },
    []
  );

  const deleteAlert = useCallback(async (id: string) => {
    const res = await fetch(`/api/alerts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const d = (await res.json()) as { alerts: PriceAlert[] };
      setAlerts(d.alerts);
    }
  }, []);

  const createSmartAlertRule = useCallback(
    async (params: {
      assetId: string;
      timeframe: Timeframe;
      categories: SmartAlertCategory[];
      sensitivity: 'NORMAL' | 'HIGH';
    }) => {
      const res = await fetch('/api/smart-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        smartAlertRules?: SmartAlertRule[];
        notifications?: AppNotification[];
        emitted?: AppNotification[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Erreur création règle Smart Alert.');
      }
      if (data.smartAlertRules) setSmartAlertRules(data.smartAlertRules);
      if (data.notifications) setNotifications(data.notifications);
      return data.emitted ?? [];
    },
    []
  );

  const updateSmartAlertRule = useCallback(
    async (
      id: string,
      partial: Partial<
        Pick<
          SmartAlertRule,
          'active' | 'timeframe' | 'categories' | 'sensitivity'
        >
      >
    ) => {
      const res = await fetch(`/api/smart-alerts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          smartAlertRules?: SmartAlertRule[];
        };
        if (data.smartAlertRules) setSmartAlertRules(data.smartAlertRules);
      }
    },
    []
  );

  const deleteSmartAlertRule = useCallback(async (id: string) => {
    const res = await fetch(`/api/smart-alerts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as { smartAlertRules?: SmartAlertRule[] };
      if (data.smartAlertRules) setSmartAlertRules(data.smartAlertRules);
    }
  }, []);

  const scanSmartAlerts = useCallback(async (ruleId?: string) => {
    const res = await fetch('/api/smart-alerts/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ruleId ? { ruleId } : {}),
    });
    const data = (await res.json()) as {
      emitted?: AppNotification[];
      smartAlertRules?: SmartAlertRule[];
      notifications?: AppNotification[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Erreur scan Smart Alerts.');
    }
    if (data.smartAlertRules) setSmartAlertRules(data.smartAlertRules);
    if (data.notifications) setNotifications(data.notifications);
    return data.emitted ?? [];
  }, []);

  // --- WATCHTOWER Actions ---
  const refreshWatchtower = useCallback(async () => {
    const res = await fetch('/api/watchtower');
    if (res.ok) {
      const data = (await res.json()) as {
        rules: WatchtowerRule[];
        events: WatchtowerEvent[];
        status: WatchtowerSystemStatus;
      };
      setWatchtowerRules(data.rules ?? []);
      setWatchtowerEvents(data.events ?? []);
      setWatchtowerStatus(data.status ?? null);
    }
  }, []);

  const createWatchtowerRule = useCallback(
    async (params: {
      assetId: string;
      timeframe: Timeframe;
      active?: boolean;
      options: WatchtowerOptionsConfig;
    }) => {
      const res = await fetch('/api/watchtower', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as {
        rules?: WatchtowerRule[];
        events?: WatchtowerEvent[];
        status?: WatchtowerSystemStatus;
        emitted?: WatchtowerEvent[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Erreur création surveillance Watchtower.');
      }
      if (data.rules) setWatchtowerRules(data.rules);
      if (data.events) setWatchtowerEvents(data.events);
      if (data.status) setWatchtowerStatus(data.status);
      return data.emitted ?? [];
    },
    []
  );

  const updateWatchtowerRule = useCallback(
    async (
      id: string,
      partial: Partial<{
        active: boolean;
        timeframe: Timeframe;
        options: WatchtowerOptionsConfig;
      }>
    ) => {
      const res = await fetch(`/api/watchtower/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      const data = (await res.json()) as {
        rules?: WatchtowerRule[];
        status?: WatchtowerSystemStatus;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Erreur mise à jour Watchtower.');
      }
      if (data.rules) setWatchtowerRules(data.rules);
      if (data.status) setWatchtowerStatus(data.status);
    },
    []
  );

  const deleteWatchtowerRule = useCallback(async (id: string) => {
    const res = await fetch(`/api/watchtower/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as {
        rules?: WatchtowerRule[];
        events?: WatchtowerEvent[];
        status?: WatchtowerSystemStatus;
      };
      if (data.rules) setWatchtowerRules(data.rules);
      if (data.events) setWatchtowerEvents(data.events);
      if (data.status) setWatchtowerStatus(data.status);
    }
  }, []);

  const scanWatchtower = useCallback(async (ruleId?: string, force = true) => {
    const res = await fetch('/api/watchtower/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(ruleId ? { ruleId } : {}), force }),
    });
    const data = (await res.json()) as {
      emitted?: WatchtowerEvent[];
      rules?: WatchtowerRule[];
      events?: WatchtowerEvent[];
      status?: WatchtowerSystemStatus;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error ?? 'Erreur analyse Watchtower.');
    }
    if (data.rules) setWatchtowerRules(data.rules);
    if (data.events) setWatchtowerEvents(data.events);
    if (data.status) setWatchtowerStatus(data.status);
    return data.emitted ?? [];
  }, []);

  // --- Web Push Background Subscriptions ---
  const enableWebPush = useCallback(async (): Promise<boolean> => {
    if (!webPushSupported) {
      throw new Error('Les notifications Web Push ne sont pas supportées par ce navigateur.');
    }
    setWebPushBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        throw new Error('Permission de notification refusée par le navigateur.');
      }

      const keyRes = await fetch('/api/push/public-key');
      if (!keyRes.ok) {
        throw new Error('Clé VAPID serveur indisponible.');
      }
      const keyData = (await keyRes.json()) as {
        ready: boolean;
        publicKey: string | null;
      };
      if (!keyData.ready || !keyData.publicKey) {
        throw new Error('Service Web Push serveur non initialisé.');
      }

      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        });
      }

      const saveRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      if (!saveRes.ok) {
        throw new Error("Échec de l'enregistrement de l'abonnement Web Push.");
      }
      const saveData = (await saveRes.json()) as {
        status?: WatchtowerSystemStatus;
      };
      if (saveData.status) setWatchtowerStatus(saveData.status);
      setWebPushEnabled(true);
      return true;
    } finally {
      setWebPushBusy(false);
    }
  }, [webPushSupported]);

  const disableWebPush = useCallback(async () => {
    if (!('serviceWorker' in navigator)) return;
    setWebPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setWebPushEnabled(false);
    } finally {
      setWebPushBusy(false);
    }
  }, []);

  const testWebPush = useCallback(async () => {
    const res = await fetch('/api/push/test', { method: 'POST' });
    const data = (await res.json()) as { sent?: number; failed?: number };
    return { sent: data.sent ?? 0, failed: data.failed ?? 0 };
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    const res = await fetch('/api/notifications/read-all', { method: 'POST' });
    if (res.ok) {
      const d = (await res.json()) as { notifications: AppNotification[] };
      setNotifications(d.notifications);
    }
  }, []);

  const clearNotifications = useCallback(async () => {
    const res = await fetch('/api/notifications', { method: 'DELETE' });
    if (res.ok) {
      const d = (await res.json()) as { notifications: AppNotification[] };
      setNotifications(d.notifications);
    }
  }, []);

  const updateSettings = useCallback(async (partial: Partial<UserSettings>) => {
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    if (res.ok) {
      const d = (await res.json()) as { settings: UserSettings };
      setSettings(d.settings);
    }
  }, []);

  const toggleWatchdog = useCallback(async (active: boolean) => {
    const res = await fetch('/api/ai/watchdog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    });
    if (res.ok) {
      const status = (await res.json()) as WatchdogStatus;
      setWatchdog(status);
    }
  }, []);

  const triggerWatchdogScan = useCallback(async (assetId?: string) => {
    const res = await fetch('/api/ai/watchdog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(assetId ? { scanAssetId: assetId } : {}),
    });
    if (res.ok) {
      const status = (await res.json()) as WatchdogStatus;
      setWatchdog(status);
    }
  }, []);

  const value: LensContextValue = {
    activePage,
    setActivePage,
    selectedAssetId,
    setSelectedAssetId,
    selectedTimeframe,
    setSelectedTimeframe,
    focusedAnalysisId,
    setFocusedAnalysisId,
    openAnalysisInAnalyzer,
    assets,
    quotes,
    quotesMap,
    health,
    watchdog,
    wsConnected,
    transportMode,
    latestCandleEvent,
    watchlist,
    analyses,
    demoPositions,
    pendingOrders,
    demoCashBalance,
    alerts,
    smartAlertRules,
    notifications,
    arrivalToasts,
    dismissArrivalToast,
    settings,
    toggleWatchdog,
    triggerWatchdogScan,
    unreadCount,
    loadingInitial,
    refreshMarkets,
    toggleWatchlist,
    runAiAnalysis,
    runDeepAnalysis,
    askLens,
    runAiScan,
    updateSignalStatus,
    openDemoPosition,
    modifyDemoPosition,
    cancelPendingOrder,
    closeDemoPosition,
    resetDemoAccount,
    createAlert,
    deleteAlert,
    createSmartAlertRule,
    updateSmartAlertRule,
    deleteSmartAlertRule,
    scanSmartAlerts,
    watchtowerRules,
    watchtowerEvents,
    watchtowerStatus,
    webPushSupported,
    webPushEnabled,
    webPushBusy,
    refreshWatchtower,
    createWatchtowerRule,
    updateWatchtowerRule,
    deleteWatchtowerRule,
    scanWatchtower,
    enableWebPush,
    disableWebPush,
    testWebPush,
    markAllNotificationsRead,
    clearNotifications,
    updateSettings,
  };

  return <LensContext.Provider value={value}>{children}</LensContext.Provider>;
};

export function useLens(): LensContextValue {
  const ctx = useContext(LensContext);
  if (!ctx) throw new Error('useLens must be used inside LensProvider');
  return ctx;
}
