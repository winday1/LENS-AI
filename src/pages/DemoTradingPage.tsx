import React, { useMemo, useState } from 'react';
import { Edit2, RotateCcw, X } from 'lucide-react';
import { TradingChart } from '../components/TradingChart.tsx';
import { useLens } from '../context/LensContext.tsx';
import { Mt5OrderType } from '../types/market.ts';
import {
  formatCurrencyUsd,
  formatDateTime,
  formatPercent,
  formatPrice,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

type ToolboxTab = 'trade' | 'orders' | 'history';

function getContractSize(category: string, symbol: string): number {
  if (category === 'FOREX') return 10000;
  if (symbol === 'XAU/USD') return 10;
  if (category === 'INDICES' || category === 'STOCKS') return 10;
  return 1;
}

export const DemoTradingPage: React.FC = () => {
  const {
    assets,
    quotesMap,
    selectedAssetId,
    setSelectedAssetId,
    demoPositions,
    pendingOrders,
    demoCashBalance,
    openDemoPosition,
    modifyDemoPosition,
    cancelPendingOrder,
    closeDemoPosition,
    resetDemoAccount,
  } = useLens();

  const [orderType, setOrderType] = useState<Mt5OrderType>('MARKET');
  const [lots, setLots] = useState('0.10');
  const [triggerPrice, setTriggerPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toolboxTab, setToolboxTab] = useState<ToolboxTab>('trade');

  // Inline SL/TP editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSl, setEditSl] = useState('');
  const [editTp, setEditTp] = useState('');

  const selectedAsset =
    assets.find((a) => a.id === selectedAssetId) ?? assets[0];
  const quote = quotesMap[selectedAssetId];
  const livePrice = quote?.price ?? null;
  const decimals = selectedAsset?.decimals ?? 2;

  const contractSize = selectedAsset
    ? getContractSize(selectedAsset.category, selectedAsset.symbol)
    : 1;

  const openPositions = useMemo(
    () => demoPositions.filter((p) => p.status === 'OPEN'),
    [demoPositions]
  );
  const closedPositions = useMemo(
    () => demoPositions.filter((p) => p.status === 'CLOSED'),
    [demoPositions]
  );

  const accountMetrics = useMemo(() => {
    let usedMargin = 0;
    let unrealizedPnl = 0;
    for (const pos of openPositions) {
      usedMargin += (pos.entryPrice * pos.quantity) / 10;
      const p = quotesMap[pos.assetId]?.price;
      if (p !== null && p !== undefined) {
        unrealizedPnl +=
          pos.side === 'LONG'
            ? (p - pos.entryPrice) * pos.quantity
            : (pos.entryPrice - p) * pos.quantity;
      }
    }
    const balance = demoCashBalance + usedMargin;
    const equity = balance + unrealizedPnl;
    const freeMargin = Math.max(0, equity - usedMargin);
    const marginLevel = usedMargin > 0 ? (equity / usedMargin) * 100 : null;
    return { balance, equity, usedMargin, freeMargin, marginLevel, unrealizedPnl };
  }, [openPositions, quotesMap, demoCashBalance]);

  const executeMt5Order = async (side?: 'LONG' | 'SHORT') => {
    setError(null);
    const lotNum = Number(lots);
    if (!Number.isFinite(lotNum) || lotNum <= 0) {
      setError('Volume en lots invalide.');
      return;
    }
    setSubmitting(true);
    try {
      await openDemoPosition({
        assetId: selectedAssetId,
        orderType,
        side,
        lots: lotNum,
        triggerPrice:
          orderType !== 'MARKET' && triggerPrice ? Number(triggerPrice) : null,
        stopLoss: stopLoss ? Number(stopLoss) : null,
        takeProfit: takeProfit ? Number(takeProfit) : null,
        comment: comment.trim() || undefined,
      });
      setStopLoss('');
      setTakeProfit('');
      setTriggerPrice('');
      setComment('');
      if (orderType !== 'MARKET') setToolboxTab('orders');
      else setToolboxTab('trade');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur ordre MT5');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveModify = async (id: string) => {
    try {
      await modifyDemoPosition(
        id,
        editSl ? Number(editSl) : null,
        editTp ? Number(editTp) : null
      );
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur modification SL/TP');
    }
  };

  return (
    <div className="space-y-4">
      {/* MT5 Top Terminal Bar */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold text-white tracking-tight">
              LENS MT5 Demo Terminal
            </h1>
            <span className="text-xs font-mono text-[#FFD400]">
              Levier 1:10 · Simulation sans fonds réels
            </span>
          </div>
          <p className="text-[11px] text-[#858585] mt-0.5">
            Exécution directe sur les flux réels Binance & Yahoo Finance ·
            Déclenchement automatique S/L, T/P et ordres différés
          </p>
        </div>

        <button
          type="button"
          onClick={() => void resetDemoAccount()}
          className="px-3 py-1.5 bg-[#080808] border border-[#262626] hover:border-[#FFD400] rounded-lg text-xs text-white flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Réinitialiser le compte</span>
        </button>
      </div>

      {/* MT5 Account Summary Strip */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg px-4 py-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
        <div>
          <div className="text-[11px] text-[#858585] font-sans">Solde</div>
          <div className="font-semibold text-white">
            {formatCurrencyUsd(accountMetrics.balance)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#858585] font-sans">Équité</div>
          <div className="font-semibold text-white">
            {formatCurrencyUsd(accountMetrics.equity)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#858585] font-sans">Marge</div>
          <div className="font-semibold text-white">
            {formatCurrencyUsd(accountMetrics.usedMargin)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#858585] font-sans">Marge libre</div>
          <div className="font-semibold text-white">
            {formatCurrencyUsd(accountMetrics.freeMargin)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#858585] font-sans">
            Niveau de marge
          </div>
          <div className="font-semibold text-[#FFD400]">
            {accountMetrics.marginLevel !== null
              ? `${accountMetrics.marginLevel.toFixed(1)}%`
              : '—'}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#858585] font-sans">PnL Latent</div>
          <div
            className={`font-semibold ${
              accountMetrics.unrealizedPnl >= 0
                ? 'text-emerald-400'
                : 'text-red-400'
            }`}
          >
            {formatCurrencyUsd(accountMetrics.unrealizedPnl)}
          </div>
        </div>
      </div>

      {/* Main 3-Column MT5 Workstation */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: MT5 Market Watch */}
        <div className="xl:col-span-3 bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[#1E1E1E] flex items-center justify-between">
            <span className="text-xs font-semibold text-white">
              Observation du marché
            </span>
            <span className="text-[11px] font-mono text-[#858585]">
              {assets.length} symboles
            </span>
          </div>
          <div className="max-h-[470px] overflow-y-auto divide-y divide-[#1A1A1A]">
            {assets.map((asset) => {
              const q = quotesMap[asset.id];
              const hasPrice = q && q.price !== null;
              const selected = asset.id === selectedAssetId;
              const pos = (q?.changePercent ?? 0) >= 0;

              return (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => setSelectedAssetId(asset.id)}
                  className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                    selected
                      ? 'bg-[#1D1B10] border-l-2 border-[#FFD400]'
                      : 'hover:bg-[#171717]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">
                      {asset.symbol}
                    </div>
                    <div className="text-[10px] text-[#858585]">
                      {getProviderLabel(asset.provider)}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-white font-medium">
                      {hasPrice
                        ? formatPrice(q.price, asset.decimals)
                        : 'UNAVAILABLE'}
                    </div>
                    <div
                      className={`text-[10px] ${
                        !hasPrice
                          ? 'text-[#858585]'
                          : pos
                            ? 'text-emerald-400'
                            : 'text-red-400'
                      }`}
                    >
                      {hasPrice ? formatPercent(q.changePercent) : '—'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: One-Click MT5 Panel + Synchronized Chart */}
        <div className="xl:col-span-6 space-y-3">
          {/* MT5 One-Click Trading Bar */}
          <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <div className="font-bold text-white flex items-center gap-2">
                <span>{selectedAsset?.symbol}</span>
                <span className="text-[#858585] font-normal">
                  · One-Click Trading
                </span>
              </div>
              <div
                className={`text-[11px] font-mono ${getStatusColorClass(
                  quote?.status ?? 'DATA UNAVAILABLE'
                )}`}
              >
                {quote?.status ?? 'DATA UNAVAILABLE'}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting || livePrice === null}
                onClick={() => void executeMt5Order('SHORT')}
                className="px-3.5 py-2 rounded bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-mono font-bold transition-colors min-w-[96px]"
              >
                <div>SELL</div>
                <div className="text-[11px] font-normal tabular-nums">
                  {livePrice !== null
                    ? formatPrice(livePrice, decimals)
                    : '—'}
                </div>
              </button>

              <div className="flex flex-col items-center">
                <span className="text-[10px] text-[#858585]">Lots</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={lots}
                  onChange={(e) => setLots(e.target.value)}
                  className="w-16 bg-[#080808] border border-[#2A2A2A] rounded px-2 py-1 text-center text-xs font-mono text-white outline-none focus:border-[#FFD400]"
                />
              </div>

              <button
                type="button"
                disabled={submitting || livePrice === null}
                onClick={() => void executeMt5Order('LONG')}
                className="px-3.5 py-2 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-mono font-bold transition-colors min-w-[96px]"
              >
                <div>BUY</div>
                <div className="text-[11px] font-normal tabular-nums">
                  {livePrice !== null
                    ? formatPrice(livePrice, decimals)
                    : '—'}
                </div>
              </button>
            </div>
          </div>

          <TradingChart height={370} />
        </div>

        {/* Right: MT5 Order Ticket (Nouvel Ordre) */}
        <div className="xl:col-span-3 bg-[#111111] border border-[#1F1F1F] rounded-lg p-4 space-y-3.5">
          <div className="border-b border-[#1E1E1E] pb-2.5 flex items-center justify-between">
            <h2 className="text-xs font-semibold text-white">
              Nouvel Ordre MT5
            </h2>
            <span className="text-[11px] font-mono text-[#FFD400]">
              {selectedAsset?.symbol}
            </span>
          </div>

          <div>
            <label className="block text-[11px] text-[#858585] mb-1">
              Symbole
            </label>
            <select
              value={selectedAssetId}
              onChange={(e) => setSelectedAssetId(e.target.value)}
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded px-2.5 py-2 text-xs text-white outline-none"
            >
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.symbol} · {getProviderLabel(a.provider)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#858585] mb-1">
              Type d’ordre
            </label>
            <select
              value={orderType}
              onChange={(e) => setOrderType(e.target.value as Mt5OrderType)}
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded px-2.5 py-2 text-xs text-white outline-none"
            >
              <option value="MARKET">Exécution au marché</option>
              <option value="BUY_LIMIT">Buy Limit (Ordre différé)</option>
              <option value="SELL_LIMIT">Sell Limit (Ordre différé)</option>
              <option value="BUY_STOP">Buy Stop (Ordre différé)</option>
              <option value="SELL_STOP">Sell Stop (Ordre différé)</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-[#858585]">Volume (Lots)</span>
              <span className="text-[#858585] font-mono">
                1 lot = {contractSize} u.
              </span>
            </div>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={lots}
              onChange={(e) => setLots(e.target.value)}
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded px-2.5 py-2 text-xs font-mono text-white outline-none"
            />
            <div className="grid grid-cols-5 gap-1 mt-1.5">
              {['0.01', '0.05', '0.10', '0.50', '1.00'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setLots(preset)}
                  className="py-1 rounded bg-[#080808] border border-[#222222] hover:border-[#FFD400] text-[10px] font-mono text-white"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {orderType !== 'MARKET' && (
            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Prix d’activation
              </label>
              <input
                type="number"
                step="any"
                value={triggerPrice}
                onChange={(e) => setTriggerPrice(e.target.value)}
                placeholder={
                  livePrice !== null ? String(livePrice) : 'Prix cible'
                }
                className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded px-2.5 py-2 text-xs font-mono text-white outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Stop Loss (S/L)
              </label>
              <input
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                placeholder="0.00"
                className="w-full bg-[#080808] border border-[#262626] focus:border-red-500 rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Take Profit (T/P)
              </label>
              <input
                type="number"
                step="any"
                value={takeProfit}
                onChange={(e) => setTakeProfit(e.target.value)}
                placeholder="0.00"
                className="w-full bg-[#080808] border border-[#262626] focus:border-emerald-500 rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#858585] mb-1">
              Commentaire
            </label>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Note de setup..."
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded px-2.5 py-1.5 text-xs text-white outline-none"
            />
          </div>

          {livePrice !== null && Number(lots) > 0 && (
            <div className="text-[11px] text-[#858585] flex justify-between font-mono tabular-nums pt-1 border-t border-[#1A1A1A]">
              <span>Marge requise (1:10)</span>
              <span className="text-white">
                {formatCurrencyUsd(
                  (livePrice * Number(lots) * contractSize) / 10
                )}
              </span>
            </div>
          )}

          {error && <div className="text-xs text-red-400">{error}</div>}

          {orderType === 'MARKET' ? (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={submitting || livePrice === null}
                onClick={() => void executeMt5Order('SHORT')}
                className="py-2.5 rounded bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-bold transition-colors"
              >
                Sell by Market
              </button>
              <button
                type="button"
                disabled={submitting || livePrice === null}
                onClick={() => void executeMt5Order('LONG')}
                className="py-2.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold transition-colors"
              >
                Buy by Market
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={submitting || livePrice === null}
              onClick={() => void executeMt5Order()}
              className="w-full py-2.5 rounded bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-40 text-[#080808] text-xs font-bold transition-colors"
            >
              Placer {orderType.replace('_', ' ')}
            </button>
          )}
        </div>
      </div>

      {/* MT5 Bottom Toolbox: Trade / Ordres / Historique */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
        <div className="px-4 py-2 border-b border-[#1E1E1E] flex items-center gap-2">
          {(
            [
              ['trade', `Trade (${openPositions.length})`],
              ['orders', `Ordres en attente (${pendingOrders.length})`],
              ['history', `Historique (${closedPositions.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setToolboxTab(id)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                toolboxTab === id
                  ? 'bg-[#FFD400] text-[#080808] font-semibold'
                  : 'text-[#858585] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Tab 1: Open Positions */}
        {toolboxTab === 'trade' && (
          <div className="overflow-x-auto">
            {openPositions.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#858585]">
                Aucune position ouverte dans la boîte à outils MT5.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E1E1E] text-[#858585]">
                    <th className="py-2.5 px-3">Ticket</th>
                    <th className="py-2.5 px-3">Symbole</th>
                    <th className="py-2.5 px-3">Heure</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Volume</th>
                    <th className="py-2.5 px-3 text-right">Prix</th>
                    <th className="py-2.5 px-3 text-right">S/L</th>
                    <th className="py-2.5 px-3 text-right">T/P</th>
                    <th className="py-2.5 px-3 text-right">Cours</th>
                    <th className="py-2.5 px-3 text-right">Profit</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1A1A] font-mono tabular-nums">
                  {openPositions.map((pos) => {
                    const current = quotesMap[pos.assetId]?.price ?? null;
                    const pnl =
                      current !== null
                        ? pos.side === 'LONG'
                          ? (current - pos.entryPrice) * pos.quantity
                          : (pos.entryPrice - current) * pos.quantity
                        : null;
                    const isEditing = editingId === pos.id;

                    return (
                      <tr key={pos.id} className="hover:bg-[#161616]">
                        <td className="py-2.5 px-3 text-[#858585]">
                          #{pos.ticket}
                        </td>
                        <td className="py-2.5 px-3 font-sans font-semibold text-white">
                          {pos.symbol}
                        </td>
                        <td className="py-2.5 px-3 text-[#858585]">
                          {formatDateTime(pos.openedAt)}
                        </td>
                        <td
                          className={`py-2.5 px-3 font-bold ${
                            pos.side === 'LONG'
                              ? 'text-emerald-400'
                              : 'text-red-400'
                          }`}
                        >
                          {pos.side === 'LONG' ? 'buy' : 'sell'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-white">
                          {pos.lots}
                        </td>
                        <td className="py-2.5 px-3 text-right text-white">
                          {pos.entryPrice}
                        </td>
                        <td className="py-2.5 px-3 text-right text-red-400">
                          {isEditing ? (
                            <input
                              type="number"
                              step="any"
                              value={editSl}
                              onChange={(e) => setEditSl(e.target.value)}
                              className="w-20 bg-[#080808] border border-[#333] rounded px-1.5 py-0.5 text-right text-xs text-white"
                            />
                          ) : (
                            pos.stopLoss ?? '—'
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right text-emerald-400">
                          {isEditing ? (
                            <input
                              type="number"
                              step="any"
                              value={editTp}
                              onChange={(e) => setEditTp(e.target.value)}
                              className="w-20 bg-[#080808] border border-[#333] rounded px-1.5 py-0.5 text-right text-xs text-white"
                            />
                          ) : (
                            pos.takeProfit ?? '—'
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right text-white">
                          {current !== null ? current : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-semibold ${
                            pnl === null
                              ? 'text-[#858585]'
                              : pnl >= 0
                                ? 'text-emerald-400'
                                : 'text-red-400'
                          }`}
                        >
                          {pnl !== null ? formatCurrencyUsd(pnl) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isEditing ? (
                              <button
                                type="button"
                                onClick={() => void handleSaveModify(pos.id)}
                                className="px-2 py-1 rounded bg-[#FFD400] text-[#080808] font-sans text-[11px] font-semibold"
                              >
                                OK
                              </button>
                            ) : (
                              <button
                                type="button"
                                aria-label="Modifier SL/TP"
                                onClick={() => {
                                  setEditingId(pos.id);
                                  setEditSl(
                                    pos.stopLoss !== null
                                      ? String(pos.stopLoss)
                                      : ''
                                  );
                                  setEditTp(
                                    pos.takeProfit !== null
                                      ? String(pos.takeProfit)
                                      : ''
                                  );
                                }}
                                className="p-1 text-[#858585] hover:text-[#FFD400]"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label="Clôturer la position"
                              disabled={current === null}
                              onClick={() => void closeDemoPosition(pos.id)}
                              className="p-1 text-[#858585] hover:text-red-400 disabled:opacity-30"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 2: Pending Limit/Stop Orders */}
        {toolboxTab === 'orders' && (
          <div className="overflow-x-auto">
            {pendingOrders.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#858585]">
                Aucun ordre différé en attente d’exécution.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E1E1E] text-[#858585]">
                    <th className="py-2.5 px-3">Ticket</th>
                    <th className="py-2.5 px-3">Symbole</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Lots</th>
                    <th className="py-2.5 px-3 text-right">Prix cible</th>
                    <th className="py-2.5 px-3 text-right">S/L</th>
                    <th className="py-2.5 px-3 text-right">T/P</th>
                    <th className="py-2.5 px-3 text-right">Annuler</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1A1A] font-mono tabular-nums">
                  {pendingOrders.map((ord) => (
                    <tr key={ord.id}>
                      <td className="py-2.5 px-3 text-[#858585]">
                        #{ord.ticket}
                      </td>
                      <td className="py-2.5 px-3 font-sans font-semibold text-white">
                        {ord.symbol}
                      </td>
                      <td className="py-2.5 px-3 text-[#FFD400]">
                        {ord.orderType}
                      </td>
                      <td className="py-2.5 px-3 text-right text-white">
                        {ord.lots}
                      </td>
                      <td className="py-2.5 px-3 text-right text-white">
                        {ord.triggerPrice}
                      </td>
                      <td className="py-2.5 px-3 text-right text-red-400">
                        {ord.stopLoss ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-400">
                        {ord.takeProfit ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => void cancelPendingOrder(ord.id)}
                          className="text-red-400 hover:underline font-sans text-xs"
                        >
                          Annuler
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 3: Closed History */}
        {toolboxTab === 'history' && (
          <div className="overflow-x-auto">
            {closedPositions.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#858585]">
                Aucun deal clôturé dans l’historique MT5.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E1E1E] text-[#858585]">
                    <th className="py-2.5 px-3">Ticket</th>
                    <th className="py-2.5 px-3">Symbole</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Lots</th>
                    <th className="py-2.5 px-3 text-right">Entrée</th>
                    <th className="py-2.5 px-3 text-right">Sortie</th>
                    <th className="py-2.5 px-3">Motif</th>
                    <th className="py-2.5 px-3 text-right">Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1A1A] font-mono tabular-nums">
                  {closedPositions.map((pos) => (
                    <tr key={pos.id}>
                      <td className="py-2.5 px-3 text-[#858585]">
                        #{pos.ticket}
                      </td>
                      <td className="py-2.5 px-3 font-sans font-semibold text-white">
                        {pos.symbol}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-bold ${
                          pos.side === 'LONG'
                            ? 'text-emerald-400'
                            : 'text-red-400'
                        }`}
                      >
                        {pos.side === 'LONG' ? 'buy' : 'sell'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-white">
                        {pos.lots}
                      </td>
                      <td className="py-2.5 px-3 text-right text-white">
                        {pos.entryPrice}
                      </td>
                      <td className="py-2.5 px-3 text-right text-white">
                        {pos.exitPrice ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#858585]">
                        {pos.closeReason ?? 'MANUAL'}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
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
            )}
          </div>
        )}
      </div>
    </div>
  );
};
