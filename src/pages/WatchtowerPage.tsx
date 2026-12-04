import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  BellRing,
  Check,
  Database,
  Eye,
  LineChart,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import {
  Timeframe,
  WatchtowerEvent,
  WatchtowerEventType,
  WatchtowerOptionsConfig,
  WatchtowerRule,
} from '../types/market.ts';
import {
  TIMEFRAMES,
  formatDateTime,
  formatPercent,
  formatPrice,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

const EVENT_TYPE_LABELS: Record<WatchtowerEventType, string> = {
  PRICE_MONITORING: 'Price Monitoring',
  MARKET_MOVEMENT: 'Market Movement Detection',
  VOLATILITY_MONITORING: 'Volatility Monitoring',
  TREND_CHANGE: 'Trend Change Detection',
  TECHNICAL_PATTERN: 'Technical Pattern Detection',
  AI_ANALYSIS: 'AI Analysis Monitoring',
};

function buildDefaultOptions(
  currentPrice?: number | null
): WatchtowerOptionsConfig {
  return {
    priceMonitoring: {
      enabled: false,
      condition: 'ABOVE',
      targetPrice:
        currentPrice && Number.isFinite(currentPrice)
          ? Number(currentPrice.toFixed(currentPrice < 10 ? 4 : 2))
          : null,
    },
    marketMovement: { enabled: true },
    volatilityMonitoring: { enabled: true },
    trendChange: { enabled: true },
    technicalPattern: { enabled: true },
    aiAnalysisMonitoring: { enabled: true },
  };
}

function getEnabledOptionLabels(opts: WatchtowerOptionsConfig): string[] {
  const labels: string[] = [];
  if (opts.priceMonitoring.enabled) {
    const dir = opts.priceMonitoring.condition === 'ABOVE' ? '≥' : '≤';
    const target = opts.priceMonitoring.targetPrice;
    labels.push(
      target !== null ? `Price ${dir} ${target}` : 'Price Monitoring'
    );
  }
  if (opts.marketMovement.enabled) labels.push('Market Movement');
  if (opts.volatilityMonitoring.enabled) labels.push('Volatility');
  if (opts.trendChange.enabled) labels.push('Trend Change');
  if (opts.technicalPattern.enabled) labels.push('Technical Pattern');
  if (opts.aiAnalysisMonitoring.enabled) labels.push('AI Analysis');
  return labels;
}

export const WatchtowerPage: React.FC = () => {
  const {
    assets,
    quotesMap,
    health,
    transportMode,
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
    openAnalysisInAnalyzer,
    setSelectedAssetId,
    setActivePage,
  } = useLens();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<WatchtowerRule | null>(null);

  const [assetSearch, setAssetSearch] = useState('');
  const [formAssetId, setFormAssetId] = useState<string>('BTC/USD');
  const [formTimeframe, setFormTimeframe] = useState<Timeframe>('15m');
  const [formOptions, setFormOptions] = useState<WatchtowerOptionsConfig>(() =>
    buildDefaultOptions()
  );
  const [priceInput, setPriceInput] = useState<string>('');

  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [historyFilterAsset, setHistoryFilterAsset] = useState<string>('ALL');

  useEffect(() => {
    void refreshWatchtower();
  }, [refreshWatchtower]);

  const filteredAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter(
      (a) =>
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [assets, assetSearch]);

  const filteredEvents = useMemo(() => {
    if (historyFilterAsset === 'ALL') return watchtowerEvents;
    return watchtowerEvents.filter((e) => e.assetId === historyFilterAsset);
  }, [watchtowerEvents, historyFilterAsset]);

  const activeRulesCount = useMemo(
    () => watchtowerRules.filter((r) => r.active).length,
    [watchtowerRules]
  );

  const openAddModal = () => {
    setEditingRule(null);
    const defaultId = assets[0]?.id ?? 'BTC/USD';
    const live = quotesMap[defaultId]?.price ?? null;
    setFormAssetId(defaultId);
    setFormTimeframe('15m');
    const opts = buildDefaultOptions(live);
    setFormOptions(opts);
    setPriceInput(
      opts.priceMonitoring.targetPrice !== null
        ? String(opts.priceMonitoring.targetPrice)
        : ''
    );
    setAssetSearch('');
    setFeedback(null);
    setModalOpen(true);
  };

  const openConfigureModal = (rule: WatchtowerRule) => {
    setEditingRule(rule);
    setFormAssetId(rule.assetId);
    setFormTimeframe(rule.timeframe);
    setFormOptions({
      priceMonitoring: { ...rule.options.priceMonitoring },
      marketMovement: { ...rule.options.marketMovement },
      volatilityMonitoring: { ...rule.options.volatilityMonitoring },
      trendChange: { ...rule.options.trendChange },
      technicalPattern: { ...rule.options.technicalPattern },
      aiAnalysisMonitoring: { ...rule.options.aiAnalysisMonitoring },
    });
    setPriceInput(
      rule.options.priceMonitoring.targetPrice !== null
        ? String(rule.options.priceMonitoring.targetPrice)
        : ''
    );
    setFeedback(null);
    setModalOpen(true);
  };

  const handleSelectAssetInModal = (assetId: string) => {
    setFormAssetId(assetId);
    const live = quotesMap[assetId]?.price ?? null;
    if (live !== null && !editingRule) {
      const decimals =
        assets.find((a) => a.id === assetId)?.decimals ?? 2;
      const rounded = Number(live.toFixed(decimals));
      setPriceInput(String(rounded));
      setFormOptions((prev) => ({
        ...prev,
        priceMonitoring: {
          ...prev.priceMonitoring,
          targetPrice: rounded,
        },
      }));
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const parsedTarget =
        priceInput.trim() !== '' ? Number(priceInput.replace(',', '.')) : null;
      if (
        formOptions.priceMonitoring.enabled &&
        (parsedTarget === null || !Number.isFinite(parsedTarget) || parsedTarget <= 0)
      ) {
        throw new Error(
          'Veuillez saisir un seuil de prix valide pour Price Monitoring.'
        );
      }

      const payloadOptions: WatchtowerOptionsConfig = {
        ...formOptions,
        priceMonitoring: {
          ...formOptions.priceMonitoring,
          targetPrice:
            parsedTarget !== null && Number.isFinite(parsedTarget)
              ? parsedTarget
              : null,
        },
      };

      const anyEnabled =
        payloadOptions.priceMonitoring.enabled ||
        payloadOptions.marketMovement.enabled ||
        payloadOptions.volatilityMonitoring.enabled ||
        payloadOptions.trendChange.enabled ||
        payloadOptions.technicalPattern.enabled ||
        payloadOptions.aiAnalysisMonitoring.enabled;

      if (!anyEnabled) {
        throw new Error(
          'Activez au moins une option de surveillance avant de valider.'
        );
      }

      if (editingRule) {
        await updateWatchtowerRule(editingRule.id, {
          timeframe: formTimeframe,
          options: payloadOptions,
        });
        setFeedback({
          type: 'ok',
          text: `Surveillance ${editingRule.symbol} (${formTimeframe}) mise à jour.`,
        });
      } else {
        const emitted = await createWatchtowerRule({
          assetId: formAssetId,
          timeframe: formTimeframe,
          active: true,
          options: payloadOptions,
        });
        setFeedback({
          type: 'ok',
          text:
            emitted.length > 0
              ? `Surveillance ajoutée pour ${formAssetId} (${emitted.length} événement(s) détecté(s)).`
              : `Surveillance active ajoutée pour ${formAssetId} (${formTimeframe}).`,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur Watchtower.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleManualScan = async () => {
    setScanning(true);
    setFeedback(null);
    try {
      const emitted = await scanWatchtower(undefined, true);
      setFeedback({
        type: 'ok',
        text:
          emitted.length > 0
            ? `${emitted.length} nouvel(s) événement(s) détecté(s) sur les flux réels.`
            : 'Cycle Watchtower terminé — aucune nouvelle anomalie significative.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur scan Watchtower.',
      });
    } finally {
      setScanning(false);
    }
  };

  const handleToggleRule = async (rule: WatchtowerRule) => {
    setBusyRuleId(rule.id);
    try {
      await updateWatchtowerRule(rule.id, { active: !rule.active });
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleDeleteRule = async (rule: WatchtowerRule) => {
    setBusyRuleId(rule.id);
    try {
      await deleteWatchtowerRule(rule.id);
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleToggleWebPush = async () => {
    setFeedback(null);
    try {
      if (webPushEnabled) {
        await disableWebPush();
        setFeedback({
          type: 'ok',
          text: 'Notifications Web Push désactivées sur cet appareil.',
        });
      } else {
        await enableWebPush();
        setFeedback({
          type: 'ok',
          text: 'Notifications Web Push en arrière-plan activées.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Impossible de configurer Web Push.',
      });
    }
  };

  const handleTestWebPush = async () => {
    const res = await testWebPush();
    setFeedback({
      type: res.sent > 0 ? 'ok' : 'err',
      text:
        res.sent > 0
          ? `Notification Push test envoyée (${res.sent} appareil(s)).`
          : 'Aucun appareil Web Push abonné.',
    });
  };

  const handleViewAnalysis = (rule: WatchtowerRule) => {
    const linked = watchtowerEvents.find(
      (e) => e.assetId === rule.assetId && e.linkedAnalysisId
    );
    openAnalysisInAnalyzer(
      rule.assetId,
      rule.timeframe,
      linked?.linkedAnalysisId
    );
  };

  const renderEventHistoryItem = (ev: WatchtowerEvent) => {
    const toneBorder =
      ev.severity === 'positive'
        ? 'border-l-emerald-400'
        : ev.severity === 'error'
          ? 'border-l-red-400'
          : ev.severity === 'warning'
            ? 'border-l-[#FFD400]'
            : 'border-l-[#858585]';

    return (
      <div
        key={ev.id}
        className={`p-4 bg-[#0B0B0B] border border-[#1E1E1E] border-l-2 ${toneBorder} rounded-lg space-y-2.5`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-white">{ev.symbol}</span>
              <span className="text-[#858585]">·</span>
              <span className="font-mono text-[#FFD400]">{ev.timeframe}</span>
              <span className="text-[#858585]">·</span>
              <span className="text-[#858585]">
                {EVENT_TYPE_LABELS[ev.eventType]}
              </span>
            </div>
            <h4 className="text-sm font-semibold text-white">{ev.title}</h4>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#858585]">
            {formatDateTime(ev.createdAt)}
          </span>
        </div>

        <div className="text-xs font-mono text-[#D4D4D4] bg-[#111111] border border-[#1C1C1C] rounded px-3 py-2">
          {ev.observedData}
        </div>

        <p className="text-xs text-[#A3A3A3] leading-relaxed">
          {ev.aiExplanation}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex items-center gap-3 text-[#858585]">
            {ev.pushedAt && (
              <span className="flex items-center gap-1 text-emerald-400">
                <BellRing className="w-3.5 h-3.5" />
                <span>Push envoyé</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedAssetId(ev.assetId);
                setActivePage('live-markets');
              }}
              className="text-xs text-[#858585] hover:text-white flex items-center gap-1"
            >
              <LineChart className="w-3.5 h-3.5" />
              <span>Graphique</span>
            </button>
            <button
              type="button"
              onClick={() =>
                openAnalysisInAnalyzer(
                  ev.assetId,
                  ev.timeframe,
                  ev.linkedAnalysisId
                )
              }
              className="text-xs font-semibold text-[#FFD400] hover:underline"
            >
              Voir l’analyse détaillée →
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Eye className="w-6 h-6 text-[#FFD400]" />
            <span>WATCHTOWER</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#858585] mt-1">
            Intelligent Market Surveillance — Surveillance multi-actifs en
            arrière-plan sur données réelles
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {webPushSupported && (
            <button
              type="button"
              disabled={webPushBusy}
              onClick={() => void handleToggleWebPush()}
              className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border flex items-center gap-2 transition-colors min-h-[40px] ${
                webPushEnabled
                  ? 'bg-[#111111] border-emerald-500/50 text-emerald-400 hover:bg-[#161616]'
                  : 'bg-[#111111] border-[#262626] text-white hover:border-[#FFD400]'
              }`}
            >
              {webPushEnabled ? (
                <BellRing className="w-4 h-4" />
              ) : (
                <Bell className="w-4 h-4 text-[#FFD400]" />
              )}
              <span>
                {webPushBusy
                  ? 'Configuration...'
                  : webPushEnabled
                    ? 'Push arrière-plan actif'
                    : 'Activer Web Push'}
              </span>
            </button>
          )}

          {webPushEnabled && (
            <button
              type="button"
              onClick={() => void handleTestWebPush()}
              className="px-3 py-2.5 rounded-lg text-xs bg-[#111111] border border-[#262626] text-[#858585] hover:text-white min-h-[40px]"
            >
              Tester Push
            </button>
          )}

          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleManualScan()}
            className="px-3.5 py-2.5 rounded-lg text-xs font-medium bg-[#111111] border border-[#262626] hover:border-[#FFD400] text-white flex items-center gap-2 min-h-[40px]"
          >
            <RefreshCw
              className={`w-4 h-4 text-[#FFD400] ${scanning ? 'animate-spin' : ''}`}
            />
            <span>{scanning ? 'Scan en cours...' : 'Scanner maintenant'}</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-2.5 rounded-lg text-xs font-semibold bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] flex items-center gap-2 transition-colors min-h-[40px]"
          >
            <Plus className="w-4 h-4" />
            <span>Add Surveillance</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-[#111111] border-[#FFD400]/50 text-white'
              : 'bg-red-950/30 border-red-500/50 text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[#858585] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* System Summary Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">Actifs surveillés</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-white">
              {activeRulesCount}
            </span>
            <span className="text-xs text-[#858585]">
              actives / {watchtowerRules.length} configurée(s)
            </span>
          </div>
          <div className="mt-2 text-xs text-[#858585]">
            Dernier cycle :{' '}
            <span className="font-mono text-white">
              {formatDateTime(watchtowerStatus?.lastCycleAt)}
            </span>
          </div>
        </div>

        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">Alertes détectées</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#FFD400]">
              {watchtowerEvents.length}
            </span>
            <span className="text-xs text-[#858585]">événements enregistrés</span>
          </div>
          <div className="mt-2 text-xs text-[#858585]">
            Abonnés Web Push :{' '}
            <span className="font-mono text-white">
              {watchtowerStatus?.pushSubscribersCount ?? 0}
            </span>
          </div>
        </div>

        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">Statut général du système</div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                health?.overallStatus === 'LIVE DATA'
                  ? 'bg-emerald-400'
                  : 'bg-[#FFD400]'
              }`}
            />
            <span className="text-base font-bold text-white">
              {activeRulesCount > 0 ? 'Surveillance active' : 'En veille'}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#858585]">
            <span className="flex items-center gap-1">
              <Database className="w-3.5 h-3.5 text-[#FFD400]" />
              <span>
                {watchtowerStatus?.supabaseConfigured
                  ? watchtowerStatus.supabaseSyncOk
                    ? 'Supabase synchronisé'
                    : 'Supabase en erreur'
                  : 'Stockage serveur local'}
              </span>
            </span>
            <span>·</span>
            <span className="font-mono">
              {transportMode === 'ws' ? 'WebSocket 24/7' : 'Serverless HTTPS'}
            </span>
          </div>
        </div>
      </div>

      {/* Surveillance Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
            Actifs sous surveillance ({watchtowerRules.length})
          </h2>
          <span className="text-xs text-[#858585]">
            Évaluation serveur continue + interprétation Groq non prescriptive
          </span>
        </div>

        {watchtowerRules.length === 0 ? (
          <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-8 text-center space-y-3">
            <Eye className="w-8 h-8 text-[#FFD400] mx-auto" />
            <div className="text-base font-semibold text-white">
              Aucune surveillance Watchtower configurée
            </div>
            <p className="text-xs text-[#858585] max-w-md mx-auto leading-relaxed">
              Ajoutez un actif (BTC/USD, ETH/USD, EUR/USD, XAU/USD...) pour
              détecter automatiquement franchissements de prix, pics de
              volatilité, figures techniques et retournements en arrière-plan.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="px-4 py-2.5 rounded-lg bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-xs font-semibold inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Add Surveillance</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {watchtowerRules.map((rule) => {
              const assetDef = assets.find((a) => a.id === rule.assetId);
              const quote = quotesMap[rule.assetId];
              const decimals = assetDef?.decimals ?? 2;
              const enabledList = getEnabledOptionLabels(rule.options);
              const busy = busyRuleId === rule.id;

              return (
                <div
                  key={rule.id}
                  className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-bold text-white">
                            {rule.symbol}
                          </span>
                          <span className="text-xs font-mono text-[#FFD400]">
                            {rule.timeframe}
                          </span>
                        </div>
                        <div className="text-xs text-[#858585]">
                          {rule.assetName}
                          {assetDef
                            ? ` · ${getProviderLabel(assetDef.provider)}`
                            : ''}
                        </div>
                      </div>

                      <span
                        className={`text-xs font-mono font-semibold ${
                          rule.active ? 'text-emerald-400' : 'text-[#858585]'
                        }`}
                      >
                        {rule.active ? 'ACTIVE' : 'EN PAUSE'}
                      </span>
                    </div>

                    {/* Live Price & Change */}
                    <div className="bg-[#080808] border border-[#1C1C1C] rounded-lg px-3.5 py-2.5 flex items-center justify-between">
                      <div>
                        <div className="text-[11px] text-[#858585]">
                          Prix réel
                        </div>
                        <div className="text-lg font-bold font-mono tabular-nums text-white">
                          {quote && quote.price !== null
                            ? formatPrice(quote.price, decimals)
                            : 'DATA UNAVAILABLE'}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-[#858585]">
                          Variation 24h
                        </div>
                        <div
                          className={`text-sm font-mono tabular-nums font-semibold ${
                            (quote?.changePercent ?? 0) > 0
                              ? 'text-emerald-400'
                              : (quote?.changePercent ?? 0) < 0
                                ? 'text-red-400'
                                : 'text-[#858585]'
                          }`}
                        >
                          {formatPercent(quote?.changePercent)}
                        </div>
                        {quote && (
                          <div
                            className={`text-[10px] font-mono ${getStatusColorClass(
                              quote.status
                            )}`}
                          >
                            {quote.status}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Active Modules List */}
                    <div>
                      <div className="text-[11px] text-[#858585] mb-1.5">
                        Surveillances activées
                      </div>
                      <div className="text-xs text-[#D4D4D4] leading-relaxed">
                        {enabledList.join(' · ')}
                      </div>
                    </div>

                    {/* Metadata */}
                    <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-[#1A1A1A]">
                      <div>
                        <div className="text-[11px] text-[#858585]">
                          Dernière MAJ
                        </div>
                        <div className="font-mono tabular-nums text-white">
                          {formatDateTime(rule.lastCheckedAt ?? rule.updatedAt)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-[#858585]">
                          Événements
                        </div>
                        <div className="font-mono tabular-nums text-[#FFD400] font-semibold">
                          {rule.eventsCount}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="pt-3 border-t border-[#1A1A1A] flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleViewAnalysis(rule)}
                      className="flex-1 min-w-[110px] px-3 py-2 rounded-lg bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>View Analysis</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openConfigureModal(rule)}
                      className="px-2.5 py-2 rounded-lg bg-[#191919] hover:bg-[#242424] text-white text-xs flex items-center gap-1"
                      title="Configure"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>Configure</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleRule(rule)}
                      className="px-2.5 py-2 rounded-lg bg-[#191919] hover:bg-[#242424] text-white text-xs flex items-center gap-1 disabled:opacity-50"
                      title={rule.active ? 'Pause' : 'Resume'}
                    >
                      {rule.active ? (
                        <>
                          <Pause className="w-3.5 h-3.5 text-[#FFD400]" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Resume</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteRule(rule)}
                      aria-label={`Supprimer ${rule.symbol}`}
                      className="p-2 rounded-lg bg-[#191919] hover:bg-red-950/60 text-[#858585] hover:text-red-400 disabled:opacity-50"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Event History */}
      <section className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
              Historique des événements Watchtower ({filteredEvents.length})
            </h2>
            <p className="text-xs text-[#858585] mt-0.5">
              Observations techniques descriptives basées sur les flux réels.
              Ne constitue pas un conseil d’investissement.
            </p>
          </div>

          <select
            value={historyFilterAsset}
            onChange={(e) => setHistoryFilterAsset(e.target.value)}
            className="bg-[#080808] border border-[#262626] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#FFD400]"
          >
            <option value="ALL">Tous les actifs</option>
            {watchtowerRules.map((r) => (
              <option key={r.id} value={r.assetId}>
                {r.symbol}
              </option>
            ))}
          </select>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#858585]">
            Aucun événement détecté pour le moment. Les détections apparaîtront
            ici avec leur explication technique complète.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredEvents.slice(0, 40).map(renderEventHistoryItem)}
          </div>
        )}
      </section>

      {/* Add / Configure Surveillance Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-2xl bg-[#111111] border border-[#262626] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-[#1E1E1E] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">
                  {editingRule
                    ? `Configurer ${editingRule.symbol}`
                    : 'Ajouter une surveillance Watchtower'}
                </h3>
                <p className="text-xs text-[#858585]">
                  Sélectionnez l’actif, la timeframe et les modules d’écoute en
                  arrière-plan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 text-[#858585] hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveRule(e)}
              className="p-5 overflow-y-auto space-y-5"
            >
              {/* Asset Picker (Create Mode) */}
              {!editingRule && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-white block">
                    Actif financier (flux connectés)
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#858585] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={assetSearch}
                      onChange={(e) => setAssetSearch(e.target.value)}
                      placeholder="Rechercher BTC/USD, ETH/USD, EUR/USD, XAU/USD..."
                      className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder-[#858585] outline-none"
                    />
                  </div>
                  <div className="max-h-44 overflow-y-auto bg-[#080808] border border-[#222222] rounded-lg divide-y divide-[#181818]">
                    {filteredAssets.map((a) => {
                      const q = quotesMap[a.id];
                      const selected = formAssetId === a.id;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => handleSelectAssetInModal(a.id)}
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between text-left text-xs transition-colors ${
                            selected
                              ? 'bg-[#FFD400]/15 text-white'
                              : 'hover:bg-[#141414] text-[#D4D4D4]'
                          }`}
                        >
                          <div>
                            <div className="font-semibold text-white">
                              {a.symbol}{' '}
                              <span className="text-[#858585] font-normal">
                                · {a.name}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#858585]">
                              {getProviderLabel(a.provider)}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            {q && q.price !== null ? (
                              <span className="text-white">
                                {formatPrice(q.price, a.decimals)}
                              </span>
                            ) : (
                              <span className="text-[#858585]">
                                DATA UNAVAILABLE
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Timeframe Selection */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-white block">
                  Unité de temps surveillée
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setFormTimeframe(tf)}
                      className={`px-3 py-1.5 rounded text-xs font-mono transition-colors ${
                        formTimeframe === tf
                          ? 'bg-[#FFD400] text-[#080808] font-bold'
                          : 'bg-[#080808] border border-[#242424] text-[#858585] hover:text-white'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>

              {/* 6 Configuration Modules */}
              <div className="space-y-2.5">
                <label className="text-xs font-semibold text-white block">
                  Modules de détection
                </label>

                {/* 1. Price Monitoring with Threshold */}
                <div className="bg-[#080808] border border-[#222222] rounded-lg p-3.5 space-y-3">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Price Monitoring
                      </div>
                      <div className="text-[11px] text-[#858585]">
                        Déclenche une alerte lorsque le cours réel franchit le
                        seuil défini.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={formOptions.priceMonitoring.enabled}
                      onChange={(e) =>
                        setFormOptions((prev) => ({
                          ...prev,
                          priceMonitoring: {
                            ...prev.priceMonitoring,
                            enabled: e.target.checked,
                          },
                        }))
                      }
                      className="w-4 h-4 accent-[#FFD400]"
                    />
                  </label>

                  {formOptions.priceMonitoring.enabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#181818]">
                      <div>
                        <label className="text-[11px] text-[#858585] block mb-1">
                          Condition
                        </label>
                        <select
                          value={formOptions.priceMonitoring.condition}
                          onChange={(e) =>
                            setFormOptions((prev) => ({
                              ...prev,
                              priceMonitoring: {
                                ...prev.priceMonitoring,
                                condition:
                                  e.target.value === 'BELOW'
                                    ? 'BELOW'
                                    : 'ABOVE',
                              },
                            }))
                          }
                          className="w-full bg-[#111111] border border-[#262626] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#FFD400]"
                        >
                          <option value="ABOVE">
                            Supérieur ou égal (ABOVE)
                          </option>
                          <option value="BELOW">
                            Inférieur ou égal (BELOW)
                          </option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] text-[#858585] block mb-1">
                          Seuil de prix
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={priceInput}
                          onChange={(e) => setPriceInput(e.target.value)}
                          placeholder="Ex: 85000"
                          className="w-full bg-[#111111] border border-[#262626] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#FFD400]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Remaining 5 toggles */}
                {(
                  [
                    {
                      key: 'marketMovement',
                      title: 'Market Movement Detection',
                      desc: 'Détecte impulsions rapides et variations significatives sur les bougies récentes.',
                    },
                    {
                      key: 'volatilityMonitoring',
                      title: 'Volatility Monitoring',
                      desc: 'Mesure l’expansion de volatilité (ATR & Bollinger) hors norme.',
                    },
                    {
                      key: 'trendChange',
                      title: 'Trend Change Detection',
                      desc: 'Identifie les croisements EMA20 / EMA50 et changements de momentum RSI.',
                    },
                    {
                      key: 'technicalPattern',
                      title: 'Technical Pattern Detection',
                      desc: 'Repère englobantes, marteaux, étoiles filantes et cassures de niveaux.',
                    },
                    {
                      key: 'aiAnalysisMonitoring',
                      title: 'AI Analysis Monitoring',
                      desc: 'Synthétise l’évolution structurelle via Groq sans recommandation financière.',
                    },
                  ] as const
                ).map((item) => {
                  const checked = formOptions[item.key].enabled;
                  return (
                    <label
                      key={item.key}
                      className="bg-[#080808] border border-[#222222] rounded-lg p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:border-[#333333]"
                    >
                      <div>
                        <div className="text-xs font-semibold text-white">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-[#858585]">
                          {item.desc}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setFormOptions((prev) => ({
                            ...prev,
                            [item.key]: { enabled: e.target.checked },
                          }))
                        }
                        className="w-4 h-4 accent-[#FFD400] shrink-0"
                      />
                    </label>
                  );
                })}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[#1E1E1E]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs text-[#858585] hover:text-white bg-[#191919]"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {saving
                      ? 'Enregistrement...'
                      : editingRule
                        ? 'Enregistrer'
                        : 'Activer la surveillance'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
