import React, { useMemo } from 'react';
import { useLens } from '../context/LensContext.tsx';
import { formatCurrencyUsd, formatDateTime } from '../utils/format.ts';

export const PerformancePage: React.FC = () => {
  const { analyses, demoPositions, demoCashBalance, quotesMap, settings } =
    useLens();

  const metrics = useMemo(() => {
    const totalSignals = analyses.length;
    const buyCount = analyses.filter((a) => a.signal === 'BUY').length;
    const sellCount = analyses.filter((a) => a.signal === 'SELL').length;
    const noTradeCount = analyses.filter((a) => a.signal === 'NO TRADE').length;

    const resolved = analyses.filter(
      (a) => a.status === 'TARGET_HIT' || a.status === 'STOP_HIT'
    );
    const wins = resolved.filter((a) => a.status === 'TARGET_HIT').length;
    const signalWinRate =
      resolved.length > 0 ? (wins / resolved.length) * 100 : null;

    const avgConfidence =
      totalSignals > 0
        ? analyses.reduce((s, a) => s + a.confidence, 0) / totalSignals
        : null;

    const closedTrades = demoPositions.filter((p) => p.status === 'CLOSED');
    const openTrades = demoPositions.filter((p) => p.status === 'OPEN');

    const realizedPnl = closedTrades.reduce(
      (s, p) => s + (p.realizedPnl ?? 0),
      0
    );

    let unrealizedPnl = 0;
    for (const pos of openTrades) {
      const livePrice = quotesMap[pos.assetId]?.price;
      if (livePrice !== null && livePrice !== undefined) {
        unrealizedPnl +=
          pos.side === 'LONG'
            ? (livePrice - pos.entryPrice) * pos.quantity
            : (pos.entryPrice - livePrice) * pos.quantity;
      }
    }

    const winningTrades = closedTrades.filter(
      (p) => (p.realizedPnl ?? 0) > 0
    ).length;
    const demoWinRate =
      closedTrades.length > 0
        ? (winningTrades / closedTrades.length) * 100
        : null;

    const openMargin = openTrades.reduce(
      (s, p) => s + (p.entryPrice * p.quantity) / 10,
      0
    );
    const totalEquity = demoCashBalance + openMargin + unrealizedPnl;
    const totalReturnPct =
      settings.demoBalanceInitial > 0
        ? ((totalEquity - settings.demoBalanceInitial) /
            settings.demoBalanceInitial) *
          100
        : 0;

    return {
      totalSignals,
      buyCount,
      sellCount,
      noTradeCount,
      resolvedCount: resolved.length,
      signalWinRate,
      avgConfidence,
      closedTrades,
      realizedPnl,
      unrealizedPnl,
      demoWinRate,
      totalEquity,
      totalReturnPct,
    };
  }, [analyses, demoPositions, demoCashBalance, quotesMap, settings]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Performance</h1>
        <p className="text-xs text-[#858585]">
          Statistiques calculées uniquement à partir de vos signaux IA évalués
          et de vos positions Demo Trading clôturées
        </p>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">Capital Démo Total</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
            {formatCurrencyUsd(metrics.totalEquity)}
          </div>
          <div
            className={`mt-1 text-xs font-mono tabular-nums ${
              metrics.totalReturnPct >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {metrics.totalReturnPct >= 0 ? '+' : ''}
            {metrics.totalReturnPct.toFixed(2)}% vs initial
          </div>
        </div>

        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">PnL Réalisé (Démo)</div>
          <div
            className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
              metrics.realizedPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {formatCurrencyUsd(metrics.realizedPnl)}
          </div>
          <div className="mt-1 text-xs text-[#858585] font-mono tabular-nums">
            {metrics.closedTrades.length} position(s) clôturée(s)
          </div>
        </div>

        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">Taux de réussite Signaux</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#FFD400]">
            {metrics.signalWinRate !== null
              ? `${metrics.signalWinRate.toFixed(1)}%`
              : '—'}
          </div>
          <div className="mt-1 text-xs text-[#858585] font-mono tabular-nums">
            Basé sur {metrics.resolvedCount} signal(s) résolu(s)
          </div>
        </div>

        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          <div className="text-xs text-[#858585]">Taux de réussite Démo</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white">
            {metrics.demoWinRate !== null
              ? `${metrics.demoWinRate.toFixed(1)}%`
              : '—'}
          </div>
          <div className="mt-1 text-xs text-[#858585] font-mono tabular-nums">
            PnL latent : {formatCurrencyUsd(metrics.unrealizedPnl)}
          </div>
        </div>
      </div>

      {/* Signal Distribution */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">
          Répartition des analyses LENS AI ({metrics.totalSignals})
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono tabular-nums">
          <div>
            <div className="text-[#858585]">Signaux BUY</div>
            <div className="text-lg font-bold text-emerald-400 mt-1">
              {metrics.buyCount}
            </div>
          </div>
          <div>
            <div className="text-[#858585]">Signaux SELL</div>
            <div className="text-lg font-bold text-red-400 mt-1">
              {metrics.sellCount}
            </div>
          </div>
          <div>
            <div className="text-[#858585]">NO TRADE</div>
            <div className="text-lg font-bold text-[#FFD400] mt-1">
              {metrics.noTradeCount}
            </div>
          </div>
          <div>
            <div className="text-[#858585]">Confiance moyenne</div>
            <div className="text-lg font-bold text-white mt-1">
              {metrics.avgConfidence !== null
                ? `${metrics.avgConfidence.toFixed(0)}%`
                : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Closed Trades Ledger */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E1E1E] text-sm font-semibold text-white">
          Historique des trades Demo clôturés
        </div>

        {metrics.closedTrades.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#858585]">
            Aucun trade Demo clôturé pour l’instant. Exécutez et clôturez des
            positions sur Demo Trading pour alimenter ces statistiques réelles.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E1E1E] text-[#858585]">
                  <th className="py-3 px-4">Clôture</th>
                  <th className="py-3 px-4">Actif</th>
                  <th className="py-3 px-4">Sens</th>
                  <th className="py-3 px-4 text-right">Quantité</th>
                  <th className="py-3 px-4 text-right">Entrée</th>
                  <th className="py-3 px-4 text-right">Sortie</th>
                  <th className="py-3 px-4 text-right">PnL Réalisé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1A1A] font-mono tabular-nums">
                {metrics.closedTrades.map((pos) => (
                  <tr key={pos.id}>
                    <td className="py-3 px-4 text-[#858585]">
                      {formatDateTime(pos.closedAt)}
                    </td>
                    <td className="py-3 px-4 font-sans font-semibold text-white">
                      {pos.symbol}
                    </td>
                    <td
                      className={`py-3 px-4 font-bold ${
                        pos.side === 'LONG'
                          ? 'text-emerald-400'
                          : 'text-red-400'
                      }`}
                    >
                      {pos.side}
                    </td>
                    <td className="py-3 px-4 text-right text-white">
                      {pos.quantity}
                    </td>
                    <td className="py-3 px-4 text-right text-white">
                      {pos.entryPrice}
                    </td>
                    <td className="py-3 px-4 text-right text-white">
                      {pos.exitPrice ?? '—'}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-semibold ${
                        (pos.realizedPnl ?? 0) >= 0
                          ? 'text-emerald-400'
                          : 'text-red-400'
                      }`}
                    >
                      {formatCurrencyUsd(pos.realizedPnl)}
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
