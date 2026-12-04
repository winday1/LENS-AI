import fs from 'fs';
import path from 'path';
import {
  AiAnalysisResult,
  AppNotification,
  DemoPosition,
  JournalEntry,
  PendingMt5Order,
  PriceAlert,
  PushSubscriptionRecord,
  SmartAlertRule,
  UserSettings,
  WatchtowerEvent,
  WatchtowerRule,
  WeeklyJournalReport,
} from '../../src/types/market.ts';
import { SupabasePersistenceAdapter } from './supabase.ts';

export interface PersistedState {
  watchlist: string[];
  analyses: AiAnalysisResult[];
  demoPositions: DemoPosition[];
  pendingOrders: PendingMt5Order[];
  demoCashBalance: number;
  nextTicket: number;
  alerts: PriceAlert[];
  smartAlertRules: SmartAlertRule[];
  notifications: AppNotification[];
  journalEntries: JournalEntry[];
  weeklyReports: WeeklyJournalReport[];
  watchtowerRules: WatchtowerRule[];
  watchtowerEvents: WatchtowerEvent[];
  pushSubscriptions: PushSubscriptionRecord[];
  settings: UserSettings;
}

export function resolveWritableDataDir(): string {
  const localDir = path.resolve(process.cwd(), 'data');
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return '/tmp/lens-data';
  }
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    return '/tmp/lens-data';
  }
}

const DEFAULT_STATE: PersistedState = {
  watchlist: [
    'BTC/USD',
    'ETH/USD',
    'SOL/USD',
    'EUR/USD',
    'GBP/USD',
    'USD/JPY',
    'XAU/USD',
    'NASDAQ',
    'S&P 500',
  ],
  analyses: [],
  demoPositions: [],
  pendingOrders: [],
  demoCashBalance: 100000,
  nextTicket: 100420,
  alerts: [],
  smartAlertRules: [
    {
      id: 'srule_default_btc_15m',
      assetId: 'BTC/USD',
      symbol: 'BTC/USD',
      timeframe: '15m',
      categories: [
        'RESISTANCE_SUPPORT',
        'MOMENTUM_SHIFT',
        'HIGH_VOLATILITY',
        'TECHNICAL_PATTERN',
        'SCENARIO_INVALIDATION',
      ],
      sensitivity: 'NORMAL',
      active: true,
      triggerCount: 0,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'srule_default_eur_15m',
      assetId: 'EUR/USD',
      symbol: 'EUR/USD',
      timeframe: '15m',
      categories: [
        'RESISTANCE_SUPPORT',
        'MOMENTUM_SHIFT',
        'TECHNICAL_PATTERN',
        'SCENARIO_INVALIDATION',
      ],
      sensitivity: 'NORMAL',
      active: true,
      triggerCount: 0,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'srule_default_eth_15m',
      assetId: 'ETH/USD',
      symbol: 'ETH/USD',
      timeframe: '15m',
      categories: [
        'RESISTANCE_SUPPORT',
        'HIGH_VOLATILITY',
        'MOMENTUM_SHIFT',
        'TECHNICAL_PATTERN',
        'SCENARIO_INVALIDATION',
      ],
      sensitivity: 'NORMAL',
      active: true,
      triggerCount: 0,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'srule_default_xau_1h',
      assetId: 'XAU/USD',
      symbol: 'XAU/USD',
      timeframe: '1h',
      categories: [
        'RESISTANCE_SUPPORT',
        'MOMENTUM_SHIFT',
        'HIGH_VOLATILITY',
        'SCENARIO_INVALIDATION',
      ],
      sensitivity: 'NORMAL',
      active: true,
      triggerCount: 0,
      createdAt: new Date().toISOString(),
    },
  ],
  notifications: [],
  journalEntries: [],
  weeklyReports: [],
  watchtowerRules: [],
  watchtowerEvents: [],
  pushSubscriptions: [],
  settings: {
    displayName: 'Franck M.',
    email: 'franckmby326@gmail.com',
    role: 'Analyste Quantitatif',
    defaultTimeframe: '1h',
    autoRefreshIntervalSec: 30,
    demoBalanceInitial: 100000,
    notificationsEnabled: true,
    signalMinConfidence: 60,
    preferredChartEngine: 'sync',
  },
};

export function getMt5ContractSize(category: string, symbol: string): number {
  if (category === 'FOREX') return 10000;
  if (symbol === 'XAU/USD') return 10;
  if (category === 'INDICES' || category === 'STOCKS') return 10;
  return 1;
}

