import React, { useState } from 'react';
import { AlertTriangle, Radar } from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import { AiAnalysisResult, Timeframe } from '../types/market.ts';
import {
  TIMEFRAMES,
  formatPrice,
  getProviderLabel,
} from '../utils/format.ts';

export const AiScannerPage: React.FC = () => {
  const {
    assets,
    runAiScan,
    setSelectedAssetId,
    setSelectedTimeframe,
    setActivePage,
  } = useLens();

  const [selectedIds, setSelectedIds] = useState<string[]>([
    'BTC/USD',
    'ETH/USD',
    'SOL/USD',
  ]);
  const [timeframe, setTimeframe] = useState<Timeframe>('1h');
  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<AiAnalysisResult[]>([]);
  const [scanErrors, setScanErrors] = useState<
    Array<{ assetId: string; error: string }>
  >([]);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const toggleAssetSelection = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 6) return prev;
      return [...prev, id];
    });
  };

  const handleScan = async () => {
    if (selectedIds.length === 0) return;
    setScanning(true);
    setGlobalError(null);
    setScanErrors([]);
    try {
      const res = await runAiScan(selectedIds, timeframe);
      setScanResults(res.results);
      setScanErrors(res.errors);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Erreur scanner');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-white">AI Scanner</h1>
            <p className="text-xs text-[#858585] mt-1">
              Balayage multi-actifs sur données réelles (max. 6 actifs par scan)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 bg-[#080808] p-1 rounded-lg border border-[#242424]">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2.5 py-1.5 rounded text-xs font-mono ${
                    timeframe === tf
                      ? 'bg-[#FFD400] text-[#080808] font-semibold'
                      : 'text-[#858585] hover:text-white'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={scanning || selectedIds.length === 0}
              onClick={() => void handleScan()}
              className="px-5 py-2.5 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-50 text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-2 min-h-[40px]"
            >
              <Radar className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
              <span>
                {scanning
                  ? 'Scan en cours...'
                  : `Scanner ${selectedIds.length} actif(s)`}
              </span>
            </button>
          </div>
        </div>

        {/* Asset checkboxes */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-[#1E1E1E]">
          {assets.map((asset) => {
            const active = selectedIds.includes(asset.id);
            return (
              <button
                key={asset.id}
                type="button"
                onClick={() => toggleAssetSelection(asset.id)}
                className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                  active
                    ? 'bg-[#FFD400]/15 border-[#FFD400] text-[#FFD400] font-medium'
                    : 'bg-[#080808] border-[#222222] text-[#858585] hover:text-white'
                }`}
              >
                {asset.symbol} · {getProviderLabel(asset.provider)}
              </button>
            );
          })}
        </div>
      </div>

      {globalError && (
        <div className="p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          {globalError}
        </div>
      )}

      {scanErrors.length > 0 && (
        <div className="bg-[#111111] border border-[#262626] rounded-lg p-4 space-y-2">
          <div className="text-xs font-semibold text-[#FFD400] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            <span>Actifs non scannés (données indisponibles ou non configurées)</span>
          </div>
          <div className="space-y-1 text-xs text-[#858585]">
            {scanErrors.map((e) => (
              <div key={e.assetId}>
                <span className="text-white font-medium">{e.assetId}</span> :{' '}
                {e.error}
              </div>
            ))}
          </div>
        </div>
      )}

      {scanResults.length === 0 ? (
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-12 text-center text-xs text-[#858585]">
          Sélectionnez jusqu’à 6 actifs et lancez un scan pour détecter les
          configurations de marché avec LENS AI.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {scanResults.map((res) => (
            <div
              key={res.id}
              className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-white">
                      {res.symbol} · {res.timeframe}
                    </div>
                    <div className="text-xs text-[#858585]">
                      {getProviderLabel(res.provider)} · Prix{' '}
                      <span className="font-mono tabular-nums text-white">
                        {formatPrice(res.priceAtAnalysis)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div
                      className={`text-sm font-bold ${
                        res.signal === 'BUY'
                          ? 'text-emerald-400'
                          : res.signal === 'SELL'
                            ? 'text-red-400'
                            : 'text-[#FFD400]'
                      }`}
                    >
                      {res.signal}
                    </div>
                    <div className="text-[11px] text-[#858585] tabular-nums">
                      {res.confidence}%
                    </div>
                  </div>
                </div>

                <div className="text-xs font-semibold text-white">
                  {res.setupDetected}
                </div>
                <p className="text-xs text-[#858585] leading-relaxed">
                  {res.summary}
                </p>
              </div>

              <div className="pt-3 border-t border-[#1E1E1E] flex items-center justify-between text-xs">
                <span className="font-mono text-[#858585]">
                  R:R {res.riskReward}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAssetId(res.assetId);
                    setSelectedTimeframe(res.timeframe);
                    setActivePage('ai-analyzer');
                  }}
                  className="text-[#FFD400] hover:underline font-medium"
                >
                  Détails →
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
