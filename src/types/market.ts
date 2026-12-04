export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D' | '1W';

export type DataProviderId = 'binance' | 'twelvedata' | 'yahoo';

export type FeedStatus =
  | 'LIVE DATA'
  | 'DELAYED DATA'
  | 'CONNECTION ERROR'
  | 'DATA UNAVAILABLE';

export type AssetCategory =
  | 'CRYPTO'
  | 'FOREX'
  | 'COMMODITIES'
  | 'INDICES'
  | 'STOCKS';

export interface AssetDefinition {
  id: string;
  symbol: string;
  name: string;
  category: AssetCategory;
  provider: DataProviderId;
  providerSymbol: string;
  yahooSymbol?: string;
  tradingViewSymbol: string;
  decimals: number;
  isPrimaryOverview: boolean;
}

export interface MarketQuote {
  assetId: string;
  symbol: string;
  name: string;
  category: AssetCategory;
  provider: DataProviderId;
  providerSymbol: string;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24h: number | null;
  status: FeedStatus;
  marketState: 'OPEN' | 'CLOSED' | 'UNKNOWN';
  lastUpdatedAt: string | null;
  errorReason?: string;
  requiresConfig?: boolean;
}

export interface OhlcvCandle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IndicatorPoint {
  time: number;
  value: number;
}

export interface MacdPoint {
  time: number;
  macd: number;
  signal: number;
  histogram: number;
}

export interface BollingerPoint {
  time: number;
  upper: number;
  middle: number;
  lower: number;
}

export interface TechnicalIndicatorsSnapshot {
  rsi14: number | null;
  macd: { macd: number; signal: number; histogram: number } | null;
  ema20: number | null;
  ema50: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  bollinger: { upper: number; middle: number; lower: number } | null;
  atr14: number | null;
  volatilityPct: number | null;
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  detectedPatterns: string[];
  supportLevels: number[];
  resistanceLevels: number[];
}

export interface ChartDataResponse {
  asset: AssetDefinition;
  timeframe: Timeframe;
  provider: DataProviderId;
  providerSymbol: string;
  status: FeedStatus;
  lastUpdatedAt: string | null;
  candles: OhlcvCandle[];
  indicators: TechnicalIndicatorsSnapshot;
  series: {
    rsi14: IndicatorPoint[];
    macd: MacdPoint[];
    ema20: IndicatorPoint[];
    ema50: IndicatorPoint[];
    sma20: IndicatorPoint[];
    sma50: IndicatorPoint[];
    bollinger: BollingerPoint[];
  };
  errorReason?: string;
  requiresConfig?: boolean;
}

export type SignalDirection = 'BUY' | 'SELL' | 'NO TRADE';

export type DeepAnalysisStepId =
  | 'market_scan'
  | 'technical_analysis'
  | 'pattern_detection'
  | 'multi_timeframe'
  | 'ai_reasoning'
  | 'final_report';

export type DeepAnalysisStepStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'error';

export type DeepAnalysisReportCardId =
  | 'market_overview'
  | 'market_structure'
  | 'trend_direction'
  | 'technical_indicators'
  | 'pattern_recognition'
  | 'support_resistance'
  | 'volatility_analysis'
  | 'bullish_scenario'
  | 'bearish_scenario'
  | 'neutral_scenario'
  | 'ai_conclusion'
  | 'data_reliability';

export interface DeepReportCard {
  id: DeepAnalysisReportCardId;
  title: string;
  badge: string;
  summary: string;
  details: string[];
  tone?: 'positive' | 'negative' | 'warning' | 'neutral';
}

export interface TimeframeSnapshotSummary {
  timeframe: Timeframe;
  price: number;
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  rsi14: number | null;
  macdHistogram: number | null;
  ema20: number | null;
  ema50: number | null;
  volatilityPct: number | null;
  candlesCount: number;
}

export interface DeepAnalysisReport {
  multiTimeframe: TimeframeSnapshotSummary[];
  cards: DeepReportCard[];
}

