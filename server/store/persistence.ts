import fs from 'fs';
import path from 'path';
import {
  AiAnalysisResult,
  AppNotification,
  DemoPosition,
  JournalEntry,
  PendingMt5Order,
  PriceAlert,
  SmartAlertRule,
  UserSettings,
  WeeklyJournalReport,
} from '../../src/types/market.ts';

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
  settings: UserSettings;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'lens-store.json');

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
  if (category === 'FOREX') return 10000; // Mini-lot friendly for $100k demo account
  if (symbol === 'XAU/USD') return 10;
  if (category === 'INDICES' || category === 'STOCKS') return 10;
  return 1; // Crypto: 1 lot = 1 coin
}

export class LensStore {
  private state: PersistedState;

  constructor() {
    this.state = this.load();
  }

  private ensureSafePath(): void {
    if (!STORE_FILE.startsWith(DATA_DIR + path.sep)) {
      throw new Error('Invalid store path');
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private load(): PersistedState {
    try {
      this.ensureSafePath();
      if (!fs.existsSync(STORE_FILE)) {
        fs.writeFileSync(STORE_FILE, JSON.stringify(DEFAULT_STATE, null, 2));
        return structuredClone(DEFAULT_STATE);
      }
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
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

  private save(): void {
    try {
      this.ensureSafePath();
      fs.writeFileSync(STORE_FILE, JSON.stringify(this.state, null, 2));
    } catch (err) {
      console.error('Failed to persist store:', err);
    }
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
    const marginRequired = (pos.quantity * pos.entryPrice) / 10; // MT5 1:10 demo leverage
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
}
