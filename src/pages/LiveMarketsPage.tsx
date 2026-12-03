import React, { useMemo, useState } from 'react';
import { Bookmark, BrainCircuit, RefreshCw, Search } from 'lucide-react';
import { TradingChart } from '../components/TradingChart.tsx';
import { useLens } from '../context/LensContext.tsx';
import { AssetCategory } from '../types/market.ts';
import {
  formatPercent,
  formatPrice,
  formatSignedChange,
  formatTimeShort,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

const CATEGORIES: Array<{ id: 'ALL' | AssetCategory; label: string }> = [
  { id: 'ALL', label: 'Tous' },
  { id: 'CRYPTO', label: 'Crypto' },
  { id: 'FOREX', label: 'Forex' },
  { id: 'COMMODITIES', label: 'Matières Premières' },
  { id: 'INDICES', label: 'Indices' },
  { id: 'STOCKS', label: 'Actions' },
];

export const LiveMarketsPage: React.FC = () => {
  const {
    assets,
    quotesMap,
    selectedAssetId,
    setSelectedAssetId,
    selectedTimeframe,
    watchlist,
    toggleWatchlist,
    setActivePage,
    refreshMarkets,
    runAiAnalysis,
  } = useLens();

  const [category, setCategory] = useState<'ALL' | AssetCategory>('ALL');
  const [filterText, setFilterText] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return assets.filter((a) => {
      if (category !== 'ALL' && a.category !== category) return false;
      if (!q) return true;
      return (
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.providerSymbol.toLowerCase().includes(q)
      );
    });
  }, [assets, category, filterText]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshMarkets();
    } finally {
      setRefreshing(false);
    }
  };

  const handleQuickAnalyze = async (assetId: string) => {
    setSelectedAssetId(assetId);
    setAnalyzing(true);
    try {
      await runAiAnalysis(assetId, selectedTimeframe);
      setActivePage('ai-analyzer');
    } catch {
      setActivePage('ai-analyzer');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Live Markets</h1>
          <p className="text-xs text-[#858585]">
            Flux multi-fournisseurs isolés (Binance WebSocket & Yahoo Finance) ·
            Graphique temps réel synchronisé
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="px-4 py-2 bg-[#111111] border border-[#262626] hover:border-[#FFD400] rounded-lg text-xs font-medium text-white flex items-center gap-2 min-h-[40px]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Actualiser les flux</span>
        </button>
      </div>

      {/* Interactive TradingView / Sync Chart */}
      <TradingChart
        height={480}
        onRunAiAnalysis={async (assetId, tf) => {
          setAnalyzing(true);
          try {
            await runAiAnalysis(assetId, tf);
            setActivePage('ai-analyzer');
          } finally {
            setAnalyzing(false);
          }
        }}
        analyzing={analyzing}
      />

      {/* Market Directory Table */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
        <div className="p-4 border-b border-[#1F1F1F] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  category === cat.id
                    ? 'bg-[#FFD400] text-[#080808] font-semibold'
                    : 'bg-[#080808] text-[#858585] hover:text-white border border-[#1E1E1E]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#858585] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filtrer par symbole..."
              className="w-full bg-[#080808] border border-[#242424] focus:border-[#FFD400] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#858585] outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E1E1E] text-[11px] text-[#858585] font-medium">
                <th className="py-3 px-4">Actif</th>
                <th className="py-3 px-4">Fournisseur</th>
                <th className="py-3 px-4 text-right">Prix</th>
                <th className="py-3 px-4 text-right">Variation</th>
                <th className="py-3 px-4 text-right">Haut / Bas 24h</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Dernière MAJ</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1A] text-xs">
              {filtered.map((asset) => {
                const q = quotesMap[asset.id];
                const hasPrice = q && q.price !== null;
                const isPos = (q?.changePercent ?? 0) >= 0;
                const inWatchlist = watchlist.includes(asset.id);
                const selected = selectedAssetId === asset.id;

                return (
                  <tr
                    key={asset.id}
                    className={`hover:bg-[#161616] transition-colors ${
                      selected ? 'bg-[#151515]' : ''
                    }`}
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setSelectedAssetId(asset.id)}
                        className="text-left"
                      >
                        <div className="font-semibold text-white">
                          {asset.symbol}
                        </div>
                        <div className="text-[11px] text-[#858585]">
                          {asset.name}
                        </div>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-[#858585]">
                      <div>{getProviderLabel(asset.provider)}</div>
                      <div className="font-mono text-[11px]">
                        {asset.providerSymbol}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-white">
                      {hasPrice
                        ? formatPrice(q.price, asset.decimals)
                        : 'DATA UNAVAILABLE'}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums ${
                        !hasPrice
                          ? 'text-[#858585]'
                          : isPos
                            ? 'text-emerald-400'
                            : 'text-red-400'
                      }`}
                    >
                      {hasPrice && q.changePercent !== null
                        ? `${formatSignedChange(q.change, asset.decimals)} (${formatPercent(
                            q.changePercent
                          )})`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#858585]">
                      {hasPrice && q.high24h !== null && q.low24h !== null
                        ? `${formatPrice(q.high24h, asset.decimals)} / ${formatPrice(
                            q.low24h,
                            asset.decimals
                          )}`
                        : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <div
                        className={`font-mono ${getStatusColorClass(
                          q?.status ?? 'DATA UNAVAILABLE'
                        )}`}
                      >
                        {q?.status ?? 'DATA UNAVAILABLE'}
                      </div>
                      {q?.errorReason && (
                        <div className="text-[11px] text-[#858585] max-w-[180px] truncate">
                          {q.errorReason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#858585]">
                      {formatTimeShort(q?.lastUpdatedAt)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          aria-label="Ajouter ou retirer de la Watchlist"
                          onClick={() => void toggleWatchlist(asset.id)}
                          className={`p-1.5 rounded border transition-colors ${
                            inWatchlist
                              ? 'border-[#FFD400] text-[#FFD400] bg-[#FFD400]/10'
                              : 'border-[#242424] text-[#858585] hover:text-white'
                          }`}
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickAnalyze(asset.id)}
                          className="px-2.5 py-1.5 rounded bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] font-semibold flex items-center gap-1 whitespace-nowrap"
                        >
                          <BrainCircuit className="w-3.5 h-3.5" />
                          <span>IA</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