export interface AiAnalysisResult {
  id: string;
  assetId: string;
  symbol: string;
  provider: DataProviderId;
  providerSymbol: string;
  timeframe: Timeframe;
  priceAtAnalysis: number;
  dataTimestamp: string;
  createdAt: string;
  signal: SignalDirection;
  confidence: number;
  marketBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'HIGH_VOLATILITY';
  setupDetected: string;
  entryZone: string;
  stopLoss: string;
  takeProfit: string;
  riskReward: string;
  summary: string;
  keyFactors: string[];
  invalidation: string;
  indicators: TechnicalIndicatorsSnapshot;
  status: 'ACTIVE' | 'TARGET_HIT' | 'STOP_HIT' | 'INVALIDATED' | 'CLOSED';
  deepReport?: DeepAnalysisReport;
}

export type Mt5OrderType =
  | 'MARKET'
  | 'BUY_LIMIT'
  | 'SELL_LIMIT'
  | 'BUY_STOP'
  | 'SELL_STOP';

export interface DemoPosition {
  id: string;
  ticket: number;
  assetId: string;
  symbol: string;
  provider: DataProviderId;
  side: 'LONG' | 'SHORT';
  lots: number;
  contractSize: number;
  quantity: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  comment?: string;
  openedAt: string;
  closedAt?: string;
  exitPrice?: number;
  realizedPnl?: number;
  closeReason?: 'MANUAL' | 'STOP_LOSS' | 'TAKE_PROFIT';
  status: 'OPEN' | 'CLOSED';
  signalId?: string;
}

export interface PendingMt5Order {
  id: string;
  ticket: number;
  assetId: string;
  symbol: string;
  provider: DataProviderId;
  orderType: Exclude<Mt5OrderType, 'MARKET'>;
  side: 'LONG' | 'SHORT';
  lots: number;
  contractSize: number;
  quantity: number;
  triggerPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  comment?: string;
  createdAt: string;
}

export type SmartAlertCategory =
  | 'RESISTANCE_SUPPORT'
  | 'MOMENTUM_SHIFT'
  | 'HIGH_VOLATILITY'
  | 'TECHNICAL_PATTERN'
  | 'SCENARIO_INVALIDATION';

export interface SmartAlertRule {
  id: string;
  assetId: string; // e.g. 'BTC/USD' or 'WATCHLIST'
  symbol: string;
  timeframe: Timeframe;
  categories: SmartAlertCategory[];
  sensitivity: 'NORMAL' | 'HIGH';
  active: boolean;
  triggerCount: number;
  lastTriggeredAt?: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  type: 'SIGNAL' | 'SMART_ALERT' | 'PRICE_ALERT' | 'CONNECTION' | 'SYSTEM';
  title: string;
  message: string;
  assetId?: string;
  timeframe?: Timeframe;
  smartCategory?: SmartAlertCategory;
  ruleId?: string;
  actionLabel?: string;
  suggestedSide?: 'LONG' | 'SHORT';
  entryHint?: string;
  whenHint?: string;
  severity: 'info' | 'warning' | 'error' | 'positive';
  createdAt: string;
  read: boolean;
}

export interface PriceAlert {
  id: string;
  assetId: string;
  symbol: string;
  condition: 'ABOVE' | 'BELOW';
  targetPrice: number;
  active: boolean;
  triggeredAt?: string;
  createdAt: string;
}

export interface ProviderHealth {
  provider: DataProviderId;
  label: string;
  status: FeedStatus;
  wsConnected: boolean;
  configured: boolean;
  lastMessageAt: string | null;
  errorMessage?: string;
  rateLimitNote?: string;
}

export interface SystemHealthResponse {
  overallStatus: FeedStatus;
  providers: ProviderHealth[];
  aiConfigured: boolean;
  aiEngineLabel: string;
  supabaseConfigured: boolean;
  supabaseConnected?: boolean;
  supabaseError?: string;
  runtimeMode?: 'node-ws' | 'vercel-serverless';
  serverTime: string;
}

export interface WatchdogStatus {
  active: boolean;
  runningNow: boolean;
  currentAssetId: string | null;
  lastAnalyzedAssetId: string | null;
  lastScanAt: string | null;
  nextScanAt: string | null;
  intervalSec: number;
  totalScans: number;
  totalSignalsEmitted: number;
  lastSignalSummary: string | null;
}

