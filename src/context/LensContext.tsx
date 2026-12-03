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
} from '../types/market.ts';
import { NavPageId } from '../utils/format.ts';
import {
  initBellUnlockListeners,
  playNotificationBell,
  playSignalBell,
} from '../utils/sound.ts';

interface LiveCandleEvent {
  assetId: string;
  provider: 'binance' | 'twelvedata';
  timeframe: Timeframe;
  candle: OhlcvCandle;
  lastUpdatedAt: string;
}

interface LensContextValue {
  activePage: NavPageId;
  setActivePage: (page: NavPageId) => void;
  selectedAssetId: string;
  setSelectedAssetId: (assetId: string) => void;
  selectedTimeframe: Timeframe;
  setSelectedTimeframe: (tf: Timeframe) => void;
  assets: AssetDefinition[];
  quotes: MarketQuote[];
  quotesMap: Record<string, MarketQuote>;
  health: SystemHealthResponse | null;
  watchdog: WatchdogStatus | null;
  wsConnected: boolean;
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

export const LensProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [selectedAssetId, setSelectedAssetId] = useState<string>('BTC/USD');
  const [selectedTimeframe, setSelectedTimeframe] = useState<Timeframe>('1h');

  const [assets, setAssets] = useState<AssetDefinition[]>([]);
  const [quotesMap, setQuotesMap] = useState<Record<string, MarketQuote>>({});
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [watchdog, setWatchdog] = useState<WatchdogStatus | null>(null);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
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

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const arrivalTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    return initBellUnlockListeners();
  }, []);

  const dismissArrivalToast = useCallback((id: string) => {
    setArrivalToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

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
          notifications: AppNotification[];
          settings: UserSettings;
          watchdog?: WatchdogStatus;
        };
        setWatchlist(s.watchlist ?? []);
        setAnalyses(s.analyses ?? []);
        setDemoPositions(s.demoPositions ?? []);
        setPendingOrders(s.pendingOrders ?? []);
        setDemoCashBalance(s.demoCashBalance ?? 100000);
        setAlerts(s.alerts ?? []);
        setSmartAlertRules(s.smartAlertRules ?? []);
        setNotifications(s.notifications ?? []);
        if (s.watchdog) setWatchdog(s.watchdog);
        if (s.settings) {
          setSettings(s.settings);
          setSelectedTimeframe(s.settings.defaultTimeframe ?? '1h');
        }
      }
    } finally {
      setLoadingInitial(false);
    }
  }, []);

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

  // Real-time WebSocket connection to LENS AI backend
  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!unmounted) setWsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            payload: unknown;
          };

          if (msg.type === 'init') {
            const payload = msg.payload as {
              quotes: MarketQuote[];
              health: SystemHealthResponse;
              watchdog?: WatchdogStatus;
            };
            const map: Record<string, MarketQuote> = {};
            for (const q of payload.quotes) map[q.assetId] = q;
            setQuotesMap(map);
            setHealth(payload.health);
            if (payload.watchdog) setWatchdog(payload.watchdog);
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
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setWsConnected(false);
        reconnectTimerRef.current = window.setTimeout(connect, 3000);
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
  }, []);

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
    assets,
    quotes,
    quotesMap,
    health,
    watchdog,
    wsConnected,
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
