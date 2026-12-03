import React, { useState } from 'react';
import { BellPlus, Bookmark, Trash2 } from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import {
  formatPercent,
  formatPrice,
  formatTimeShort,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

export const WatchlistPage: React.FC = () => {
  const {
    assets,
    quotesMap,
    watchlist,
    toggleWatchlist,
    alerts,
    createAlert,
    deleteAlert,
    setSelectedAssetId,
    setActivePage,
  } = useLens();

  const [alertAssetId, setAlertAssetId] = useState('BTC/USD');
  const [alertCondition, setAlertCondition] = useState<'ABOVE' | 'BELOW'>(
    'ABOVE'
  );
  const [alertPrice, setAlertPrice] = useState('');
  const [alertError, setAlertError] = useState<string | null>(null);

  const watchedAssets = assets.filter((a) => watchlist.includes(a.id));
  const otherAssets = assets.filter((a) => !watchlist.includes(a.id));

  const handleCreateAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlertError(null);
    const num = Number(alertPrice);
    if (!Number.isFinite(num) || num <= 0) {
      setAlertError('Veuillez saisir un niveau de prix valide.');
      return;
    }
    try {
      await createAlert({
        assetId: alertAssetId,
        condition: alertCondition,
        targetPrice: num,
      });
      setAlertPrice('');
    } catch (err) {
      setAlertError(err instanceof Error ? err.message : 'Erreur alerte');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">Watchlist</h1>
        <p className="text-xs text-[#858585]">
          Suivi personnalisé des actifs et alertes prix temps réel déclenchées
          sur les flux WebSocket serveur
        </p>
      </div>

      {/* Watchlist Table */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E1E1E] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            Actifs suivis ({watchedAssets.length})
          </h2>
        </div>

        {watchedAssets.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#858585]">
            Votre Watchlist est vide. Ajoutez des actifs ci-dessous.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E1E1E] text-[#858585]">
                  <th className="py-3 px-4">Symbole</th>
                  <th className="py-3 px-4">Fournisseur</th>
                  <th className="py-3 px-4 text-right">Prix</th>
                  <th className="py-3 px-4 text-right">Variation</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">MAJ</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1A1A]">
                {watchedAssets.map((asset) => {
                  const q = quotesMap[asset.id];
                  const hasPrice = q && q.price !== null;
                  const pos = (q?.changePercent ?? 0) >= 0;

                  return (
                    <tr key={asset.id} className="hover:bg-[#161616]">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAssetId(asset.id);
                            setActivePage('live-markets');
                          }}
                          className="font-semibold text-white hover:text-[#FFD400]"
                        >
                          {asset.symbol}
                        </button>
                        <div className="text-[11px] text-[#858585]">
                          {asset.name}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[#858585]">
                        {getProviderLabel(asset.provider)}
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
                            : pos
                              ? 'text-emerald-400'
                              : 'text-red-400'
                        }`}
                      >
                        {hasPrice ? formatPercent(q.changePercent) : '—'}
                      </td>
                      <td
                        className={`py-3 px-4 font-mono ${getStatusColorClass(
                          q?.status ?? 'DATA UNAVAILABLE'
                        )}`}
                      >
                        {q?.status ?? 'DATA UNAVAILABLE'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#858585]">
                        {formatTimeShort(q?.lastUpdatedAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void toggleWatchlist(asset.id)}
                          className="text-red-400 hover:text-red-300 text-xs"
                        >
                          Retirer
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add more assets */}
      {otherAssets.length > 0 && (
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-3">
          <div className="text-sm font-semibold text-white">
            Ajouter des actifs disponibles
          </div>
          <div className="flex flex-wrap gap-2">
            {otherAssets.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => void toggleWatchlist(a.id)}
                className="px-3 py-1.5 rounded-lg bg-[#080808] border border-[#242424] hover:border-[#FFD400] text-xs text-white flex items-center gap-2"
              >
                <Bookmark className="w-3.5 h-3.5 text-[#FFD400]" />
                <span>{a.symbol}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Price Alerts */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
        <div className="text-sm font-semibold text-white">
          Alertes de prix automatiques
        </div>

        <form
          onSubmit={(e) => void handleCreateAlert(e)}
          className="flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="block text-[11px] text-[#858585] mb-1">
              Actif
            </label>
            <select
              value={alertAssetId}
              onChange={(e) => setAlertAssetId(e.target.value)}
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
              value={alertCondition}
              onChange={(e) =>
                setAlertCondition(e.target.value as 'ABOVE' | 'BELOW')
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
              value={alertPrice}
              onChange={(e) => setAlertPrice(e.target.value)}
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

        {alertError && <div className="text-xs text-red-400">{alertError}</div>}

        <div className="divide-y divide-[#1A1A1A]">
          {alerts.length === 0 ? (
            <div className="py-4 text-xs text-[#858585]">
              Aucune alerte de prix configurée.
            </div>
          ) : (
            alerts.map((al) => (
              <div
                key={al.id}
                className="py-2.5 flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-3 font-mono">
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
    </div>
  );
};