export interface UserSettings {
  displayName: string;
  email: string;
  role: string;
  defaultTimeframe: Timeframe;
  autoRefreshIntervalSec: number;
  demoBalanceInitial: number;
  notificationsEnabled: boolean;
  soundEnabled?: boolean;
  signalMinConfidence: number;
  preferredChartEngine: 'sync' | 'tradingview';
}

export interface RiskAuditReport {
  riskGrade: 'FAIBLE' | 'MODÉRÉ' | 'ÉLEVÉ' | 'CRITIQUE';
  headline: string;
  stopLossVerdict: string;
  drawdownInsight: string;
  feeImpactNote: string;
  bestScenarioAdvice: string;
  recommendations: string[];
  generatedAt: string;
}

export type JournalEntryCategory =
  | 'ANALYSE'
  | 'SCÉNARIO'
  | 'SIMULATION'
  | 'ERREUR'
  | 'PERFORMANCE';

export interface JournalEntry {
  id: string;
  category: JournalEntryCategory;
  assetId: string;
  symbol: string;
  title: string;
  side?: 'LONG' | 'SHORT';
  entryPrice?: number | null;
  stopLoss?: number | null;
  takeProfit?: number | null;
  outcomePnl?: number | null;
  outcomeStatus?: 'GAIN' | 'PERTE' | 'EN COURS' | 'NEUTRE';
  errorTag?: string;
  userComment: string;
  lessonLearned?: string;
  linkedAnalysisId?: string;
  linkedPositionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WeeklyJournalReport {
  id: string;
  periodLabel: string;
  verdict: 'EXCELLENT' | 'SOLIDE' | 'À AMÉLIORER' | 'CRITIQUE';
  headline: string;
  statsSnapshot: {
    analysesCount: number;
    simulationsCount: number;
    closedTradesCount: number;
    winRatePct: number;
    netPnlUsd: number;
    errorsCount: number;
    journalEntriesCount: number;
  };
  performanceSummary: string;
  strengths: string[];
  recurringErrors: string[];
  weeklyActionPlan: string[];
  generatedAt: string;
}

export type WatchtowerEventType =
  | 'PRICE_MONITORING'
  | 'MARKET_MOVEMENT'
  | 'VOLATILITY_MONITORING'
  | 'TREND_CHANGE'
  | 'TECHNICAL_PATTERN'
  | 'AI_ANALYSIS';

export interface WatchtowerOptionsConfig {
  priceMonitoring: {
    enabled: boolean;
    condition: 'ABOVE' | 'BELOW';
    targetPrice: number | null;
  };
  marketMovement: {
    enabled: boolean;
  };
  volatilityMonitoring: {
    enabled: boolean;
  };
  trendChange: {
    enabled: boolean;
  };
  technicalPattern: {
    enabled: boolean;
  };
  aiAnalysisMonitoring: {
    enabled: boolean;
  };
}

export interface WatchtowerRule {
  id: string;
  assetId: string;
  symbol: string;
  assetName: string;
  timeframe: Timeframe;
  active: boolean;
  options: WatchtowerOptionsConfig;
  eventsCount: number;
  lastCheckedAt: string | null;
  lastEventAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WatchtowerEvent {
  id: string;
  ruleId: string;
  assetId: string;
  symbol: string;
  timeframe: Timeframe;
  eventType: WatchtowerEventType;
  title: string;
  observedData: string;
  observedPrice: number | null;
  aiExplanation: string;
  severity: 'info' | 'warning' | 'error' | 'positive';
  linkedAnalysisId?: string;
  pushedAt?: string | null;
  createdAt: string;
}

export interface WatchtowerSystemStatus {
  running: boolean;
  runtimeMode: 'node-ws' | 'vercel-serverless';
  supabaseConfigured: boolean;
  supabaseSyncOk: boolean;
  supabaseLastSyncAt: string | null;
  supabaseError?: string;
  webPushReady: boolean;
  pushSubscribersCount: number;
  lastCycleAt: string | null;
  activeRulesCount: number;
  totalRulesCount: number;
  totalEventsCount: number;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: string;
}



