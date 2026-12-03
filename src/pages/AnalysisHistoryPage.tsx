import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import { formatDateTime, formatPrice, getProviderLabel } from '../utils/format.ts';

export const AnalysisHistoryPage: React.FC = () => {
  const { analyses, setSelectedAssetId, setSelectedTimeframe, setActivePage } =
    useLens();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return analyses;
    return analyses.filter(
      (a) =>
        a.symbol.toLowerCase().includes(q) ||
        a.setupDetected.toLowerCase().includes(q) ||
        a.signal.toLowerCase().includes(q)
    );
  }, [analyses, query]);

  const exportCsv = () => {
    const header = [
      'Date Analyse',
      'Date Donnees',
      'Actif',
      'Fournisseur',
      'Timeframe',
      'Prix',
      'Signal',
      'Confiance',
      'Setup',
      'Entree',
      'Stop Loss',
      'Take Profit',
      'Statut',
    ];
    const rows = filtered.map((a) => [
      a.createdAt,
      a.dataTimestamp,
      a.symbol,
      a.provider,
      a.timeframe,
      a.priceAtAnalysis,
      a.signal,
      `${a.confidence}%`,
      `"${a.setupDetected.replace(/"/g, '""')}"`,
      `"${a.entryZone.replace(/"/g, '""')}"`,
      `"${a.stopLoss.replace(/"/g, '""')}"`,
      `"${a.takeProfit.replace(/"/g, '""')}"`,
      a.status,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lens-ai-analyses-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Analysis History</h1>
          <p className="text-xs text-[#858585]">
            Journal horodaté de toutes les analyses LENS AI avec traçabilité
            des données sources
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-[#858585] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher actif, setup, signal..."
              className="w-full bg-[#111111] border border-[#242424] focus:border-[#FFD400] rounded-lg pl-8 pr-3 py-2 text-xs text-white outline-none"
            />
          </div>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={exportCsv}
            className="px-3.5 py-2 bg-[#111111] border border-[#262626] hover:border-[#FFD400] disabled:opacity-50 rounded-lg text-xs font-medium text-white flex items-center gap-2"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter CSV</span>
          </button>
        </div>
      </div>

      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-xs text-[#858585]">
            Aucune analyse archivée correspondant à votre filtre.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E1E1E] text-[#858585]">
                  <th className="py-3 px-4">Horodatage</th>
                  <th className="py-3 px-4">Actif / TF</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4 text-right">Prix analyse</th>
                  <th className="py-3 px-4">Signal</th>
                  <th className="py-3 px-4">Configuration</th>
                  <th className="py-3 px-4 text-right">Confiance</th>
                  <th className="py-3 px-4 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1A1A]">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-[#161616]">
                    <td className="py-3 px-4 font-mono tabular-nums text-[#858585]">
                      {formatDateTime(item.createdAt)}
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAssetId(item.assetId);
                          setSelectedTimeframe(item.timeframe);
                          setActivePage('ai-analyzer');
                        }}
                        className="font-semibold text-white hover:text-[#FFD400]"
                      >
                        {item.symbol} · {item.timeframe}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-[#858585]">
                      {getProviderLabel(item.provider)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-white">
                      {formatPrice(item.priceAtAnalysis)}
                    </td>
                    <td
                      className={`py-3 px-4 font-mono font-bold ${
                        item.signal === 'BUY'
                          ? 'text-emerald-400'
                          : item.signal === 'SELL'
                            ? 'text-red-400'
                            : 'text-[#FFD400]'
                      }`}
                    >
                      {item.signal}
                    </td>
                    <td className="py-3 px-4 text-white">
                      {item.setupDetected}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-white">
                      {item.confidence}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#858585]">
                      {item.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
