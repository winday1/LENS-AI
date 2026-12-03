import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Calculator,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import { ChartDataResponse, RiskAuditReport } from '../types/market.ts';
import { formatCurrencyUsd, formatPrice } from '../utils/format.ts';

interface RiskScenarioConfig {
  id: string;
  name: string;
  side: 'LONG' | 'SHORT';
  capital: number;
  riskPercent: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  leverage: number;
  feeRatePct: number; // total round-trip fee %
  spreadPct: number; // spread %
  holdDays: number;
  dailyFundingPct: number;
}

interface ComputedRiskMetrics {
  riskBudgetUsd: number;
  slDistance: number;
  slPercent: number;
  tpDistance: number;
  tpPercent: number;
  rawRiskReward: number;
  theoreticalUnits: number;
  mt5Lots: number;
  notionalUsd: number;
  marginRequiredUsd: number;
  commissionUsd: number;
  spreadUsd: number;
  fundingUsd: number;
  totalFeesUsd: number;
  feesPctOfRisk: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  netProfitUsd: number;
  netLossUsd: number;
  netRiskReward: number;
  breakevenWinRatePct: number;
  realBreakevenPrice: number;
  drawdown5Pct: number;
  recovery5Pct: number;
  marginOverflow: boolean;
  validLevels: boolean;
}

function getContractSizeClient(assetId: string): number {
  if (assetId === 'BTC/USD') return 1;
  if (assetId === 'ETH/USD') return 10;
  if (assetId === 'SOL/USD' || assetId === 'BNB/USD') return 100;
  if (assetId === 'XRP/USD' || assetId === 'AVAX/USD') return 1000;
  if (assetId === 'XAU/USD') return 10;
  if (assetId === 'NASDAQ' || assetId === 'S&P 500') return 1;
  if (assetId === 'AAPL' || assetId === 'NVDA' || assetId === 'MSFT') return 10;
  return 10000;
}

function computeRiskMetrics(
  cfg: RiskScenarioConfig,
  assetId: string
): ComputedRiskMetrics {
  const validLevels =
    cfg.entryPrice > 0 &&
    cfg.stopLoss > 0 &&
    cfg.takeProfit > 0 &&
    cfg.capital > 0 &&
    cfg.riskPercent > 0 &&
    (cfg.side === 'LONG'
      ? cfg.stopLoss < cfg.entryPrice && cfg.takeProfit > cfg.entryPrice
      : cfg.stopLoss > cfg.entryPrice && cfg.takeProfit < cfg.entryPrice);

  const riskBudgetUsd = Math.max(0, (cfg.capital * cfg.riskPercent) / 100);
  const slDistance = Math.abs(cfg.entryPrice - cfg.stopLoss);
  const tpDistance = Math.abs(cfg.takeProfit - cfg.entryPrice);
  const slPercent = cfg.entryPrice > 0 ? (slDistance / cfg.entryPrice) * 100 : 0;
  const tpPercent = cfg.entryPrice > 0 ? (tpDistance / cfg.entryPrice) * 100 : 0;
  const rawRiskReward = slDistance > 0 ? tpDistance / slDistance : 0;

  const theoreticalUnits =
    validLevels && slDistance > 0 ? riskBudgetUsd / slDistance : 0;
  const contractSize = getContractSizeClient(assetId);
  const mt5Lots = theoreticalUnits / contractSize;

  const notionalUsd = theoreticalUnits * cfg.entryPrice;
  const marginRequiredUsd =
    cfg.leverage > 0 ? notionalUsd / cfg.leverage : notionalUsd;

  const commissionUsd = notionalUsd * (cfg.feeRatePct / 100);
  const spreadUsd = notionalUsd * (cfg.spreadPct / 100);
  const fundingUsd =
    notionalUsd * (cfg.dailyFundingPct / 100) * Math.max(0, cfg.holdDays);
  const totalFeesUsd = commissionUsd + spreadUsd + fundingUsd;

  const grossProfitUsd = theoreticalUnits * tpDistance;
  const grossLossUsd = riskBudgetUsd;

  const netProfitUsd = grossProfitUsd - totalFeesUsd;
  const netLossUsd = grossLossUsd + totalFeesUsd;
  const netRiskReward = netLossUsd > 0 ? Math.max(0, netProfitUsd) / netLossUsd : 0;

  const feesPctOfRisk =
    riskBudgetUsd > 0 ? (totalFeesUsd / riskBudgetUsd) * 100 : 0;
  const breakevenWinRatePct =
    netRiskReward > 0 ? (100 / (1 + netRiskReward)) : 100;

  const feePerUnit = theoreticalUnits > 0 ? totalFeesUsd / theoreticalUnits : 0;
  const realBreakevenPrice =
    cfg.side === 'LONG'
      ? cfg.entryPrice + feePerUnit
      : Math.max(0, cfg.entryPrice - feePerUnit);

  // Compounding 5 consecutive losses
  const rFrac = Math.min(0.99, cfg.riskPercent / 100);
  const remainAfter5 = Math.pow(1 - rFrac, 5);
  const drawdown5Pct = (1 - remainAfter5) * 100;
  const recovery5Pct = remainAfter5 > 0 ? ((1 / remainAfter5) - 1) * 100 : 9999;

  return {
    riskBudgetUsd,
    slDistance,
    slPercent,
    tpDistance,
    tpPercent,
    rawRiskReward,
    theoreticalUnits,
    mt5Lots,
    notionalUsd,
    marginRequiredUsd,
    commissionUsd,
    spreadUsd,
    fundingUsd,
    totalFeesUsd,
    feesPctOfRisk,
    grossProfitUsd,
    grossLossUsd,
    netProfitUsd,
    netLossUsd,
    netRiskReward,
    breakevenWinRatePct,
    realBreakevenPrice,
    drawdown5Pct,
    recovery5Pct,
    marginOverflow: marginRequiredUsd > cfg.capital,
    validLevels,
  };
}

