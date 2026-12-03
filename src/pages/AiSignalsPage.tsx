import React, { useMemo, useState } from 'react';
import { useLens } from '../context/LensContext.tsx';
import { AiAnalysisResult, SignalDirection } from '../types/market.ts';
import {
  formatDateTime,
  formatPrice,
  getProviderLabel,
} from '../utils/format.ts';

const SIGNAL_FILTERS: Array<'ALL' | SignalDirection> = [
  'ALL',
  'BUY',
  'SELL',
  'NO TRADE',
];

const STATUS_OPTIONS: AiAnalysisResult['status'][] = [
  'ACTIVE',
  'TARGET_HIT',
  'STOP_HIT',
  'INVALIDATED',
  'CLOSED',
];

export const AiSignalsPage: React.FC = () => {
  const {
    analyses,
    updateSignalStatus,
    setSelectedAssetId,
    setActivePage,
  } = useLens();
  const [filter, setFilter] = useState<'ALL' | SignalDirection>('ALL');

  const filtered = useMemo(() => {
    if (filter === 'ALL') return analyses;
    return analyses.filter((a) => a.signal === filter);
  }, [analyses, filter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">AI Signals</h1>
          <p className="text-xs text-[#858585]">
            Scénarios BUY, SELL et NO TRADE générés par LENS AI et suivi de
            leur statut
          </p>
        </div>

        <div className="flex items-center gap-1 bg-[#111111] p-1 rounded-lg border border-[#1F1F1F]">
          {SIGNAL_FILTERS.map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => setFilter(dir)}
              className={`px-3 py-1.5 rounded text-xs font-mono transition-colors ${
                filter === dir
                  ? 'bg-[#FFD400] text-[#080808] font-semibold'
                  : 'text-[#858585] hover:text-white'
              }`}
            >
              {dir}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-12 text-center space-y-3">
          <p className="text-sm text-white font-medium">
            Aucun signal enregistré dans cette catégorie
          </p>
          <p className="text-xs text-[#858585]">
            Générez une analyse depuis AI Analyzer ou AI Scanner pour créer un
            signal basé sur les cours réels.
          </p>
          <button
            type="button"
            onClick={() => setActivePage('ai-analyzer')}
            className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-xs font-semibold rounded-lg"
          >
            Lancer AI Analyzer
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((sig) => {
            const color =
              sig.signal === 'BUY'
                ? 'text-emerald-400'
                : sig.signal === 'SELL'
                  ? 'text-red-400'
                  : 'text-[#FFD400]';

            return (
              <div
                key={sig.id}
                className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className={`font-mono font-bold ${color}`}>
                        {sig.signal}
                      </span>
                      <span className="font-semibold text-white">
                        {sig.symbol}
                      </span>
                      <span className="text-xs text-[#858585]">
                        · {sig.timeframe} · {getProviderLabel(sig.provider)} ·
                        Prix {formatPrice(sig.priceAtAnalysis)}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-white mt-1">
                      {sig.setupDetected}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono tabular-nums text-[#858585]">
                      Confiance {sig.confidence}%
                    </span>
                    <select
                      value={sig.status}
                      onChange={(e) =>
                        void updateSignalStatus(
                          sig.id,
                          e.target.value as AiAnalysisResult['status']
                        )
                      }
                      className="bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:border-[#FFD400]"
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <p className="text-xs text-[#858585] leading-relaxed">
                  {sig.summary}
                </p>

                <div className="pt-3 border-t border-[#1A1A1A] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                    <span className="text-[#858585]">
                      Entrée : <strong className="text-white">{sig.entryZone}</strong>
                    </span>
                    <span className="text-[#858585]">
                      SL : <strong className="text-red-400">{sig.stopLoss}</strong>
                    </span>
                    <span className="text-[#858585]">
                      TP : <strong className="text-emerald-400">{sig.takeProfit}</strong>
                    </span>
                    <span className="text-[#858585]">
                      R:R : <strong className="text-[#FFD400]">{sig.riskReward}</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-mono text-[#858585]">
                      {formatDateTime(sig.createdAt)}
                    </span>
                    {sig.signal !== 'NO TRADE' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAssetId(sig.assetId);
                          setActivePage('demo-trading');
                        }}
                        className="text-xs font-semibold text-[#FFD400] hover:underline"
                      >
                        Simuler en Démo →
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
