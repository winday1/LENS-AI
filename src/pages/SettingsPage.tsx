import React, { useState } from 'react';
import { Save } from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import { Timeframe } from '../types/market.ts';
import { TIMEFRAMES } from '../utils/format.ts';

export const SettingsPage: React.FC = () => {
  const { settings, updateSettings } = useLens();

  const [displayName, setDisplayName] = useState(settings.displayName);
  const [email, setEmail] = useState(settings.email);
  const [role, setRole] = useState(settings.role);
  const [defaultTimeframe, setDefaultTimeframe] = useState<Timeframe>(
    settings.defaultTimeframe
  );
  const [preferredChartEngine, setPreferredChartEngine] = useState<
    'sync' | 'tradingview'
  >(settings.preferredChartEngine);
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    settings.notificationsEnabled
  );
  const [signalMinConfidence, setSignalMinConfidence] = useState(
    settings.signalMinConfidence
  );
  const [savedBanner, setSavedBanner] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      displayName,
      email,
      role,
      defaultTimeframe,
      preferredChartEngine,
      notificationsEnabled,
      signalMinConfidence,
    });
    setSavedBanner(true);
    window.setTimeout(() => setSavedBanner(false), 3000);
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-semibold text-white">Settings</h1>
        <p className="text-xs text-[#858585]">
          Préférences utilisateur, moteur graphique et alertes intelligentes
        </p>
      </div>

      {/* Preferences Form */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-5"
      >
        <h2 className="text-sm font-semibold text-white border-b border-[#1E1E1E] pb-3">
          Profil & Préférences d’analyse
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-[#858585] mb-1.5">
              Nom d’affichage
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-[#858585] mb-1.5">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-[#858585] mb-1.5">Rôle</label>
            <input
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-[#858585] mb-1.5">
              Unité de temps par défaut
            </label>
            <select
              value={defaultTimeframe}
              onChange={(e) =>
                setDefaultTimeframe(e.target.value as Timeframe)
              }
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
            >
              {TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#858585] mb-1.5">
              Moteur graphique préféré
            </label>
            <select
              value={preferredChartEngine}
              onChange={(e) =>
                setPreferredChartEngine(
                  e.target.value as 'sync' | 'tradingview'
                )
              }
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white outline-none"
            >
              <option value="sync">LENS Sync Chart (Lightweight Charts)</option>
              <option value="tradingview">TradingView Widget</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#858585] mb-1.5">
              Seuil confiance notifications ({signalMinConfidence}%)
            </label>
            <input
              type="range"
              min={0}
              max={95}
              step={5}
              value={signalMinConfidence}
              onChange={(e) => setSignalMinConfidence(Number(e.target.value))}
              className="w-full accent-[#FFD400] mt-2"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[#1E1E1E]">
          <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
              className="accent-[#FFD400] w-4 h-4"
            />
            <span>Activer les notifications intelligentes sur signaux IA</span>
          </label>

          <button
            type="submit"
            className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-2"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Enregistrer</span>
          </button>
        </div>

        {savedBanner && (
          <div className="text-xs text-emerald-400">
            Préférences enregistrées avec succès.
          </div>
        )}
      </form>

      {/* Regulatory Notice */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 text-xs text-[#858585] leading-relaxed">
        <strong className="text-white block mb-1">
          Avertissement réglementaire
        </strong>
        LENS AI est exclusivement un outil logiciel d’intelligence artificielle et
        d’aide à la décision financière. LENS AI n’est ni une banque, ni un
        courtier (broker), ni une plateforme d’échange (exchange). La plateforme
        ne collecte aucun dépôt et ne conserve aucun fonds utilisateur.
      </div>
    </div>
  );
};