export const AiRiskManagerPage: React.FC = () => {
  const {
    assets,
    quotesMap,
    selectedAssetId,
    setSelectedAssetId,
    demoCashBalance,
    demoPositions,
  } = useLens();

  const currentAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? assets[0],
    [assets, selectedAssetId]
  );
  const dec = currentAsset?.decimals ?? 2;
  const liveQuote = quotesMap[selectedAssetId];

  const [side, setSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [capital, setCapital] = useState<number>(
    Math.round(demoCashBalance || 10000)
  );
  const [riskPercent, setRiskPercent] = useState<number>(1.0);
  const [entryPrice, setEntryPrice] = useState<number>(0);
  const [stopLoss, setStopLoss] = useState<number>(0);
  const [takeProfit, setTakeProfit] = useState<number>(0);
  const [leverage, setLeverage] = useState<number>(10);
  const [feeRatePct, setFeeRatePct] = useState<number>(0.1);
  const [spreadPct, setSpreadPct] = useState<number>(0.02);
  const [holdDays, setHoldDays] = useState<number>(1);
  const [dailyFundingPct, setDailyFundingPct] = useState<number>(0.02);
  const [estimatedWinRate, setEstimatedWinRate] = useState<number>(50);
  const [compoundLosses, setCompoundLosses] = useState<boolean>(true);

  const [marketContext, setMarketContext] = useState<ChartDataResponse | null>(
    null
  );
  const [loadingContext, setLoadingContext] = useState<boolean>(false);

  const [customScenarios, setCustomScenarios] = useState<RiskScenarioConfig[]>(
    []
  );
  const [customScenarioName, setCustomScenarioName] = useState<string>('');

  const [auditReport, setAuditReport] = useState<RiskAuditReport | null>(null);
  const [auditing, setAuditing] = useState<boolean>(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const syncFromRealMarket = async (
    assetIdToLoad: string,
    targetSide: 'LONG' | 'SHORT'
  ) => {
    setLoadingContext(true);
    try {
      const res = await fetch(
        `/api/markets/chart?asset=${encodeURIComponent(assetIdToLoad)}&timeframe=1h`
      );
      if (res.ok) {
        const data = (await res.json()) as ChartDataResponse;
        setMarketContext(data);

        const price =
          quotesMap[assetIdToLoad]?.price ??
          data.candles[data.candles.length - 1]?.close ??
          0;
        const atr =
          data.indicators.atr14 && data.indicators.atr14 > 0
            ? data.indicators.atr14
            : price * 0.01;
        const decimals = data.asset.decimals ?? 2;

        if (price > 0) {
          const slDist = Math.max(atr * 1.5, price * 0.004);
          const tpDist = slDist * 2.2;
          setEntryPrice(Number(price.toFixed(decimals)));
          if (targetSide === 'LONG') {
            setStopLoss(Number((price - slDist).toFixed(decimals)));
            setTakeProfit(Number((price + tpDist).toFixed(decimals)));
          } else {
            setStopLoss(Number((price + slDist).toFixed(decimals)));
            setTakeProfit(Number((price - tpDist).toFixed(decimals)));
          }
        }
      }
    } finally {
      setLoadingContext(false);
    }
  };

  useEffect(() => {
    if (!selectedAssetId) return;
    void syncFromRealMarket(selectedAssetId, side);
    setAuditReport(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAssetId]);

  const handleSideToggle = (nextSide: 'LONG' | 'SHORT') => {
    setSide(nextSide);
    if (entryPrice > 0 && stopLoss > 0 && takeProfit > 0) {
      const slDist = Math.abs(entryPrice - stopLoss);
      const tpDist = Math.abs(takeProfit - entryPrice);
      if (nextSide === 'LONG') {
        setStopLoss(Number((entryPrice - slDist).toFixed(dec)));
        setTakeProfit(Number((entryPrice + tpDist).toFixed(dec)));
      } else {
        setStopLoss(Number((entryPrice + slDist).toFixed(dec)));
        setTakeProfit(Number((entryPrice - tpDist).toFixed(dec)));
      }
    }
  };

  const applyAtrLevels = (atrMultSl: number, rrMult: number) => {
    if (entryPrice <= 0) return;
    const atr =
      marketContext?.indicators.atr14 && marketContext.indicators.atr14 > 0
        ? marketContext.indicators.atr14
        : entryPrice * 0.01;
    const slDist = atr * atrMultSl;
    const tpDist = slDist * rrMult;
    if (side === 'LONG') {
      setStopLoss(Number((entryPrice - slDist).toFixed(dec)));
      setTakeProfit(Number((entryPrice + tpDist).toFixed(dec)));
    } else {
      setStopLoss(Number((entryPrice + slDist).toFixed(dec)));
      setTakeProfit(Number((entryPrice - tpDist).toFixed(dec)));
    }
  };

  const currentConfig: RiskScenarioConfig = {
    id: 'current',
    name: 'Scénario Actuel',
    side,
    capital,
    riskPercent,
    entryPrice,
    stopLoss,
    takeProfit,
    leverage,
    feeRatePct,
    spreadPct,
    holdDays,
    dailyFundingPct,
  };

  const metrics = useMemo(
    () => computeRiskMetrics(currentConfig, selectedAssetId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      side,
      capital,
      riskPercent,
      entryPrice,
      stopLoss,
      takeProfit,
      leverage,
      feeRatePct,
      spreadPct,
      holdDays,
      dailyFundingPct,
      selectedAssetId,
    ]
  );

  // Mathematical expectancy per trade
  const expectancyUsd = useMemo(() => {
    const winProb = estimatedWinRate / 100;
    const lossProb = 1 - winProb;
    return winProb * metrics.netProfitUsd - lossProb * metrics.netLossUsd;
  }, [estimatedWinRate, metrics.netProfitUsd, metrics.netLossUsd]);

  // Stop Loss vs ATR & Structure diagnostic
  const slDiagnostic = useMemo(() => {
    const atr = marketContext?.indicators.atr14 ?? null;
    const ratio = atr && atr > 0 ? metrics.slDistance / atr : null;
    const support = marketContext?.indicators.supportLevels[0] ?? null;
    const resistance = marketContext?.indicators.resistanceLevels[0] ?? null;

    let label = 'Distance non évaluée';
    let tone = 'text-[#858585]';
    let detail =
      'Chargez les données réelles du marché pour comparer votre Stop Loss à la volatilité ATR(14).';

    if (ratio !== null) {
      if (ratio < 0.75) {
        label = `Serré (${ratio.toFixed(2)}x ATR)`;
        tone = 'text-red-400';
        detail =
          'Votre Stop Loss est inférieur à la respiration normale 1h : risque élevé de déclenchement sur simple bruit de marché.';
      } else if (ratio <= 2.4) {
        label = `Équilibré (${ratio.toFixed(2)}x ATR)`;
        tone = 'text-emerald-400';
        detail =
          'Distance adaptée à la volatilité actuelle ATR(14), laissant respirer la position tout en limitant la perte.';
      } else {
        label = `Large (${ratio.toFixed(2)}x ATR)`;
        tone = 'text-[#FFD400]';
        detail =
          'Stop Loss très large par rapport à l’ATR : impose une taille de position plus petite pour préserver le budget risque.';
      }
    }

    let structureNote = 'Aucun niveau structurel proche détecté.';
    if (side === 'LONG' && support !== null && stopLoss > 0) {
      structureNote =
        stopLoss < support
          ? `Bien protégé sous le support réel (${formatPrice(support, dec)}).`
          : `Attention : Stop Loss placé AU-DESSUS du support réel (${formatPrice(support, dec)}) — exposé aux mèches.`;
    } else if (side === 'SHORT' && resistance !== null && stopLoss > 0) {
      structureNote =
        stopLoss > resistance
          ? `Bien protégé au-dessus de la résistance réelle (${formatPrice(resistance, dec)}).`
          : `Attention : Stop Loss placé SOUS la résistance réelle (${formatPrice(resistance, dec)}) — exposé aux mèches.`;
    }

    return { atr, ratio, support, resistance, label, tone, detail, structureNote };
  }, [marketContext, metrics.slDistance, side, stopLoss, dec]);

  // Drawdown simulation table (1, 3, 5, 8, 10 losses)
  const drawdownRows = useMemo(() => {
    const counts = [1, 3, 5, 8, 10];
    return counts.map((n) => {
      const r = Math.min(0.99, Math.max(0, riskPercent / 100));
      let remaining = capital;
      if (compoundLosses) {
        remaining = capital * Math.pow(1 - r, n);
      } else {
        remaining = Math.max(0, capital - capital * r * n);
      }
      const ddPct = capital > 0 ? ((capital - remaining) / capital) * 100 : 0;
      const recoveryPct =
        remaining > 0 ? ((capital - remaining) / remaining) * 100 : 9999;

      return {
        losses: n,
        remainingCapital: remaining,
        drawdownPct: ddPct,
        recoveryNeededPct: recoveryPct,
      };
    });
  }, [capital, riskPercent, compoundLosses]);

  // Pre-built + custom Scenario Comparison Matrix
  const comparedScenarios = useMemo(() => {
    const presets: RiskScenarioConfig[] = [
      {
        ...currentConfig,
        id: 'preset-prudent',
        name: 'Prudent (0.5%)',
        riskPercent: 0.5,
      },
      {
        ...currentConfig,
        id: 'preset-equilibre',
        name: 'Équilibré (1.0%)',
        riskPercent: 1.0,
      },
      {
        ...currentConfig,
        id: 'preset-dynamique',
        name: 'Dynamique (2.5%)',
        riskPercent: 2.5,
      },
    ];

    const all = [
      { ...currentConfig, name: 'Actuel (Votre saisie)' },
      ...presets,
      ...customScenarios,
    ];

    return all.map((sc) => ({
      config: sc,
      calc: computeRiskMetrics(sc, selectedAssetId),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    side,
    capital,
    riskPercent,
    entryPrice,
    stopLoss,
    takeProfit,
    leverage,
    feeRatePct,
    spreadPct,
    holdDays,
    dailyFundingPct,
    customScenarios,
    selectedAssetId,
  ]);

  const handleSaveScenario = () => {
    const label =
      customScenarioName.trim() ||
      `Scénario ${customScenarios.length + 1} (${riskPercent}% · R:R 1:${metrics.netRiskReward.toFixed(1)})`;
    setCustomScenarios((prev) => [
      ...prev.slice(-3),
      {
        ...currentConfig,
        id: `custom_${Date.now()}`,
        name: label,
      },
    ]);
    setCustomScenarioName('');
  };

  const handleRunAiAudit = async () => {
    setAuditing(true);
    setAuditError(null);
    try {
      const res = await fetch('/api/ai/risk-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: currentAsset?.symbol ?? selectedAssetId,
          side,
          accountCapital: capital,
          riskPercent,
          entryPrice,
          stopLoss,
          takeProfit,
          leverage,
          netRiskReward: metrics.netRiskReward,
          estimatedFeesUsd: metrics.totalFeesUsd,
          atr14: slDiagnostic.atr,
          volatilityPct: marketContext?.indicators.volatilityPct ?? null,
          nearestSupport: slDiagnostic.support,
          nearestResistance: slDiagnostic.resistance,
          drawdown5LossesPct: metrics.drawdown5Pct,
          recoveryGainNeededPct: metrics.recovery5Pct,
          scenariosSummary: comparedScenarios.map((s) => ({
            name: s.config.name,
            riskPercent: s.config.riskPercent,
            netRiskReward: s.calc.netRiskReward,
            drawdown5LossesPct: s.calc.drawdown5Pct,
            feesUsd: s.calc.totalFeesUsd,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Erreur lors de l'audit des risques.");
      }
      setAuditReport(data as RiskAuditReport);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Erreur audit IA');
    } finally {
      setAuditing(false);
    }
  };

  const riskBarTotal = Math.max(
    1,
    metrics.grossLossUsd + metrics.totalFeesUsd + Math.max(0, metrics.netProfitUsd)
  );
  const lossBarWidth = (metrics.grossLossUsd / riskBarTotal) * 100;
  const feeBarWidth = (metrics.totalFeesUsd / riskBarTotal) * 100;
  const profitBarWidth =
    (Math.max(0, metrics.netProfitUsd) / riskBarTotal) * 100;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#FFD400]/10 border border-[#FFD400]/40 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-[#FFD400]" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">AI Risk Manager</h1>
            <p className="text-xs text-[#858585]">
              Comprendre et maîtriser vos risques · Calculateur R:R, taille de position, frais, drawdown, Stop Loss & scénarios
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleRunAiAudit()}
          disabled={auditing || !metrics.validLevels}
          className="px-4 py-2.5 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-50 text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-2 min-h-[40px]"
        >
          <BrainCircuit className="w-4 h-4" />
          <span>{auditing ? 'Audit IA en cours...' : 'Audit IA des Risques'}</span>
        </button>
      </div>

      {/* Main Grid: Parameters (Left) + Core Results (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Input Parameters Panel */}
        <section className="lg:col-span-5 bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#1E1E1E] pb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Calculator className="w-4 h-4 text-[#FFD400]" />
              <span>Paramètres de Simulation</span>
            </div>
            <button
              type="button"
              onClick={() => void syncFromRealMarket(selectedAssetId, side)}
              disabled={loadingContext}
              className="text-xs text-[#FFD400] hover:underline flex items-center gap-1"
            >
              <RefreshCw
                className={`w-3 h-3 ${loadingContext ? 'animate-spin' : ''}`}
              />
              <span>Charger ATR & prix réels</span>
            </button>
          </div>

          {/* Asset & Direction */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Actif financier
              </label>
              <select
                value={selectedAssetId}
                onChange={(e) => setSelectedAssetId(e.target.value)}
                className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white outline-none"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.symbol} — {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Sens de l'opération
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSideToggle('LONG')}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    side === 'LONG'
                      ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                      : 'bg-[#080808] border-[#262626] text-[#858585]'
                  }`}
                >
                  BUY (LONG)
                </button>
                <button
                  type="button"
                  onClick={() => handleSideToggle('SHORT')}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    side === 'SHORT'
                      ? 'bg-red-500/20 border-red-500 text-red-400'
                      : 'bg-[#080808] border-[#262626] text-[#858585]'
                  }`}
                >
                  SELL (SHORT)
                </button>
              </div>
            </div>
          </div>

          {/* Capital & Risk % */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Capital du compte ($)
              </label>
              <input
                type="number"
                min={10}
                step={100}
                value={capital}
                onChange={(e) => setCapital(Math.max(10, Number(e.target.value)))}
                className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-[#858585]">Risque par trade (%)</span>
                <span className="font-mono text-[#FFD400]">
                  {formatCurrencyUsd(metrics.riskBudgetUsd)}
                </span>
              </div>
              <input
                type="number"
                min={0.1}
                max={50}
                step={0.1}
                value={riskPercent}
                onChange={(e) =>
                  setRiskPercent(Math.max(0.1, Math.min(50, Number(e.target.value))))
                }
                className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
              />
              <div className="flex items-center gap-1 mt-1.5">
                {[0.5, 1, 2, 3, 5].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setRiskPercent(pct)}
                    className={`flex-1 py-1 rounded text-[10px] font-mono border ${
                      riskPercent === pct
                        ? 'bg-[#FFD400] text-[#080808] border-[#FFD400] font-bold'
                        : 'bg-[#080808] text-[#858585] border-[#242424] hover:text-white'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Entry, Stop Loss, Take Profit */}
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Prix d'entrée
              </label>
              <input
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => setEntryPrice(Number(e.target.value))}
                className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-2.5 py-2 text-xs font-mono text-white outline-none"
              />
              {liveQuote?.price && (
                <button
                  type="button"
                  onClick={() =>
                    setEntryPrice(Number(liveQuote.price!.toFixed(dec)))
                  }
                  className="text-[10px] text-[#FFD400] hover:underline mt-1"
                >
                  Direct : {formatPrice(liveQuote.price, dec)}
                </button>
              )}
            </div>

            <div>
              <label className="block text-[11px] text-red-400 mb-1">
                Stop Loss
              </label>
              <input
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(Number(e.target.value))}
                className="w-full bg-[#080808] border border-red-900/50 focus:border-red-400 rounded-lg px-2.5 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] text-emerald-400 mb-1">
                Take Profit
              </label>
              <input
                type="number"
                step="any"
                value={takeProfit}
                onChange={(e) => setTakeProfit(Number(e.target.value))}
                className="w-full bg-[#080808] border border-emerald-900/50 focus:border-emerald-400 rounded-lg px-2.5 py-2 text-xs font-mono text-white outline-none"
              />
            </div>
          </div>

          {!metrics.validLevels && (
            <div className="p-2.5 rounded bg-red-950/40 border border-red-800/50 text-[11px] text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {side === 'LONG'
                  ? 'En BUY (LONG), le Stop Loss doit être inférieur au prix d’entrée et le Take Profit supérieur.'
                  : 'En SELL (SHORT), le Stop Loss doit être supérieur au prix d’entrée et le Take Profit inférieur.'}
              </span>
            </div>
          )}

          {/* Leverage & Fees */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-[#1E1E1E]">
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Levier (1:X)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={leverage}
                onChange={(e) =>
                  setLeverage(Math.max(1, Number(e.target.value)))
                }
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Frais A/R (%)
              </label>
              <input
                type="number"
                min={0}
                max={5}
                step={0.01}
                value={feeRatePct}
                onChange={(e) =>
                  setFeeRatePct(Math.max(0, Number(e.target.value)))
                }
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Spread (%)
              </label>
              <input
                type="number"
                min={0}
                max={3}
                step={0.01}
                value={spreadPct}
                onChange={(e) =>
                  setSpreadPct(Math.max(0, Number(e.target.value)))
                }
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Durée (jours)
              </label>
              <input
                type="number"
                min={0}
                max={365}
                value={holdDays}
                onChange={(e) =>
                  setHoldDays(Math.max(0, Number(e.target.value)))
                }
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Financement / Swap par jour (%)
              </label>
              <input
                type="number"
                min={0}
                max={1}
                step={0.005}
                value={dailyFundingPct}
                onChange={(e) =>
                  setDailyFundingPct(Math.max(0, Number(e.target.value)))
                }
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Win Rate estimé ({estimatedWinRate}%)
              </label>
              <input
                type="range"
                min={10}
                max={90}
                step={5}
                value={estimatedWinRate}
                onChange={(e) => setEstimatedWinRate(Number(e.target.value))}
                className="w-full accent-[#FFD400] mt-2"
              />
            </div>
          </div>
        </section>

        {/* Right 7 Cols: R:R + Position Sizing + Fees + Stop Loss Analysis */}
        <section className="lg:col-span-7 space-y-5">
          {/* Top KPI Cards: R:R, Position Size, Total Fees, Net Expectancy */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* 1. Risk / Reward Calculator */}
            <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  1. Risque / Rendement (R:R)
                </span>
                <span
                  className={`text-sm font-mono font-bold ${
                    metrics.netRiskReward >= 1.8
                      ? 'text-emerald-400'
                      : metrics.netRiskReward >= 1.2
                        ? 'text-[#FFD400]'
                        : 'text-red-400'
                  }`}
                >
                  1 : {metrics.netRiskReward.toFixed(2)} net
                </span>
              </div>

              <div className="h-2.5 w-full rounded-full overflow-hidden bg-[#080808] flex">
                <div
                  style={{ width: `${lossBarWidth}%` }}
                  className="bg-red-500 h-full"
                  title="Risque brut"
                />
                <div
                  style={{ width: `${feeBarWidth}%` }}
                  className="bg-[#FFD400] h-full"
                  title="Frais"
                />
                <div
                  style={{ width: `${profitBarWidth}%` }}
                  className="bg-emerald-500 h-full"
                  title="Gain net"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-mono pt-1">
                <div>
                  <span className="text-[11px] text-[#858585] font-sans block">
                    Gain net potentiel
                  </span>
                  <span className="text-emerald-400 font-bold">
                    +{formatCurrencyUsd(metrics.netProfitUsd)}
                  </span>
                  <span className="text-[10px] text-[#858585] block">
                    TP +{metrics.tpPercent.toFixed(2)}%
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#858585] font-sans block">
                    Perte nette max
                  </span>
                  <span className="text-red-400 font-bold">
                    -{formatCurrencyUsd(metrics.netLossUsd)}
                  </span>
                  <span className="text-[10px] text-[#858585] block">
                    SL -{metrics.slPercent.toFixed(2)}%
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#858585] font-sans block">
                    Win Rate d'équilibre
                  </span>
                  <span className="text-white">
                    {metrics.breakevenWinRatePct.toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#858585] font-sans block">
                    Espérance ({estimatedWinRate}% WR)
                  </span>
                  <span
                    className={
                      expectancyUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }
                  >
                    {expectancyUsd >= 0 ? '+' : ''}
                    {formatCurrencyUsd(expectancyUsd)}
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Theoretical Position Sizing */}
            <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  2. Position Théorique Optimale
                </span>
                <span className="text-xs font-mono text-[#FFD400]">
                  Levier 1:{leverage}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs font-mono">
                <div>
                  <span className="text-[11px] text-[#858585] font-sans block">
                    Quantité (unités)
                  </span>
                  <span className="text-base font-bold text-white">
                    {metrics.theoreticalUnits.toLocaleString('fr-FR', {
                      maximumFractionDigits: 4,
                    })}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#858585] font-sans block">
                    Lots MT5 équiv.
                  </span>
                  <span className="text-base font-bold text-[#FFD400]">
                    {metrics.mt5Lots.toFixed(2)} lots
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#858585] font-sans block">
                    Exposition notionnelle
                  </span>
                  <span className="text-white">
                    {formatCurrencyUsd(metrics.notionalUsd)}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#858585] font-sans block">
                    Marge requise
                  </span>
                  <span
                    className={
                      metrics.marginOverflow ? 'text-red-400 font-bold' : 'text-white'
                    }
                  >
                    {formatCurrencyUsd(metrics.marginRequiredUsd)}
                  </span>
                </div>
              </div>

              {metrics.marginOverflow && (
                <div className="text-[11px] text-red-400 bg-red-950/40 border border-red-900/50 rounded px-2.5 py-1.5">
                  Attention : la marge requise dépasse votre capital (${capital.toLocaleString('fr-FR')}). Élargissez le Stop Loss, réduisez le risque ou augmentez le levier.
                </div>
              )}
            </div>
          </div>

          {/* 3. Fees Breakdown & 4. Stop Loss Analysis */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* 3. Fees Estimation */}
            <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-[#1E1E1E] pb-2">
                <span className="font-semibold text-white">
                  3. Estimation des Frais
                </span>
                <span className="font-mono font-bold text-[#FFD400]">
                  {formatCurrencyUsd(metrics.totalFeesUsd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#858585]">Commission A/R ({feeRatePct}%)</span>
                <span className="font-mono text-white">
                  {formatCurrencyUsd(metrics.commissionUsd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#858585]">Coût du spread ({spreadPct}%)</span>
                <span className="font-mono text-white">
                  {formatCurrencyUsd(metrics.spreadUsd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#858585]">
                  Financement / Swap ({holdDays}j)
                </span>
                <span className="font-mono text-white">
                  {formatCurrencyUsd(metrics.fundingUsd)}
                </span>
              </div>
              <div className="pt-2 border-t border-[#1E1E1E] space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#858585]">Poids vs risque initial</span>
                  <span
                    className={`font-mono font-semibold ${
                      metrics.feesPctOfRisk > 15
                        ? 'text-red-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {metrics.feesPctOfRisk.toFixed(1)}% du risque
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#858585]">Prix breakeven réel</span>
                  <span className="font-mono text-white">
                    {formatPrice(metrics.realBreakevenPrice, dec)}
                  </span>
                </div>
              </div>
            </div>

            {/* 4. Stop Loss Analysis */}
            <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-[#1E1E1E] pb-2">
                <span className="font-semibold text-white">
                  4. Analyse du Stop Loss
                </span>
                <span className={`font-mono font-bold ${slDiagnostic.tone}`}>
                  {slDiagnostic.label}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-[#858585]">Volatilité ATR (14) 1h</span>
                <span className="font-mono text-white">
                  {slDiagnostic.atr ? formatPrice(slDiagnostic.atr, dec) : '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#858585]">Distance de votre Stop</span>
                <span className="font-mono text-white">
                  {formatPrice(metrics.slDistance, dec)} (-{metrics.slPercent.toFixed(2)}%)
                </span>
              </div>

              <p className="text-[11px] text-[#B8B8B8] leading-relaxed">
                {slDiagnostic.detail}
              </p>
              <p className="text-[11px] text-[#FFD400] leading-relaxed">
                {slDiagnostic.structureNote}
              </p>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => applyAtrLevels(1.5, 2.0)}
                  className="flex-1 py-1.5 rounded bg-[#080808] border border-[#262626] hover:border-[#FFD400] text-[11px] text-white"
                >
                  Caler 1.5x ATR (R:R 1:2)
                </button>
                <button
                  type="button"
                  onClick={() => applyAtrLevels(2.0, 2.5)}
                  className="flex-1 py-1.5 rounded bg-[#080808] border border-[#262626] hover:border-[#FFD400] text-[11px] text-white"
                >
                  Large 2x ATR (R:R 1:2.5)
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* AI Risk Audit Output (if triggered) */}
      {auditError && (
        <div className="p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200">
          {auditError}
        </div>
      )}

      {auditReport && (
        <section className="bg-[#111111] border border-[#FFD400]/50 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E1E1E] pb-3">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                    auditReport.riskGrade === 'FAIBLE'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : auditReport.riskGrade === 'MODÉRÉ'
                        ? 'bg-[#FFD400]/20 text-[#FFD400]'
                        : 'bg-red-500/20 text-red-400'
                  }`}
                >
                  RISQUE {auditReport.riskGrade}
                </span>
                <h2 className="text-sm font-semibold text-white">
                  {auditReport.headline}
                </h2>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="bg-[#080808] border border-[#1E1E1E] rounded-lg p-3.5 space-y-1">
              <div className="text-[#858585] font-medium">Analyse du Stop Loss</div>
              <p className="text-white leading-relaxed">
                {auditReport.stopLossVerdict}
              </p>
            </div>
            <div className="bg-[#080808] border border-[#1E1E1E] rounded-lg p-3.5 space-y-1">
              <div className="text-[#858585] font-medium">Risque de Drawdown</div>
              <p className="text-white leading-relaxed">
                {auditReport.drawdownInsight}
              </p>
            </div>
            <div className="bg-[#080808] border border-[#1E1E1E] rounded-lg p-3.5 space-y-1">
              <div className="text-[#858585] font-medium">Impact des Frais</div>
              <p className="text-white leading-relaxed">
                {auditReport.feeImpactNote}
              </p>
            </div>
            <div className="bg-[#080808] border border-[#1E1E1E] rounded-lg p-3.5 space-y-1">
              <div className="text-[#FFD400] font-medium">Meilleur Scénario</div>
              <p className="text-white leading-relaxed">
                {auditReport.bestScenarioAdvice}
              </p>
            </div>
          </div>

          {auditReport.recommendations.length > 0 && (
            <ul className="space-y-1.5 text-xs text-[#D4D4D4] list-disc list-inside pt-1">
              {auditReport.recommendations.map((rec, i) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 5. Drawdown Simulation Table */}
      <section className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E1E1E] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              5. Calcul du Drawdown & Impact des Pertes Consécutives
            </h2>
            <p className="text-xs text-[#858585] mt-0.5">
              Visualisez l’asymétrie mathématique : plus un drawdown est profond, plus le gain nécessaire pour récupérer explose.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setCompoundLosses(true)}
              className={`px-3 py-1.5 rounded-lg border ${
                compoundLosses
                  ? 'bg-[#FFD400] text-[#080808] border-[#FFD400] font-semibold'
                  : 'bg-[#080808] text-[#858585] border-[#262626]'
              }`}
            >
              Risque composé
            </button>
            <button
              type="button"
              onClick={() => setCompoundLosses(false)}
              className={`px-3 py-1.5 rounded-lg border ${
                !compoundLosses
                  ? 'bg-[#FFD400] text-[#080808] border-[#FFD400] font-semibold'
                  : 'bg-[#080808] text-[#858585] border-[#262626]'
              }`}
            >
              Montant fixe
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E1E1E] text-[#858585]">
                <th className="py-2.5 pr-4">Pertes consécutives</th>
                <th className="py-2.5 px-4 text-right">Capital restant</th>
                <th className="py-2.5 px-4 text-right">Drawdown total</th>
                <th className="py-2.5 pl-4 text-right">Gain requis pour récupérer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#181818] font-mono tabular-nums">
              {drawdownRows.map((row) => (
                <tr key={row.losses} className="hover:bg-[#151515]">
                  <td className="py-2.5 pr-4 font-sans text-white font-medium">
                    {row.losses} {row.losses === 1 ? 'perte' : 'pertes'} d'affilée (-{riskPercent}%/trade)
                  </td>
                  <td className="py-2.5 px-4 text-right text-white">
                    {formatCurrencyUsd(row.remainingCapital)}
                  </td>
                  <td className="py-2.5 px-4 text-right text-red-400 font-semibold">
                    -{row.drawdownPct.toFixed(2)}%
                  </td>
                  <td
                    className={`py-2.5 pl-4 text-right font-semibold ${
                      row.recoveryNeededPct >= 30
                        ? 'text-red-400'
                        : row.recoveryNeededPct >= 15
                          ? 'text-[#FFD400]'
                          : 'text-emerald-400'
                    }`}
                  >
                    +{row.recoveryNeededPct.toFixed(2)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {demoPositions.filter((p) => p.status === 'OPEN').length > 0 && (
          <div className="text-xs text-[#858585] pt-1">
            Compte Démo MT5 actif :{' '}
            <span className="text-white font-mono">
              {demoPositions.filter((p) => p.status === 'OPEN').length} position(s) ouverte(s)
            </span>{' '}
            sur un solde espèces de{' '}
            <span className="text-white font-mono">
              {formatCurrencyUsd(demoCashBalance)}
            </span>
            .
          </div>
        )}
      </section>

      {/* 6. Multi-Scenario Comparison */}
      <section className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E1E1E] pb-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#FFD400]" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                6. Comparaison de Plusieurs Scénarios
              </h2>
              <p className="text-xs text-[#858585]">
                Comparez instantanément les profils de risque ou épinglez votre configuration pour la comparer
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={customScenarioName}
              onChange={(e) => setCustomScenarioName(e.target.value)}
              placeholder="Nom du scénario..."
              className="bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-1.5 text-xs text-white placeholder-[#858585] outline-none w-40 sm:w-48"
            />
            <button
              type="button"
              onClick={handleSaveScenario}
              className="px-3 py-1.5 bg-[#080808] border border-[#FFD400]/60 hover:bg-[#FFD400] hover:text-[#080808] text-[#FFD400] text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E1E1E] text-[#858585]">
                <th className="py-2.5 pr-3">Scénario</th>
                <th className="py-2.5 px-3 text-right">Risque</th>
                <th className="py-2.5 px-3 text-right">Lots MT5</th>
                <th className="py-2.5 px-3 text-right">Marge req.</th>
                <th className="py-2.5 px-3 text-right">Frais est.</th>
                <th className="py-2.5 px-3 text-right">R:R Net</th>
                <th className="py-2.5 px-3 text-right">Gain Net</th>
                <th className="py-2.5 px-3 text-right">DD 5 pertes</th>
                <th className="py-2.5 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#181818] font-mono tabular-nums">
              {comparedScenarios.map(({ config, calc }, idx) => {
                const isCustom = config.id.startsWith('custom_');
                return (
                  <tr
                    key={config.id}
                    className={`hover:bg-[#151515] ${
                      idx === 0 ? 'bg-[#141414]' : ''
                    }`}
                  >
                    <td className="py-3 pr-3 font-sans font-semibold text-white">
                      {config.name}
                    </td>
                    <td className="py-3 px-3 text-right text-[#FFD400]">
                      {config.riskPercent}% ({formatCurrencyUsd(calc.riskBudgetUsd)})
                    </td>
                    <td className="py-3 px-3 text-right text-white">
                      {calc.mt5Lots.toFixed(2)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right ${
                        calc.marginOverflow ? 'text-red-400' : 'text-white'
                      }`}
                    >
                      {formatCurrencyUsd(calc.marginRequiredUsd)}
                    </td>
                    <td className="py-3 px-3 text-right text-[#858585]">
                      {formatCurrencyUsd(calc.totalFeesUsd)}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-semibold ${
                        calc.netRiskReward >= 1.8
                          ? 'text-emerald-400'
                          : 'text-[#FFD400]'
                      }`}
                    >
                      1:{calc.netRiskReward.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right text-emerald-400">
                      +{formatCurrencyUsd(calc.netProfitUsd)}
                    </td>
                    <td className="py-3 px-3 text-right text-red-400">
                      -{calc.drawdown5Pct.toFixed(2)}%
                    </td>
                    <td className="py-3 pl-3 text-right font-sans">
                      {isCustom ? (
                        <button
                          type="button"
                          aria-label="Supprimer le scénario"
                          onClick={() =>
                            setCustomScenarios((prev) =>
                              prev.filter((c) => c.id !== config.id)
                            )
                          }
                          className="text-[#858585] hover:text-red-400 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRiskPercent(config.riskPercent)}
                          className="text-[11px] text-[#FFD400] hover:underline"
                        >
                          Appliquer
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
