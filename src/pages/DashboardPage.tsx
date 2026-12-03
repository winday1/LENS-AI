import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Radar,
  RefreshCw,
} from 'lucide-react';
import { TradingChart } from '../components/TradingChart.tsx';
import { useLens } from '../context/LensContext.tsx';
import { Timeframe } from '../types/market.ts';
import {
  formatPercent,
  formatPrice,
  formatSignedChange,
  formatTimeShort,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

export const DashboardPage: React.FC = () => {
  const {
    assets,
    quotesMap,
    selectedAssetId,
    setSelectedAssetId,
    setActivePage,
    runAiAnalysis,
    analyses,
    watchdog,
    triggerWatchdogScan,
  } = useLens();

  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [triggeringScan, setTriggeringScan] = useState(false);

  const primaryAssets = useMemo(
    () => assets.filter((a) => a.isPrimaryOverview),
    [assets]
  );

  const liveOpportunities = useMemo(
    () =>
      analyses
        .filter((a) => a.signal === 'BUY' || a.signal === 'SELL')
        .slice(0, 3),
    [analyses]
  );

  const handleAnalyzeFromChart = async (assetId: string, tf: Timeframe) => {
    setAnalyzing(true);
    setAiError(null);
    try {
      await runAiAnalysis(assetId, tf);
      setActivePage('ai-analyzer');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Erreur analyse IA');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleImmediateRadarScan = async () => {
    setTriggeringScan(true);
    try {
      await triggerWatchdogScan(selectedAssetId);
    } finally {
      setTriggeringScan(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Flagship 24/7 Autonomous AI Signal Radar */}
      <section
        aria-label="Radar IA Autonome 24/7"
        className="bg-[#111111] border border-[#FFD400]/35 rounded-lg p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FFD400]/10 border border-[#FFD400]/40 flex items-center justify-center shrink-0">
              <Radar
                className={`w-5 h-5 text-[#FFD400] ${
                  watchdog?.active ? 'animate-pulse' : ''
                }`}
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-white tracking-tight">
                  LENS AI · Veille Autonome 24/7
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                    watchdog?.active
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'bg-[#1B1B1B] text-[#858585] border border-[#2A2A2A]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      watchdog?.active
                        ? 'bg-emerald-400 animate-ping'
                        : 'bg-[#858585]'
                    }`}
                  />
                  {watchdog?.runningNow && watchdog.currentAssetId
                    ? `ANALYSE EN COURS : ${watchdog.currentAssetId}`
                    : watchdog?.active
                      ? 'ACTIF EN CONTINU (24/7)'
                      : 'EN PAUSE'}
                </span>
              </div>
              <p className="text-xs text-[#858585] mt-0.5">
                Détection automatique non-stop des hausses, baisses et signaux BUY / SELL toutes les {watchdog?.intervalSec ?? 25}s
                {watchdog?.lastScanAt
                  ? ` · Dernier scan ${formatTimeShort(watchdog.lastScanAt)} (${watchdog.lastAnalyzedAssetId ?? '—'})`
                  : ''}
                {watchdog ? ` · ${watchdog.totalSignalsEmitted} signaux émis` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleImmediateRadarScan()}
              disabled={triggeringScan || watchdog?.runningNow}
              className="px-3 py-1.5 rounded-lg bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-60 text-[#080808] text-xs font-semibold flex items-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  triggeringScan || watchdog?.runningNow ? 'animate-spin' : ''
                }`}
              />
              <span>Scanner {selectedAssetId}</span>
            </button>
          </div>
        </div>

        {/* Live BUY / SELL Cards */}
        {liveOpportunities.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {liveOpportunities.map((sig) => {
              const isBuy = sig.signal === 'BUY';
              return (
                <div
                  key={sig.id}
                  className={`rounded-lg border p-3.5 bg-[#080808] space-y-2.5 ${
                    isBuy
                      ? 'border-emerald-500/40'
                      : 'border-red-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                          isBuy
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-red-500/20 text-red-400'
                        }`}
                      >
                        {sig.signal}
                      </span>
                      <span className="text-sm font-bold text-white">
                        {sig.symbol}
                      </span>
                      <span className="text-[11px] font-mono text-[#858585]">
                        {sig.timeframe}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-[#FFD400] font-semibold">
                      {sig.confidence}%
                    </span>
                  </div>

                  <p className="text-xs text-[#D4D4D4] line-clamp-2 leading-relaxed">
                    {sig.setupDetected}
                  </p>

                  <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono pt-1 border-t border-[#181818]">
                    <div>
                      <span className="text-[#858585] block">Entrée</span>
                      <span className="text-white font-semibold">
                        {sig.entryZone}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#858585] block">SL</span>
                      <span className="text-red-400">{sig.stopLoss}</span>
                    </div>
                    <div>
                      <span className="text-[#858585] block">TP</span>
                      <span className="text-emerald-400">{sig.takeProfit}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[10px] font-mono text-[#858585]">
                      {formatTimeShort(sig.createdAt)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAssetId(sig.assetId);
                          setActivePage('demo-trading');
                        }}
                        className="px-2.5 py-1 rounded bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-[11px] font-semibold"
                      >
                        Trader MT5
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAssetId(sig.assetId);
                          setActivePage('ai-signals');
                        }}
                        className="px-2.5 py-1 rounded bg-[#161616] hover:bg-[#222222] text-white text-[11px]"
                      >
                        Détails
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-[#1E1E1E] bg-[#080808] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-[#B8B8B8]">
              <Activity className="w-4 h-4 text-[#FFD400] shrink-0" />
              <span>
                Le radar autonome analyse les marchés en temps réel. Les prochaines propositions BUY / SELL apparaîtront et sonneront ici automatiquement.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActivePage('ai-signals')}
              className="text-[#FFD400] hover:underline font-medium shrink-0"
            >
              Centre Signaux IA →
            </button>
          </div>
        )}
      </section>

      {/* Market Overview — 9 Principal Markets */}
      <section aria-labelledby="overview-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="overview-heading"
              className="text-lg font-semibold text-white tracking-tight"
            >
              Aperçu des marchés principaux
            </h2>
            <p className="text-xs text-[#858585]">
              9 actifs de référence · Provenance identifiée par fournisseur ·
              Sélectionnez un actif pour l’afficher sur le graphique
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActivePage('live-markets')}
            className="text-xs font-medium text-[#FFD400] hover:text-[#F5B800] flex items-center gap-1 whitespace-nowrap"
          >
            <span>Tous les marchés</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {primaryAssets.map((asset) => {
            const q = quotesMap[asset.id];
            const isSelected = selectedAssetId === asset.id;
            const hasPrice = q && q.price !== null;
            const isPositive = (q?.changePercent ?? 0) >= 0;

            return (
              <button
                key={asset.id}
                type="button"
                onClick={() => setSelectedAssetId(asset.id)}
                className={`text-left p-4 rounded-lg border transition-colors bg-[#111111] ${
                  isSelected
                    ? 'border-[#FFD400]'
                    : 'border-[#1F1F1F] hover:border-[#333333]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white flex items-center gap-2">
                      <span>{asset.symbol}</span>
                      <span className="text-xs font-normal text-[#858585]">
                        · {getProviderLabel(asset.provider)}
                      </span>
                    </div>
                    <div className="text-xs text-[#858585] truncate mt-0.5">
                      {asset.name}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-mono shrink-0 ${getStatusColorClass(
                      q?.status ?? 'DATA UNAVAILABLE'
                    )}`}
                  >
                    {q?.status ?? 'DATA UNAVAILABLE'}
                  </span>
                </div>

                <div className="mt-3 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                  <div className="text-lg font-bold text-white">
                    {hasPrice
                      ? formatPrice(q.price, asset.decimals)
                      : 'DATA UNAVAILABLE'}
                  </div>

                  {hasPrice && q.changePercent !== null ? (
                    <div
                      className={`text-xs font-medium flex items-center gap-1 ${
                        isPositive ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {isPositive ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {formatSignedChange(q.change, asset.decimals)} (
                        {formatPercent(q.changePercent)})
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-[#858585]">
                      {q?.requiresConfig ? 'Configuration requise' : '—'}
                    </span>
                  )}
                </div>

                <div className="mt-2 pt-2 border-t border-[#1A1A1A] flex items-center justify-between text-[11px] text-[#858585]">
                  <span>
                    Marché :{' '}
                    {q?.marketState === 'OPEN'
                      ? 'Ouvert'
                      : q?.marketState === 'CLOSED'
                        ? 'Fermé'
                        : 'Non vérifié'}
                  </span>
                  <span className="font-mono tabular-nums">
                    MAJ {formatTimeShort(q?.lastUpdatedAt)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {aiError && (
        <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200 flex items-center justify-between gap-3">
          <span>{aiError}</span>
          <button
            type="button"
            onClick={() => setAiError(null)}
            className="text-red-300 hover:text-white underline shrink-0"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Main Live Chart */}
      <section aria-label="Graphique principal">
        <TradingChart
          height={480}
          onRunAiAnalysis={handleAnalyzeFromChart}
          analyzing={analyzing}
        />
      </section>
    </div>
  );
};
