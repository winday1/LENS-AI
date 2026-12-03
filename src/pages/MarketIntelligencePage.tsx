import React, { useMemo, useState } from 'react';
import { BrainCircuit } from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import {
  formatPercent,
  formatPrice,
  formatTimeShort,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

interface BriefData {
  headline: string;
  regime: string;
  narrative: string;
  riskNote: string;
  generatedAt: string;
}

export const MarketIntelligencePage: React.FC = () => {
  const { quotes, health } = useLens();
  const [brief, setBrief] = useState<BriefData | null>(null);
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const valid = quotes.filter(
      (q) => q.price !== null && q.changePercent !== null
    );
    const rising = valid
      .filter((q) => (q.changePercent ?? 0) > 0)
      .sort((a, b) => (b.changePercent ?? 0) - (a.changePercent ?? 0));
    const falling = valid
      .filter((q) => (q.changePercent ?? 0) < 0)
      .sort((a, b) => (a.changePercent ?? 0) - (b.changePercent ?? 0));

    const avgVol =
      valid.length > 0
        ? valid.reduce((s, q) => s + Math.abs(q.changePercent ?? 0), 0) /
          valid.length
        : null;

    return { valid, rising, falling, avgVol };
  }, [quotes]);

  const handleGenerateBrief = async () => {
    setLoadingBrief(true);
    setBriefError(null);
    try {
      const res = await fetch('/api/ai/intelligence-brief', {
        method: 'POST',
      });
      const data = (await res.json()) as BriefData & { error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Erreur briefing IA');
      setBrief(data);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Erreur briefing IA');
    } finally {
      setLoadingBrief(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">
            Market Intelligence
          </h1>
          <p className="text-xs text-[#858585]">
            Synthèse macro multi-marchés calculée sur les flux en direct et
            commentaire LENS AI
          </p>
        </div>

        <button
          type="button"
          disabled={loadingBrief || stats.valid.length === 0}
          onClick={() => void handleGenerateBrief()}
          className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-50 text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-2 min-h-[40px]"
        >
          <BrainCircuit className="w-4 h-4" />
          <span>
            {loadingBrief
              ? 'Synthèse LENS AI...'
              : 'Générer un briefing macro IA'}
          </span>
        </button>
      </div>

      {briefError && (
        <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          {briefError}
        </div>
      )}

      {brief && (
        <div className="bg-[#111111] border border-[#FFD400]/50 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-base font-bold text-white">
              {brief.headline}
            </div>
            <span className="text-xs font-mono text-[#FFD400]">
              Régime : {brief.regime} · {formatTimeShort(brief.generatedAt)}
            </span>
          </div>
          <p className="text-sm text-white leading-relaxed">{brief.narrative}</p>
          <div className="pt-2 border-t border-[#1E1E1E] text-xs text-[#858585]">
            Risque principal : <span className="text-white">{brief.riskNote}</span>
          </div>
        </div>
      )}

      {/* Breadth Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">Actifs en hausse (24h)</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-400">
            {stats.rising.length} / {stats.valid.length}
          </div>
          <div className="mt-3 space-y-1.5 text-xs">
            {stats.rising.slice(0, 4).map((q) => (
              <div
                key={q.assetId}
                className="flex justify-between font-mono tabular-nums"
              >
                <span className="text-white">{q.symbol}</span>
                <span className="text-emerald-400">
                  {formatPercent(q.changePercent)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">Actifs en baisse (24h)</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-red-400">
            {stats.falling.length} / {stats.valid.length}
          </div>
          <div className="mt-3 space-y-1.5 text-xs">
            {stats.falling.slice(0, 4).map((q) => (
              <div
                key={q.assetId}
                className="flex justify-between font-mono tabular-nums"
              >
                <span className="text-white">{q.symbol}</span>
                <span className="text-red-400">
                  {formatPercent(q.changePercent)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">
            Volatilité moyenne & Fournisseurs
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#FFD400]">
            {stats.avgVol !== null ? `${stats.avgVol.toFixed(2)}%` : '—'}
          </div>
          <div className="mt-3 space-y-2 text-xs">
            {health?.providers.map((p) => (
              <div key={p.provider} className="flex justify-between">
                <span className="text-white">{p.label}</span>
                <span className={`font-mono ${getStatusColorClass(p.status)}`}>
                  {p.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Volatility / Provenance Matrix */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E1E1E] text-sm font-semibold text-white">
          Matrice temps réel par fournisseur
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E1E1E] text-[#858585]">
                <th className="py-3 px-4">Actif</th>
                <th className="py-3 px-4">Catégorie</th>
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4 text-right">Cours</th>
                <th className="py-3 px-4 text-right">Var. 24h</th>
                <th className="py-3 px-4">Statut flux</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1A]">
              {quotes.map((q) => (
                <tr key={q.assetId}>
                  <td className="py-3 px-4 font-semibold text-white">
                    {q.symbol}
                  </td>
                  <td className="py-3 px-4 text-[#858585]">{q.category}</td>
                  <td className="py-3 px-4 text-[#858585]">
                    {getProviderLabel(q.provider)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-white">
                    {q.price !== null ? formatPrice(q.price) : 'DATA UNAVAILABLE'}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono tabular-nums ${
                      q.changePercent === null
                        ? 'text-[#858585]'
                        : q.changePercent >= 0
                          ? 'text-emerald-400'
                          : 'text-red-400'
                    }`}
                  >
                    {formatPercent(q.changePercent)}
                  </td>
                  <td
                    className={`py-3 px-4 font-mono ${getStatusColorClass(
                      q.status
                    )}`}
                  >
                    {q.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