export class LensStore {
  private state: PersistedState;
  private dataDir: string;
  private storeFile: string;
  public readonly supabase: SupabasePersistenceAdapter;
  private hydrated = false;
  private hydrationPromise: Promise<void> | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private pendingSync = false;

  constructor() {
    this.dataDir = resolveWritableDataDir();
    this.storeFile = path.resolve(this.dataDir, 'lens-store.json');
    this.supabase = new SupabasePersistenceAdapter();
    this.state = this.load();
  }

  private ensureSafePath(): void {
    if (!this.storeFile.startsWith(this.dataDir + path.sep)) {
      throw new Error('Invalid store path');
    }
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  private load(): PersistedState {
    try {
      this.ensureSafePath();
      if (!fs.existsSync(this.storeFile)) {
        fs.writeFileSync(this.storeFile, JSON.stringify(DEFAULT_STATE, null, 2));
        return structuredClone(DEFAULT_STATE);
      }
      const raw = fs.readFileSync(this.storeFile, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      return {
        ...structuredClone(DEFAULT_STATE),
        ...parsed,
        pendingOrders: parsed.pendingOrders ?? [],
        smartAlertRules:
          parsed.smartAlertRules && parsed.smartAlertRules.length > 0
            ? parsed.smartAlertRules
            : structuredClone(DEFAULT_STATE.smartAlertRules),
        journalEntries: parsed.journalEntries ?? [],
        weeklyReports: parsed.weeklyReports ?? [],
        watchtowerRules: parsed.watchtowerRules ?? [],
        watchtowerEvents: parsed.watchtowerEvents ?? [],
        pushSubscriptions: parsed.pushSubscriptions ?? [],
        nextTicket: parsed.nextTicket ?? 100420,
        demoPositions: (parsed.demoPositions ?? []).map((p, idx) => ({
          ...p,
          ticket: p.ticket ?? 100100 + idx,
          lots: p.lots ?? p.quantity,
          contractSize: p.contractSize ?? 1,
        })),
        settings: {
          ...DEFAULT_STATE.settings,
          ...(parsed.settings ?? {}),
        },
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  private saveLocalOnly(): void {
    try {
      this.ensureSafePath();
      fs.writeFileSync(this.storeFile, JSON.stringify(this.state, null, 2));
    } catch (err) {
      console.error('Failed to persist store locally:', err);
    }
  }

  private scheduleSupabaseSync(): void {
    if (!this.supabase.isConfigured()) return;
    this.pendingSync = true;
    if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      return;
    }
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      this.pendingSync = false;
      void this.pushAppStateToSupabase();
    }, 350);
  }

  async flushSupabaseSync(): Promise<void> {
    if (!this.supabase.isConfigured() || !this.pendingSync) return;
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    this.pendingSync = false;
    await this.pushAppStateToSupabase();
  }

  async pushAppStateToSupabase(): Promise<boolean> {
    if (!this.supabase.isConfigured()) return false;
    return this.supabase.saveAppState({
      watchlist: this.state.watchlist,
      analyses: this.state.analyses.slice(0, 60),
      demoPositions: this.state.demoPositions.slice(0, 60),
      pendingOrders: this.state.pendingOrders.slice(0, 40),
      demoCashBalance: this.state.demoCashBalance,
      nextTicket: this.state.nextTicket,
      alerts: this.state.alerts,
      smartAlertRules: this.state.smartAlertRules,
      notifications: this.state.notifications.slice(0, 60),
      journalEntries: this.state.journalEntries.slice(0, 120),
      weeklyReports: this.state.weeklyReports.slice(0, 20),
      settings: this.state.settings,
    });
  }

  async hydrateFromSupabase(force = false): Promise<void> {
    if (!this.supabase.isConfigured()) {
      this.hydrated = true;
      return;
    }
    if (this.hydrated && !force) return;
    if (this.hydrationPromise && !force) {
      return this.hydrationPromise;
    }

    this.hydrationPromise = (async () => {
      try {
        const [appState, remoteRules, remoteEvents, remoteSubs] =
          await Promise.all([
            this.supabase.loadAppState<Partial<PersistedState>>('primary'),
            this.supabase.fetchWatchtowerRules(),
            this.supabase.fetchWatchtowerEvents(120),
            this.supabase.fetchPushSubscriptions(),
          ]);

        if (appState) {
          this.state = {
            ...this.state,
            ...appState,
            smartAlertRules:
              appState.smartAlertRules && appState.smartAlertRules.length > 0
                ? appState.smartAlertRules
                : this.state.smartAlertRules,
            settings: {
              ...this.state.settings,
              ...(appState.settings ?? {}),
            },
          };
        }
        if (remoteRules) {
          this.state.watchtowerRules = remoteRules;
        }
        if (remoteEvents) {
          this.state.watchtowerEvents = remoteEvents;
        }
        if (remoteSubs) {
          this.state.pushSubscriptions = remoteSubs;
        }
        this.saveLocalOnly();
        this.hydrated = true;
      } finally {
        this.hydrationPromise = null;
      }
    })();

    return this.hydrationPromise;
  }

  private save(): void {
    this.saveLocalOnly();
    this.scheduleSupabaseSync();
  }

  getState(): PersistedState {
    return this.state;
  }

  toggleWatchlist(assetId: string): string[] {
    const exists = this.state.watchlist.includes(assetId);
    if (exists) {
      this.state.watchlist = this.state.watchlist.filter((id) => id !== assetId);
    } else {
      this.state.watchlist = [...this.state.watchlist, assetId];
    }
    this.save();
    return this.state.watchlist;
  }

  addAnalysis(analysis: AiAnalysisResult): AiAnalysisResult[] {
    this.state.analyses = [analysis, ...this.state.analyses].slice(0, 120);
    this.save();
    return this.state.analyses;
  }

  updateAnalysisStatus(
    id: string,
    status: AiAnalysisResult['status']
  ): AiAnalysisResult | undefined {
    const item = this.state.analyses.find((a) => a.id === id);
    if (!item) return undefined;
    item.status = status;
    this.save();
    return item;
  }

  addNotification(
    notification: Omit<AppNotification, 'id' | 'createdAt' | 'read'>
  ): AppNotification {
    const created: AppNotification = {
      ...notification,
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      read: false,
    };
    this.state.notifications = [created, ...this.state.notifications].slice(
      0,
      100
    );
    this.save();
    return created;
  }

  markAllNotificationsRead(): AppNotification[] {
    this.state.notifications = this.state.notifications.map((n) => ({
      ...n,
      read: true,
    }));
    this.save();
    return this.state.notifications;
  }

  clearNotifications(): AppNotification[] {
    this.state.notifications = [];
    this.save();
    return this.state.notifications;
  }

  addAlert(
    alert: Omit<PriceAlert, 'id' | 'createdAt' | 'active'>
  ): PriceAlert {
    const created: PriceAlert = {
      ...alert,
      id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      active: true,
      createdAt: new Date().toISOString(),
    };
    this.state.alerts = [created, ...this.state.alerts];
    this.save();
    return created;
  }

  deleteAlert(id: string): PriceAlert[] {
    this.state.alerts = this.state.alerts.filter((a) => a.id !== id);
    this.save();
    return this.state.alerts;
  }

  triggerAlert(id: string): PriceAlert | undefined {
    const found = this.state.alerts.find((a) => a.id === id && a.active);
    if (!found) return undefined;
    found.active = false;
    found.triggeredAt = new Date().toISOString();
    this.save();
    return found;
  }

  addSmartAlertRule(
    rule: Omit<SmartAlertRule, 'id' | 'createdAt' | 'triggerCount'>
  ): SmartAlertRule {
    const created: SmartAlertRule = {
      ...rule,
      id: `srule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      triggerCount: 0,
      createdAt: new Date().toISOString(),
    };
    this.state.smartAlertRules = [created, ...this.state.smartAlertRules].slice(
      0,
      60
    );
    this.save();
    return created;
  }

  updateSmartAlertRule(
    id: string,
    partial: Partial<
      Pick<SmartAlertRule, 'active' | 'categories' | 'sensitivity' | 'timeframe'>
    >
  ): SmartAlertRule | undefined {
    const rule = this.state.smartAlertRules.find((r) => r.id === id);
    if (!rule) return undefined;
    Object.assign(rule, partial);
    this.save();
    return rule;
  }

  recordSmartAlertRuleTrigger(id: string): void {
    const rule = this.state.smartAlertRules.find((r) => r.id === id);
    if (!rule) return;
    rule.triggerCount = (rule.triggerCount ?? 0) + 1;
    rule.lastTriggeredAt = new Date().toISOString();
    this.save();
  }

  deleteSmartAlertRule(id: string): SmartAlertRule[] {
    this.state.smartAlertRules = this.state.smartAlertRules.filter(
      (r) => r.id !== id
    );
    this.save();
    return this.state.smartAlertRules;
  }

  openDemoPosition(
    pos: Omit<DemoPosition, 'id' | 'ticket' | 'openedAt' | 'status'>
  ): DemoPosition {
    const marginRequired = (pos.quantity * pos.entryPrice) / 10;
    if (marginRequired > this.state.demoCashBalance) {
      throw new Error('Marge libre insuffisante pour ouvrir ce volume.');
    }
    this.state.demoCashBalance -= marginRequired;
    const ticket = this.state.nextTicket++;
    const created: DemoPosition = {
      ...pos,
      id: `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ticket,
      openedAt: new Date().toISOString(),
      status: 'OPEN',
    };
    this.state.demoPositions = [created, ...this.state.demoPositions];
    this.save();
    return created;
  }

  modifyDemoPosition(
    id: string,
    stopLoss: number | null,
    takeProfit: number | null
  ): DemoPosition {
    const pos = this.state.demoPositions.find(
      (p) => p.id === id && p.status === 'OPEN'
    );
    if (!pos) throw new Error('Position ouverte introuvable.');
    pos.stopLoss = stopLoss;
    pos.takeProfit = takeProfit;
    this.save();
    return pos;
  }

  closeDemoPosition(
    id: string,
    exitPrice: number,
    closeReason: DemoPosition['closeReason'] = 'MANUAL'
  ): DemoPosition {
    const pos = this.state.demoPositions.find(
      (p) => p.id === id && p.status === 'OPEN'
    );
    if (!pos) {
      throw new Error('Position ouverte introuvable.');
    }
    const rawPnl =
      pos.side === 'LONG'
        ? (exitPrice - pos.entryPrice) * pos.quantity
        : (pos.entryPrice - exitPrice) * pos.quantity;
    const marginUsed = (pos.entryPrice * pos.quantity) / 10;
    this.state.demoCashBalance = Math.max(
      0,
      this.state.demoCashBalance + marginUsed + rawPnl
    );
    pos.status = 'CLOSED';
    pos.exitPrice = exitPrice;
    pos.closedAt = new Date().toISOString();
    pos.realizedPnl = rawPnl;
    pos.closeReason = closeReason;
    this.save();
    return pos;
  }

  addPendingOrder(
    order: Omit<PendingMt5Order, 'id' | 'ticket' | 'createdAt'>
  ): PendingMt5Order {
    const ticket = this.state.nextTicket++;
    const created: PendingMt5Order = {
      ...order,
      id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ticket,
      createdAt: new Date().toISOString(),
    };
    this.state.pendingOrders = [created, ...this.state.pendingOrders];
    this.save();
    return created;
  }

  cancelPendingOrder(id: string): PendingMt5Order[] {
    this.state.pendingOrders = this.state.pendingOrders.filter(
      (o) => o.id !== id
    );
    this.save();
    return this.state.pendingOrders;
  }

  resetDemoAccount(): {
    demoCashBalance: number;
    demoPositions: DemoPosition[];
    pendingOrders: PendingMt5Order[];
  } {
    this.state.demoCashBalance = this.state.settings.demoBalanceInitial;
    this.state.demoPositions = [];
    this.state.pendingOrders = [];
    this.save();
    return {
      demoCashBalance: this.state.demoCashBalance,
      demoPositions: this.state.demoPositions,
      pendingOrders: this.state.pendingOrders,
    };
  }

  updateSettings(partial: Partial<UserSettings>): UserSettings {
    this.state.settings = {
      ...this.state.settings,
      ...partial,
    };
    this.save();
    return this.state.settings;
  }

  addJournalEntry(
    entry: Omit<JournalEntry, 'id' | 'createdAt' | 'updatedAt'>
  ): JournalEntry {
    const now = new Date().toISOString();
    const created: JournalEntry = {
      ...entry,
      id: `jrn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
      updatedAt: now,
    };
    this.state.journalEntries = [created, ...this.state.journalEntries].slice(
      0,
      250
    );
    this.save();
    return created;
  }

  updateJournalEntry(
    id: string,
    partial: Partial<
      Pick<
        JournalEntry,
        | 'title'
        | 'category'
        | 'errorTag'
        | 'userComment'
        | 'lessonLearned'
        | 'outcomePnl'
        | 'outcomeStatus'
      >
    >
  ): JournalEntry | undefined {
    const item = this.state.journalEntries.find((j) => j.id === id);
    if (!item) return undefined;
    Object.assign(item, partial, { updatedAt: new Date().toISOString() });
    this.save();
    return item;
  }

  deleteJournalEntry(id: string): JournalEntry[] {
    this.state.journalEntries = this.state.journalEntries.filter(
      (j) => j.id !== id
    );
    this.save();
    return this.state.journalEntries;
  }

  addWeeklyReport(
    report: Omit<WeeklyJournalReport, 'id'>
  ): WeeklyJournalReport {
    const created: WeeklyJournalReport = {
      ...report,
      id: `wrep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };
    this.state.weeklyReports = [created, ...this.state.weeklyReports].slice(
      0,
      30
    );
    this.save();
    return created;
  }

  // --- WATCHTOWER SURVEILLANCE (Awaited Supabase-first persistence) ---

  async createWatchtowerRule(
    input: Omit<
      WatchtowerRule,
      'id' | 'eventsCount' | 'lastCheckedAt' | 'lastEventAt' | 'createdAt' | 'updatedAt'
    >
  ): Promise<WatchtowerRule> {
    const now = new Date().toISOString();
    const created: WatchtowerRule = {
      ...input,
      id: `wt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      eventsCount: 0,
      lastCheckedAt: null,
      lastEventAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.state.watchtowerRules = [created, ...this.state.watchtowerRules].slice(
      0,
      60
    );
    this.saveLocalOnly();
    await this.supabase.upsertWatchtowerRule(created);
    return created;
  }

  async updateWatchtowerRule(
    id: string,
    partial: Partial<
      Pick<
        WatchtowerRule,
        'active' | 'timeframe' | 'options' | 'lastCheckedAt' | 'lastEventAt' | 'eventsCount'
      >
    >
  ): Promise<WatchtowerRule | undefined> {
    const rule = this.state.watchtowerRules.find((r) => r.id === id);
    if (!rule) return undefined;
    Object.assign(rule, partial, { updatedAt: new Date().toISOString() });
    this.saveLocalOnly();
    await this.supabase.upsertWatchtowerRule(rule);
    return rule;
  }

  async deleteWatchtowerRule(id: string): Promise<WatchtowerRule[]> {
    this.state.watchtowerRules = this.state.watchtowerRules.filter(
      (r) => r.id !== id
    );
    this.saveLocalOnly();
    await this.supabase.deleteWatchtowerRule(id);
    return this.state.watchtowerRules;
  }

  async recordWatchtowerEvent(
    eventInput: Omit<WatchtowerEvent, 'id' | 'createdAt'>
  ): Promise<WatchtowerEvent> {
    const now = new Date().toISOString();
    const created: WatchtowerEvent = {
      ...eventInput,
      id: `wtev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
    };
    this.state.watchtowerEvents = [created, ...this.state.watchtowerEvents].slice(
      0,
      200
    );

    const rule = this.state.watchtowerRules.find(
      (r) => r.id === created.ruleId
    );
    if (rule) {
      rule.eventsCount = (rule.eventsCount ?? 0) + 1;
      rule.lastEventAt = now;
      rule.lastCheckedAt = now;
      rule.updatedAt = now;
    }

    this.saveLocalOnly();
    // Persist event & rule to Supabase BEFORE triggering any notification
    await this.supabase.insertWatchtowerEvent(created);
    if (rule) {
      await this.supabase.upsertWatchtowerRule(rule);
    }
    return created;
  }

  async savePushSubscription(
    sub: Omit<PushSubscriptionRecord, 'createdAt'>
  ): Promise<PushSubscriptionRecord[]> {
    const record: PushSubscriptionRecord = {
      ...sub,
      createdAt: new Date().toISOString(),
    };
    this.state.pushSubscriptions = [
      record,
      ...this.state.pushSubscriptions.filter(
        (s) => s.endpoint !== sub.endpoint
      ),
    ].slice(0, 50);
    this.saveLocalOnly();
    await this.supabase.upsertPushSubscription(record);
    return this.state.pushSubscriptions;
  }

  async removePushSubscription(endpoint: string): Promise<PushSubscriptionRecord[]> {
    this.state.pushSubscriptions = this.state.pushSubscriptions.filter(
      (s) => s.endpoint !== endpoint
    );
    this.saveLocalOnly();
    await this.supabase.deletePushSubscription(endpoint);
    return this.state.pushSubscriptions;
  }
}
