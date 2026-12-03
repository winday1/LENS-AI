import React, { useMemo, useState } from 'react';
import {
  Activity,
  BellPlus,
  CandlestickChart,
  CheckCheck,
  Flame,
  Layers,
  Pause,
  Play,
  Radar,
  RefreshCw,
  ShieldX,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import {
  AppNotification,
  SmartAlertCategory,
  Timeframe,
} from '../types/market.ts';
import { TIMEFRAMES, formatDateTime, formatTimeShort } from '../utils/format.ts';

type ViewTab = 'feed' | 'rules' | 'price-alerts';
type FilterType = 'ALL' | AppNotification['type'];

const SMART_CATEGORY_META: Record<
  SmartAlertCategory,
  { label: string; shortLabel: string; description: string }
> = {
  RESISTANCE_SUPPORT: {
    label: 'Approche Résistance / Support',
    shortLabel: 'Résistance / Support',
    description: 'Détecte l’approche d’un niveau clé de support ou résistance.',
  },
  MOMENTUM_SHIFT: {
    label: 'Changement de Momentum',
    shortLabel: 'Momentum',
    description: 'Croisement MACD, bascule RSI(14) ou croisement EMA 20/50.',
  },
  HIGH_VOLATILITY: {
    label: 'Forte Volatilité',
    shortLabel: 'Volatilité',
    description: 'Expansion anormale de l’ATR(14) ou de l’amplitude des bougies.',
  },
  TECHNICAL_PATTERN: {
    label: 'Configuration Technique',
    shortLabel: 'Config. Technique',
    description: 'Avalement, marteau, étoile filante, compression Bollinger.',
  },
  SCENARIO_INVALIDATION: {
    label: 'Invalidation de Scénario',
    shortLabel: 'Invalidation',
    description: 'Alerte immédiate lorsqu’un scénario actif est invalidé par le prix.',
  },
};

const ALL_SMART_CATEGORIES: SmartAlertCategory[] = [
  'RESISTANCE_SUPPORT',
  'MOMENTUM_SHIFT',
  'HIGH_VOLATILITY',
  'TECHNICAL_PATTERN',
  'SCENARIO_INVALIDATION',
];

function getCategoryIcon(category?: SmartAlertCategory) {
  switch (category) {
    case 'RESISTANCE_SUPPORT':
      return <Layers className="w-3.5 h-3.5 text-[#FFD400]" />;
    case 'MOMENTUM_SHIFT':
      return <TrendingUp className="w-3.5 h-3.5 text-[#FFD400]" />;
    case 'HIGH_VOLATILITY':
      return <Flame className="w-3.5 h-3.5 text-[#F5B800]" />;
    case 'TECHNICAL_PATTERN':
      return <CandlestickChart className="w-3.5 h-3.5 text-[#FFD400]" />;
    case 'SCENARIO_INVALIDATION':
      return <ShieldX className="w-3.5 h-3.5 text-red-400" />;
    default:
      return <Activity className="w-3.5 h-3.5 text-[#FFD400]" />;
  }
}

export const NotificationsPage: React.FC = () => {
  const {
    assets,
    notifications,
    smartAlertRules,
    alerts,
    markAllNotificationsRead,
    clearNotifications,
    createSmartAlertRule,
    updateSmartAlertRule,
    deleteSmartAlertRule,
    scanSmartAlerts,
    createAlert,
    deleteAlert,
    setSelectedAssetId,
    setSelectedTimeframe,
    setActivePage,
  } = useLens();

  const [activeTab, setActiveTab] = useState<ViewTab>('feed');
  const [typeFilter, setTypeFilter] = useState<FilterType>('ALL');
  const [smartCatFilter, setSmartCatFilter] = useState<
    'ALL' | SmartAlertCategory
  >('ALL');
  const [assetFilter, setAssetFilter] = useState<string>('ALL');
  const [tfFilter, setTfFilter] = useState<'ALL' | Timeframe>('ALL');

  const [scanningAll, setScanningAll] = useState(false);
  const [scanningRuleId, setScanningRuleId] = useState<string | null>(null);
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);

  // New Smart Alert Rule builder state
  const [ruleAssetId, setRuleAssetId] = useState<string>('BTC/USD');
  const [ruleTimeframe, setRuleTimeframe] = useState<Timeframe>('15m');
  const [ruleSensitivity, setRuleSensitivity] = useState<'NORMAL' | 'HIGH'>(
    'NORMAL'
  );
  const [ruleCategories, setRuleCategories] = useState<SmartAlertCategory[]>(
    ALL_SMART_CATEGORIES
  );
  const [creatingRule, setCreatingRule] = useState(false);
  const [ruleError, setRuleError] = useState<string | null>(null);

  // Price Alert form state
  const [priceAlertAsset, setPriceAlertAsset] = useState<string>('BTC/USD');
  const [priceAlertCondition, setPriceAlertCondition] = useState<
    'ABOVE' | 'BELOW'
  >('ABOVE');
  const [priceAlertTarget, setPriceAlertTarget] = useState<string>('');
  const [priceAlertError, setPriceAlertError] = useState<string | null>(null);

  const smartAlertsCount = useMemo(
    () => notifications.filter((n) => n.type === 'SMART_ALERT').length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (typeFilter !== 'ALL' && n.type !== typeFilter) return false;
      if (
        smartCatFilter !== 'ALL' &&
        n.smartCategory !== smartCatFilter
      ) {
        return false;
      }
      if (assetFilter !== 'ALL' && n.assetId !== assetFilter) return false;
      if (tfFilter !== 'ALL' && n.timeframe !== tfFilter) return false;
      return true;
    });
  }, [notifications, typeFilter, smartCatFilter, assetFilter, tfFilter]);

  const toggleRuleCategory = (cat: SmartAlertCategory) => {
    setRuleCategories((prev) => {
      if (prev.includes(cat)) {
        return prev.length > 1 ? prev.filter((c) => c !== cat) : prev;
      }
      return [...prev, cat];
    });
  };

  const handleScanAll = async () => {
    setScanningAll(true);
    setScanFeedback(null);
    try {
      const emitted = await scanSmartAlerts();
      setScanFeedback(
        emitted.length > 0
          ? `${emitted.length} nouvelle(s) alerte(s) intelligente(s) détectée(s) en direct.`
          : 'Analyse terminée : aucune nouvelle condition critique détectée sur les règles actives.'
      );
    } catch (err) {
      setScanFeedback(
        err instanceof Error ? err.message : 'Erreur lors du scan.'
      );
    } finally {
      setScanningAll(false);
    }
  };

  const handleScanRule = async (ruleId: string) => {
    setScanningRuleId(ruleId);
    setScanFeedback(null);
    try {
      const emitted = await scanSmartAlerts(ruleId);
      setScanFeedback(
        emitted.length > 0
          ? `${emitted.length} alerte(s) déclenchée(s) pour cette règle.`
          : 'Règle analysée sur les bougies réelles : seuil non atteint pour le moment.'
      );
    } catch (err) {
      setScanFeedback(
        err instanceof Error ? err.message : 'Erreur lors du scan.'
      );
    } finally {
      setScanningRuleId(null);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setRuleError(null);
    setScanFeedback(null);
    setCreatingRule(true);
    try {
      const emitted = await createSmartAlertRule({
        assetId: ruleAssetId,
        timeframe: ruleTimeframe,
        categories: ruleCategories,
        sensitivity: ruleSensitivity,
      });
      setScanFeedback(
        emitted.length > 0
          ? `Règle créée et ${emitted.length} alerte(s) détectée(s) immédiatement.`
          : `Règle enregistrée pour ${
              ruleAssetId === 'WATCHLIST' ? 'la Watchlist' : ruleAssetId
            } (${ruleTimeframe}). Surveillance active.`
      );
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'Erreur création de règle.'
      );
    } finally {
      setCreatingRule(false);
    }
  };

  const handleCreatePriceAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setPriceAlertError(null);
    const num = Number(priceAlertTarget);
    if (!Number.isFinite(num) || num <= 0) {
      setPriceAlertError('Veuillez saisir un prix cible valide.');
      return;
    }
    try {
      await createAlert({
        assetId: priceAlertAsset,
        condition: priceAlertCondition,
        targetPrice: num,
      });
      setPriceAlertTarget('');
    } catch (err) {
      setPriceAlertError(
        err instanceof Error ? err.message : 'Erreur création alerte.'
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Smart Alerts</h1>
          <p className="text-xs text-[#858585]">
            Détection intelligente en direct par actif et timeframe :
            résistances, momentum, volatilité, configurations techniques et
            invalidations de scénarios
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={scanningAll}
            onClick={() => void handleScanAll()}
            className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-60 text-[#080808] rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${scanningAll ? 'animate-spin' : ''}`}
            />
            <span>
              {scanningAll ? 'Analyse en cours...' : 'Scanner maintenant'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void markAllNotificationsRead()}
            className="px-3.5 py-2 bg-[#111111] border border-[#262626] hover:border-[#FFD400] rounded-lg text-xs text-white flex items-center gap-1.5 whitespace-nowrap"
          >
            <CheckCheck className="w-3.5 h-3.5 text-[#FFD400]" />
            <span>Tout marquer lu</span>
          </button>

          <button
            type="button"
            onClick={() => void clearNotifications()}
            className="px-3.5 py-2 bg-[#111111] border border-[#262626] hover:border-red-500 rounded-lg text-xs text-white flex items-center gap-1.5 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-400" />
            <span>Vider</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#1E1E1E] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('feed')}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'feed'
              ? 'bg-[#FFD400] text-[#080808] font-semibold'
              : 'bg-[#111111] text-[#858585] hover:text-white border border-[#1F1F1F]'
          }`}
        >
          Flux intelligent ({notifications.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('rules')}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'rules'
              ? 'bg-[#FFD400] text-[#080808] font-semibold'
              : 'bg-[#111111] text-[#858585] hover:text-white border border-[#1F1F1F]'
          }`}
        >
          Personnalisation Actif & Timeframe ({smartAlertRules.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('price-alerts')}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'price-alerts'
              ? 'bg-[#FFD400] text-[#080808] font-semibold'
              : 'bg-[#111111] text-[#858585] hover:text-white border border-[#1F1F1F]'
          }`}
        >
          Alertes prix cibles ({alerts.length})
        </button>
      </div>

      {scanFeedback && (
        <div className="px-4 py-3 bg-[#111111] border border-[#FFD400]/50 rounded-lg text-xs text-white flex items-center justify-between gap-3">
          <span>{scanFeedback}</span>
          <button
            type="button"
            onClick={() => setScanFeedback(null)}
            className="text-[#858585] hover:text-white text-xs"
          >
            Fermer
          </button>
        </div>
      )}

      {/* TAB 1: LIVE INTELLIGENT FEED */}
      {activeTab === 'feed' && (
        <div className="space-y-4">
          {/* Multi-criteria Filters: Type, Smart Category, Asset, Timeframe */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111111] border border-[#1F1F1F] rounded-lg p-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['ALL', 'Toutes'],
                  ['SMART_ALERT', `Smart Alerts (${smartAlertsCount})`],
                  ['SIGNAL', 'Signaux IA'],
                  ['PRICE_ALERT', 'Alertes Prix'],
                  ['SYSTEM', 'MT5 & Système'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTypeFilter(id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                    typeFilter === id
                      ? 'bg-[#FFD400] text-[#080808] font-semibold'
                      : 'bg-[#080808] text-[#858585] hover:text-white border border-[#222222]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filtrer par catégorie Smart Alert"
                value={smartCatFilter}
                onChange={(e) =>
                  setSmartCatFilter(
                    e.target.value as 'ALL' | SmartAlertCategory
                  )
                }
                className="bg-[#080808] border border-[#242424] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#FFD400]"
              >
                <option value="ALL">Toutes détections</option>
                {ALL_SMART_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {SMART_CATEGORY_META[cat].shortLabel}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrer par actif"
                value={assetFilter}
                onChange={(e) => setAssetFilter(e.target.value)}
                className="bg-[#080808] border border-[#242424] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#FFD400]"
              >
                <option value="ALL">Tous les actifs</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.symbol}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrer par timeframe"
                value={tfFilter}
                onChange={(e) =>
                  setTfFilter(e.target.value as 'ALL' | Timeframe)
                }
                className="bg-[#080808] border border-[#242424] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#FFD400]"
              >
                <option value="ALL">Tous TF</option>
                {TIMEFRAMES.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg divide-y divide-[#1A1A1A]">
            {filteredNotifications.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-xs text-[#858585]">
                  Aucune alerte correspondant à ces critères pour le moment.
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleScanAll()}
                    className="px-3.5 py-2 bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-xs font-semibold rounded-lg"
                  >
                    Lancer une détection en direct
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('rules')}
                    className="px-3.5 py-2 bg-[#080808] border border-[#242424] hover:border-[#FFD400] text-white text-xs rounded-lg"
                  >
                    Configurer mes règles
                  </button>
                </div>
              </div>
            ) : (
              filteredNotifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                    !n.read ? 'bg-[#151515]' : ''
                  }`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {n.smartCategory && getCategoryIcon(n.smartCategory)}
                      <span
                        className={`font-mono font-semibold ${
                          n.severity === 'positive'
                            ? 'text-emerald-400'
                            : n.severity === 'error'
                              ? 'text-red-400'
                              : n.severity === 'warning'
                                ? 'text-[#FFD400]'
                                : 'text-white'
                        }`}
                      >
                        {n.smartCategory
                          ? SMART_CATEGORY_META[n.smartCategory].shortLabel
                          : n.type}
                      </span>
                      {n.assetId && (
                        <>
                          <span className="text-[#858585]">·</span>
                          <span className="font-mono text-white font-semibold">
                            {n.assetId}
                          </span>
                        </>
                      )}
                      {n.timeframe && (
                        <>
                          <span className="text-[#858585]">·</span>
                          <span className="font-mono text-[#FFD400]">
                            {n.timeframe}
                          </span>
                        </>
                      )}
                      {!n.read && (
                        <>
                          <span className="text-[#858585]">·</span>
                          <span className="text-[11px] text-[#FFD400]">
                            Non lu
                          </span>
                        </>
                      )}
                    </div>

                    <div className="text-sm font-semibold text-white">
                      {n.title}
                    </div>
                    <p className="text-xs text-[#858585] leading-relaxed">
                      {n.message}
                    </p>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 text-xs shrink-0">
                    <span className="font-mono tabular-nums text-[#858585]">
                      {formatDateTime(n.createdAt)}
                    </span>
                    {n.assetId && (
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAssetId(n.assetId!);
                            if (n.timeframe) setSelectedTimeframe(n.timeframe);
                            setActivePage('live-markets');
                          }}
                          className="text-white hover:text-[#FFD400] hover:underline whitespace-nowrap"
                        >
                          Graphique
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAssetId(n.assetId!);
                            setActivePage('demo-trading');
                          }}
                          className="text-[#FFD400] hover:underline font-medium whitespace-nowrap"
                        >
                          Ouvrir MT5
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOMIZATION BY ASSET & TIMEFRAME */}
      {activeTab === 'rules' && (
        <div className="space-y-6">
          {/* Rule Creation Card */}
          <form
            onSubmit={(e) => void handleCreateRule(e)}
            className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Personnaliser une règle Smart Alert
                </h2>
                <p className="text-xs text-[#858585]">
                  Choisissez l’actif, l’unité de temps (timeframe) et les
                  conditions intelligentes à surveiller en continu
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] text-[#858585] mb-1.5">
                  Actif ou groupe d’actifs
                </label>
                <select
                  value={ruleAssetId}
                  onChange={(e) => setRuleAssetId(e.target.value)}
                  className="w-full bg-[#080808] border border-[#242424] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#FFD400]"
                >
                  <option value="WATCHLIST">
                    Tous les actifs suivis (Watchlist)
                  </option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.symbol} — {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#858585] mb-1.5">
                  Timeframe analysé
                </label>
                <select
                  value={ruleTimeframe}
                  onChange={(e) => setRuleTimeframe(e.target.value as Timeframe)}
                  className="w-full bg-[#080808] border border-[#242424] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#FFD400]"
                >
                  {TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#858585] mb-1.5">
                  Sensibilité de détection
                </label>
                <select
                  value={ruleSensitivity}
                  onChange={(e) =>
                    setRuleSensitivity(e.target.value as 'NORMAL' | 'HIGH')
                  }
                  className="w-full bg-[#080808] border border-[#242424] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#FFD400]"
                >
                  <option value="NORMAL">
                    Normale (signaux sélectifs et confirmés)
                  </option>
                  <option value="HIGH">
                    Élevée (détection anticipée et réactive)
                  </option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] text-[#858585]">
                Types d’alertes intelligentes activées
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {ALL_SMART_CATEGORIES.map((cat) => {
                  const selected = ruleCategories.includes(cat);
                  const meta = SMART_CATEGORY_META[cat];
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleRuleCategory(cat)}
                      className={`p-3 rounded-lg border text-left transition-colors ${
                        selected
                          ? 'bg-[#17150A] border-[#FFD400] text-white'
                          : 'bg-[#080808] border-[#222222] text-[#858585] hover:text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                        <span className="flex items-center gap-2">
                          {getCategoryIcon(cat)}
                          <span>{meta.label}</span>
                        </span>
                        <span
                          className={`text-[10px] font-mono ${
                            selected ? 'text-[#FFD400]' : 'text-[#858585]'
                          }`}
                        >
                          {selected ? 'ACTIF' : 'OFF'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#858585] leading-snug">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {ruleError && (
              <div className="text-xs text-red-400">{ruleError}</div>
            )}

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={creatingRule}
                className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-60 text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap"
              >
                <Radar className="w-3.5 h-3.5" />
                <span>
                  {creatingRule
                    ? 'Activation...'
                    : 'Créer et activer cette Smart Alert'}
                </span>
              </button>
            </div>
          </form>

          {/* Active Rules List */}
          <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E1E1E] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                Règles personnalisées ({smartAlertRules.length})
              </h2>
              <span className="text-xs text-[#858585]">
                Surveillance automatique continue sur les flux temps réel
              </span>
            </div>

            {smartAlertRules.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#858585]">
                Aucune règle Smart Alert configurée. Créez votre première règle
                ci-dessus.
              </div>
            ) : (
              <div className="divide-y divide-[#1A1A1A]">
                {smartAlertRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <span className="font-semibold text-white text-sm">
                          {rule.symbol}
                        </span>
                        <span className="text-[#858585]">·</span>
                        <select
                          aria-label={`Timeframe pour ${rule.symbol}`}
                          value={rule.timeframe}
                          onChange={(e) =>
                            void updateSmartAlertRule(rule.id, {
                              timeframe: e.target.value as Timeframe,
                            })
                          }
                          className="bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded px-2 py-0.5 text-xs font-mono text-[#FFD400] outline-none"
                        >
                          {TIMEFRAMES.map((tf) => (
                            <option key={tf} value={tf}>
                              {tf}
                            </option>
                          ))}
                        </select>
                        <span className="text-[#858585]">·</span>
                        <button
                          type="button"
                          onClick={() =>
                            void updateSmartAlertRule(rule.id, {
                              sensitivity:
                                rule.sensitivity === 'HIGH'
                                  ? 'NORMAL'
                                  : 'HIGH',
                            })
                          }
                          className="text-xs text-[#858585] hover:text-white"
                        >
                          Sensibilité :{' '}
                          <span className="text-white font-medium">
                            {rule.sensitivity === 'HIGH' ? 'Élevée' : 'Normale'}
                          </span>
                        </button>
                        <span className="text-[#858585]">·</span>
                        <span
                          className={`font-mono ${
                            rule.active ? 'text-emerald-400' : 'text-[#858585]'
                          }`}
                        >
                          {rule.active ? 'ACTIVE' : 'EN PAUSE'}
                        </span>
                      </div>

                      <div className="text-xs text-[#858585] leading-relaxed">
                        {rule.categories
                          .map((c) => SMART_CATEGORY_META[c].shortLabel)
                          .join(' · ')}
                      </div>

                      <div className="text-[11px] font-mono tabular-nums text-[#858585]">
                        Déclenchements : {rule.triggerCount}
                        {rule.lastTriggeredAt
                          ? ` · Dernier : ${formatTimeShort(rule.lastTriggeredAt)}`
                          : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={scanningRuleId === rule.id}
                        onClick={() => void handleScanRule(rule.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#080808] border border-[#242424] hover:border-[#FFD400] text-xs text-white flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 text-[#FFD400] ${
                            scanningRuleId === rule.id ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Scanner</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void updateSmartAlertRule(rule.id, {
                            active: !rule.active,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#080808] border border-[#242424] hover:border-[#FFD400] text-xs text-white flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {rule.active ? (
                          <>
                            <Pause className="w-3.5 h-3.5 text-[#F5B800]" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Activer</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        aria-label={`Supprimer la règle ${rule.symbol}`}
                        onClick={() => void deleteSmartAlertRule(rule.id)}
                        className="p-2 rounded-lg text-[#858585] hover:text-red-400 hover:bg-[#191919]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PRICE TARGET ALERTS */}
      {activeTab === 'price-alerts' && (
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Alertes de seuils de prix (WebSocket)
            </h2>
            <p className="text-xs text-[#858585]">
              Déclenchement instantané dès qu’un cours réel atteint un niveau
              précis
            </p>
          </div>

          <form
            onSubmit={(e) => void handleCreatePriceAlert(e)}
            className="flex flex-wrap items-end gap-3"
          >
            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Actif
              </label>
              <select
                value={priceAlertAsset}
                onChange={(e) => setPriceAlertAsset(e.target.value)}
                className="bg-[#080808] border border-[#242424] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#FFD400]"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.symbol}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Condition
              </label>
              <select
                value={priceAlertCondition}
                onChange={(e) =>
                  setPriceAlertCondition(e.target.value as 'ABOVE' | 'BELOW')
                }
                className="bg-[#080808] border border-[#242424] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#FFD400]"
              >
                <option value="ABOVE">Franchit à la hausse (≥)</option>
                <option value="BELOW">Casse à la baisse (≤)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Prix cible
              </label>
              <input
                type="number"
                step="any"
                value={priceAlertTarget}
                onChange={(e) => setPriceAlertTarget(e.target.value)}
                placeholder="Ex: 95000"
                className="bg-[#080808] border border-[#242424] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#FFD400] w-36"
              />
            </div>

            <button
              type="submit"
              className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-1.5"
            >
              <BellPlus className="w-3.5 h-3.5" />
              <span>Créer l’alerte</span>
            </button>
          </form>

          {priceAlertError && (
            <div className="text-xs text-red-400">{priceAlertError}</div>
          )}

          <div className="divide-y divide-[#1A1A1A]">
            {alerts.length === 0 ? (
              <div className="py-6 text-xs text-[#858585]">
                Aucune alerte de seuil de prix configurée.
              </div>
            ) : (
              alerts.map((al) => (
                <div
                  key={al.id}
                  className="py-3 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="font-semibold text-white">{al.symbol}</span>
                    <span className="text-[#858585]">
                      {al.condition === 'ABOVE' ? '≥' : '≤'} {al.targetPrice}
                    </span>
                    <span
                      className={
                        al.active ? 'text-emerald-400' : 'text-[#FFD400]'
                      }
                    >
                      {al.active ? 'ACTIVE' : 'DÉCLENCHÉE'}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Supprimer l'alerte"
                    onClick={() => void deleteAlert(al.id)}
                    className="text-[#858585] hover:text-red-400 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
