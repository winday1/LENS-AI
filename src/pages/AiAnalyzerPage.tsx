import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  Circle,
  Loader2,
  MessageSquare,
  Send,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import {
  AiAnalysisResult,
  ChartDataResponse,
  DeepAnalysisStepId,
  DeepAnalysisStepStatus,
  DeepReportCard,
} from '../types/market.ts';
import {
  TIMEFRAMES,
  formatDateTime,
  formatPrice,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

interface PipelineStepState {
  id: DeepAnalysisStepId;
  label: string;
  subtitle: string;
  status: DeepAnalysisStepStatus;
  detail: string;
}

const INITIAL_PIPELINE_STEPS: PipelineStepState[] = [
  {
    id: 'market_scan',
    label: 'Market Scan',
    subtitle: 'Collecte des données du marché',
    status: 'pending',
    detail: 'En attente de lancement',
  },
  {
    id: 'technical_analysis',
    label: 'Technical Analysis',
    subtitle: 'Analyse RSI, MACD, EMA, volume',
    status: 'pending',
    detail: 'En attente',
  },
  {
    id: 'pattern_detection',
    label: 'Pattern Detection',
    subtitle: 'Recherche des configurations graphiques',
    status: 'pending',
    detail: 'En attente',
  },
  {
    id: 'multi_timeframe',
    label: 'Multi-Timeframe Analysis',
    subtitle: 'Comparaison des unités de temps',
    status: 'pending',
    detail: 'En attente',
  },
  {
    id: 'ai_reasoning',
    label: 'AI Reasoning',
    subtitle: 'Interprétation par Groq',
    status: 'pending',
    detail: 'En attente',
  },
  {
    id: 'final_report',
    label: 'Final Intelligence Report',
    subtitle: 'Génération du rapport final',
    status: 'pending',
    detail: 'En attente',
  },
];

const ASK_LENS_SUGGESTIONS = [
  'Pourquoi le marché est-il considéré comme baissier ?',
  'Explique-moi le RSI actuel.',
  'Quels éléments contredisent ton analyse ?',
  'Compare le graphique en 15 minutes et en 4 heures.',
  "Qu'est-ce qui pourrait invalider ce scénario ?",
];

function getStatusLabel(status: DeepAnalysisStepStatus): string {
  switch (status) {
    case 'running':
      return 'En cours';
    case 'completed':
      return 'Terminée';
    case 'error':
      return 'Erreur';
    case 'pending':
    default:
      return 'En attente';
  }
}

function buildFallbackCards(
  analysis: AiAnalysisResult,
  decimals: number
): DeepReportCard[] {
  const ind = analysis.indicators;
  const res1 = ind.resistanceLevels[0];
  const sup1 = ind.supportLevels[0];

  return [
    {
      id: 'market_overview',
      title: 'Market Overview',
      badge: `${analysis.symbol} · ${formatPrice(analysis.priceAtAnalysis, decimals)}`,
      tone: 'neutral',
      summary: `Analyse de ${analysis.symbol} en ${analysis.timeframe} au prix de ${formatPrice(analysis.priceAtAnalysis, decimals)}.`,
      details: [
        `Actif : ${analysis.symbol} (${analysis.providerSymbol})`,
        `Fournisseur : ${getProviderLabel(analysis.provider)}`,
        `Horodatage : ${formatDateTime(analysis.dataTimestamp)}`,
      ],
    },
    {
      id: 'market_structure',
      title: 'Market Structure',
      badge:
        ind.ema20 && ind.ema50
          ? ind.ema20 > ind.ema50
            ? 'Haussière'
            : 'Baissière'
          : 'Mixte',
      tone:
        ind.ema20 && ind.ema50
          ? ind.ema20 > ind.ema50
            ? 'positive'
            : 'negative'
          : 'neutral',
      summary: `EMA20 à ${formatPrice(ind.ema20, decimals)} · EMA50 à ${formatPrice(ind.ema50, decimals)}.`,
      details: [
        `EMA 20 : ${formatPrice(ind.ema20, decimals)}`,
        `EMA 50 : ${formatPrice(ind.ema50, decimals)}`,
        `SMA 200 : ${formatPrice(ind.sma200, decimals)}`,
      ],
    },
    {
      id: 'trend_direction',
      title: 'Trend Direction',
      badge: ind.trend,
      tone:
        ind.trend === 'BULLISH'
          ? 'positive'
          : ind.trend === 'BEARISH'
            ? 'negative'
            : 'warning',
      summary: `Tendance principale ${ind.trend} avec biais ${analysis.marketBias}.`,
      details: [
        `Tendance technique (${analysis.timeframe}) : ${ind.trend}`,
        'Lancez Deep Analysis pour comparer simultanément 15m, 1h, 4h et 1D.',
      ],
    },
    {
      id: 'technical_indicators',
      title: 'Technical Indicators',
      badge: `RSI ${ind.rsi14 !== null ? ind.rsi14.toFixed(1) : '—'}`,
      tone: 'neutral',
      summary: `RSI(14) à ${ind.rsi14 !== null ? ind.rsi14.toFixed(2) : '—'} · MACD Hist ${ind.macd ? ind.macd.histogram.toFixed(4) : '—'}.`,
      details: [
        `RSI (14) : ${ind.rsi14 !== null ? ind.rsi14.toFixed(2) : '—'}`,
        `MACD : ${ind.macd ? `${ind.macd.macd.toFixed(4)} / Signal ${ind.macd.signal.toFixed(4)}` : '—'}`,
        `Bandes Bollinger : ${ind.bollinger ? `${formatPrice(ind.bollinger.lower, decimals)} – ${formatPrice(ind.bollinger.upper, decimals)}` : '—'}`,
      ],
    },
    {
      id: 'pattern_recognition',
      title: 'Pattern Recognition',
      badge: `${ind.detectedPatterns.length} détectée(s)`,
      tone: ind.detectedPatterns.length > 0 ? 'warning' : 'neutral',
      summary: ind.detectedPatterns[0] ?? analysis.setupDetected,
      details:
        ind.detectedPatterns.length > 0
          ? ind.detectedPatterns
          : [`Configuration identifiée : ${analysis.setupDetected}`],
    },
    {
      id: 'support_resistance',
      title: 'Support & Resistance',
      badge: `S ${formatPrice(sup1, decimals)} · R ${formatPrice(res1, decimals)}`,
      tone: 'neutral',
      summary: `Supports : ${ind.supportLevels.length ? ind.supportLevels.map((s) => formatPrice(s, decimals)).join(' / ') : '—'} · Résistances : ${ind.resistanceLevels.length ? ind.resistanceLevels.map((r) => formatPrice(r, decimals)).join(' / ') : '—'}.`,
      details: [
        `Résistances : ${ind.resistanceLevels.length ? ind.resistanceLevels.map((r) => formatPrice(r, decimals)).join(' · ') : '—'}`,
        `Supports : ${ind.supportLevels.length ? ind.supportLevels.map((s) => formatPrice(s, decimals)).join(' · ') : '—'}`,
      ],
    },
    {
      id: 'volatility_analysis',
      title: 'Volatility Analysis',
      badge: ind.volatilityPct !== null ? `${ind.volatilityPct.toFixed(2)}%` : '—',
      tone: (ind.volatilityPct ?? 0) >= 1.5 ? 'warning' : 'neutral',
      summary: `ATR(14) : ${formatPrice(ind.atr14, decimals)} (${ind.volatilityPct !== null ? `${ind.volatilityPct.toFixed(2)}%` : '—'}).`,
      details: [
        `ATR (14) : ${formatPrice(ind.atr14, decimals)}`,
        `Volatilité relative : ${ind.volatilityPct !== null ? `${ind.volatilityPct.toFixed(2)}%` : '—'}`,
      ],
    },
    {
      id: 'bullish_scenario',
      title: 'Bullish Scenario',
      badge: res1 ? `> ${formatPrice(res1, decimals)}` : 'Haussier',
      tone: 'positive',
      summary: `Franchissement confirmé au-dessus de ${res1 ? formatPrice(res1, decimals) : analysis.entryZone}.`,
      details: [
        `Déclencheur : Clôture au-dessus de ${res1 ? formatPrice(res1, decimals) : analysis.entryZone}`,
        `Objectif estimé : ${analysis.signal === 'BUY' ? analysis.takeProfit : 'Prochaine résistance pivot'}`,
      ],
    },
    {
      id: 'bearish_scenario',
      title: 'Bearish Scenario',
      badge: sup1 ? `< ${formatPrice(sup1, decimals)}` : 'Baissier',
      tone: 'negative',
      summary: `Cassure confirmée sous ${sup1 ? formatPrice(sup1, decimals) : analysis.stopLoss}.`,
      details: [
        `Déclencheur : Clôture sous ${sup1 ? formatPrice(sup1, decimals) : analysis.stopLoss}`,
        `Objectif estimé : ${analysis.signal === 'SELL' ? analysis.takeProfit : 'Prochain support pivot'}`,
      ],
    },
    {
      id: 'neutral_scenario',
      title: 'Neutral Scenario',
      badge: 'Consolidation',
      tone: 'warning',
      summary: `Évolution latérale entre ${formatPrice(sup1, decimals)} et ${formatPrice(res1, decimals)} en attente d’impulsion.`,
      details: [
        `Zone de range : ${formatPrice(sup1, decimals)} – ${formatPrice(res1, decimals)}`,
      ],
    },
    {
      id: 'ai_conclusion',
      title: 'AI Conclusion',
      badge: `${analysis.signal} (${analysis.confidence}%)`,
      tone:
        analysis.signal === 'BUY'
          ? 'positive'
          : analysis.signal === 'SELL'
            ? 'negative'
            : 'warning',
      summary: analysis.summary,
      details: [
        ...analysis.keyFactors,
        `Invalidation : ${analysis.invalidation}`,
      ],
    },
    {
      id: 'data_reliability',
      title: 'Data Reliability',
      badge: getProviderLabel(analysis.provider),
      tone: 'positive',
      summary: `Source vérifiée : ${getProviderLabel(analysis.provider)} (${analysis.providerSymbol}).`,
      details: [
        `Données horodatées : ${formatDateTime(analysis.dataTimestamp)}`,
      ],
    },
  ];
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

export const AiAnalyzerPage: React.FC = () => {
  const {
    assets,
    selectedAssetId,
    setSelectedAssetId,
    selectedTimeframe,
    setSelectedTimeframe,
    focusedAnalysisId,
    setFocusedAnalysisId,
    analyses,
    runDeepAnalysis,
    askLens,
    setActivePage,
  } = useLens();

  const [snapshotData, setSnapshotData] = useState<ChartDataResponse | null>(
    null
  );
  const [loadingChart, setLoadingChart] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<AiAnalysisResult | null>(
    null
  );

  // Deep Analysis 6-step pipeline state
  const [pipelineVisible, setPipelineVisible] = useState(false);
  const [steps, setSteps] = useState<PipelineStepState[]>(
    INITIAL_PIPELINE_STEPS
  );

  // Interactive 12-card report expand state
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({
    ai_conclusion: true,
    trend_direction: true,
  });

  // Ask LENS conversational state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [questionInput, setQuestionInput] = useState('');
  const [askingLens, setAskingLens] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoadingChart(true);
      try {
        const res = await fetch(
          `/api/markets/chart?asset=${encodeURIComponent(
            selectedAssetId
          )}&timeframe=${encodeURIComponent(selectedTimeframe)}`
        );
        if (res.ok && !cancelled) {
          setSnapshotData((await res.json()) as ChartDataResponse);
        }
      } finally {
        if (!cancelled) setLoadingChart(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [selectedAssetId, selectedTimeframe]);

  const focusedAnalysis = focusedAnalysisId
    ? analyses.find((a) => a.id === focusedAnalysisId)
    : undefined;

  const displayedAnalysis =
    focusedAnalysis && focusedAnalysis.assetId === selectedAssetId
      ? focusedAnalysis
      : latestResult &&
          latestResult.assetId === selectedAssetId &&
          latestResult.timeframe === selectedTimeframe
        ? latestResult
        : analyses.find(
            (a) =>
              a.assetId === selectedAssetId && a.timeframe === selectedTimeframe
          ) ?? analyses[0] ?? null;

  // Reset Ask LENS thread cleanly when active analysis switches
  useEffect(() => {
    setChatMessages([]);
    setQuestionInput('');
  }, [displayedAnalysis?.id]);

  useEffect(() => {
    if (chatMessages.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [chatMessages.length, askingLens]);

  const selectedAsset = assets.find((a) => a.id === selectedAssetId);
  const decimals = selectedAsset?.decimals ?? 2;
  const ind = snapshotData?.indicators;

  const reportCards = useMemo(() => {
    if (!displayedAnalysis) return [];
    if (
      displayedAnalysis.deepReport?.cards &&
      displayedAnalysis.deepReport.cards.length > 0
    ) {
      return displayedAnalysis.deepReport.cards;
    }
    return buildFallbackCards(displayedAnalysis, decimals);
  }, [displayedAnalysis, decimals]);

  const completedStepsCount = useMemo(
    () => steps.filter((s) => s.status === 'completed').length,
    [steps]
  );

  const handleDeepAnalyze = async () => {
    setAnalyzing(true);
    setPipelineVisible(true);
    setError(null);
    setSteps(INITIAL_PIPELINE_STEPS.map((s) => ({ ...s })));

    try {
      const result = await runDeepAnalysis(
        selectedAssetId,
        selectedTimeframe,
        (stepId, status, detail) => {
          setSteps((prev) =>
            prev.map((step) =>
              step.id === stepId
                ? {
                    ...step,
                    status,
                    detail: detail || step.detail,
                  }
                : step
            )
          );
        }
      );
      setFocusedAnalysisId(null);
      setLatestResult(result);
      setExpandedCards({
        ai_conclusion: true,
        trend_direction: true,
        bullish_scenario: true,
        bearish_scenario: true,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Erreur lors de l'analyse IA.";
      setError(msg);
      setSteps((prev) =>
        prev.map((s) =>
          s.status === 'running'
            ? { ...s, status: 'error', detail: msg }
            : s
        )
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleCard = (id: string) => {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAllCards = (open: boolean) => {
    const next: Record<string, boolean> = {};
    for (const c of reportCards) next[c.id] = open;
    setExpandedCards(next);
  };

  const handleAskLens = async (text: string) => {
    const clean = text.trim();
    if (!clean || !displayedAnalysis || askingLens) return;

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      content: clean,
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setQuestionInput('');
    setAskingLens(true);

    try {
      const answer = await askLens({
        question: clean,
        history: nextHistory.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        analysis: displayedAnalysis,
      });
      setChatMessages((prev) => [
        ...prev,
        {
          id: `ast_${Date.now()}`,
          role: 'assistant',
          content: answer,
        },
      ]);
    } catch (err) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content:
            err instanceof Error
              ? err.message
              : 'Impossible de générer la réponse Ask LENS.',
        },
      ]);
    } finally {
      setAskingLens(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white">
            AI Analyzer · Deep Analysis
          </h1>
          <p className="text-xs text-[#858585] mt-1">
            Analyse multi-étapes en direct sur bougies OHLCV réelles, rapport
            interactif en 12 sections et assistant conversationnel Ask LENS
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedAssetId}
            onChange={(e) => setSelectedAssetId(e.target.value)}
            className="bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-sm text-white outline-none min-h-[40px]"
          >
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.symbol} · {getProviderLabel(a.provider)}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-1 bg-[#080808] p-1 rounded-lg border border-[#242424]">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setSelectedTimeframe(tf)}
                className={`px-2.5 py-1.5 rounded text-xs font-mono transition-colors ${
                  selectedTimeframe === tf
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
            disabled={analyzing || loadingChart || !snapshotData?.candles.length}
            onClick={() => void handleDeepAnalyze()}
            className="px-5 py-2.5 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-50 text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-2 transition-colors min-h-[40px] whitespace-nowrap"
          >
            <BrainCircuit
              className={`w-4 h-4 ${analyzing ? 'animate-pulse' : ''}`}
            />
            <span>
              {analyzing ? 'Deep Analysis en cours...' : 'Lancer Deep Analysis'}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200 flex items-center gap-3">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {/* MODE DEEP ANALYSIS — 6 Animated Stages */}
      <AnimatePresence>
        {pipelineVisible && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="bg-[#111111] border border-[#262626] rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Pipeline Deep Analysis · {selectedAssetId} ({selectedTimeframe})
                </h2>
                <p className="text-xs text-[#858585]">
                  Exécution séquentielle vérifiée sur flux de données en direct
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                <span className="text-[#FFD400]">
                  {completedStepsCount} / {steps.length} étapes
                </span>
                {!analyzing && (
                  <button
                    type="button"
                    onClick={() => setPipelineVisible(false)}
                    className="text-[#858585] hover:text-white"
                  >
                    Masquer
                  </button>
                )}
              </div>
            </div>

            {/* Smooth Progress Bar */}
            <div className="h-1.5 w-full bg-[#080808] rounded-full overflow-hidden border border-[#1E1E1E]">
              <motion.div
                className="h-full bg-[#FFD400]"
                initial={{ width: '0%' }}
                animate={{
                  width: `${Math.round(
                    ((completedStepsCount +
                      (steps.some((s) => s.status === 'running') ? 0.5 : 0)) /
                      steps.length) *
                      100
                  )}%`,
                }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {steps.map((step, index) => {
                const isRunning = step.status === 'running';
                const isDone = step.status === 'completed';
                const isErr = step.status === 'error';

                return (
                  <motion.div
                    key={step.id}
                    initial={{ opacity: 0.7 }}
                    animate={{
                      opacity: step.status === 'pending' ? 0.65 : 1,
                      scale: isRunning ? 1.01 : 1,
                    }}
                    transition={{ duration: 0.2 }}
                    className={`p-3.5 rounded-lg border transition-colors ${
                      isRunning
                        ? 'bg-[#17150A] border-[#FFD400]'
                        : isDone
                          ? 'bg-[#080808] border-emerald-500/40'
                          : isErr
                            ? 'bg-red-950/30 border-red-500/60'
                            : 'bg-[#080808] border-[#1D1D1D]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {isRunning ? (
                          <Loader2 className="w-4 h-4 text-[#FFD400] animate-spin shrink-0" />
                        ) : isDone ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : isErr ? (
                          <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-[#4A4A4A] shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-white truncate">
                          0{index + 1}. {step.label}
                        </span>
                      </div>

                      <span
                        className={`text-[11px] font-mono shrink-0 ${
                          isRunning
                            ? 'text-[#FFD400]'
                            : isDone
                              ? 'text-emerald-400'
                              : isErr
                                ? 'text-red-400'
                                : 'text-[#858585]'
                        }`}
                      >
                        {getStatusLabel(step.status)}
                      </span>
                    </div>

                    <div className="mt-1.5 text-[11px] text-[#858585]">
                      {step.subtitle}
                    </div>
                    <div className="mt-1 text-[11px] font-mono text-white/90 truncate">
                      {step.detail}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Split: Live Technical Snapshot + Main AI Decision Verdict */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Real Technical Indicators Snapshot */}
        <div className="xl:col-span-5 bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#1E1E1E]">
            <div>
              <h2 className="text-base font-semibold text-white">
                Données & Indicateurs synchronisés
              </h2>
              <div className="text-xs text-[#858585] mt-0.5">
                {selectedAsset
                  ? `${getProviderLabel(selectedAsset.provider)} (${selectedAsset.providerSymbol})`
                  : ''}{' '}
                ·{' '}
                <span
                  className={getStatusColorClass(
                    snapshotData?.status ?? 'DATA UNAVAILABLE'
                  )}
                >
                  {snapshotData?.status ?? 'DATA UNAVAILABLE'}
                </span>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#858585]">
              {snapshotData?.candles.length ?? 0} bougies
            </span>
          </div>

          {loadingChart ? (
            <div className="py-10 text-center text-xs text-[#858585]">
              Calcul des indicateurs techniques...
            </div>
          ) : !snapshotData || snapshotData.candles.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <div className="text-sm font-semibold text-white">
                {snapshotData?.status ?? 'DATA UNAVAILABLE'}
              </div>
              <p className="text-xs text-[#858585]">
                {snapshotData?.errorReason ??
                  'Impossible de récupérer les bougies réelles pour cet actif.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                <div className="p-3 bg-[#080808] rounded-lg border border-[#1B1B1B]">
                  <div className="text-[#858585]">RSI (14)</div>
                  <div className="text-sm font-semibold text-white mt-1">
                    {ind?.rsi14 !== null && ind?.rsi14 !== undefined
                      ? ind.rsi14.toFixed(2)
                      : '—'}
                  </div>
                </div>
                <div className="p-3 bg-[#080808] rounded-lg border border-[#1B1B1B]">
                  <div className="text-[#858585]">Tendance EMA/MACD</div>
                  <div className="text-sm font-semibold text-[#FFD400] mt-1">
                    {ind?.trend ?? 'NEUTRAL'}
                  </div>
                </div>
                <div className="p-3 bg-[#080808] rounded-lg border border-[#1B1B1B]">
                  <div className="text-[#858585]">EMA 20 / EMA 50</div>
                  <div className="text-xs font-semibold text-white mt-1">
                    {formatPrice(ind?.ema20, decimals)} /{' '}
                    {formatPrice(ind?.ema50, decimals)}
                  </div>
                </div>
                <div className="p-3 bg-[#080808] rounded-lg border border-[#1B1B1B]">
                  <div className="text-[#858585]">Volatilité ATR (14)</div>
                  <div className="text-xs font-semibold text-white mt-1">
                    {ind?.volatilityPct !== null &&
                    ind?.volatilityPct !== undefined
                      ? `${ind.volatilityPct.toFixed(2)}%`
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="border-t border-[#1E1E1E] pt-3 space-y-2 text-xs">
                <div className="text-[#858585] font-medium">
                  Niveaux détectés (Pivots)
                </div>
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-[#858585]">Résistances</span>
                  <span className="text-red-400">
                    {ind?.resistanceLevels.length
                      ? ind.resistanceLevels
                          .map((r) => formatPrice(r, decimals))
                          .join(' · ')
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-[#858585]">Supports</span>
                  <span className="text-emerald-400">
                    {ind?.supportLevels.length
                      ? ind.supportLevels
                          .map((s) => formatPrice(s, decimals))
                          .join(' · ')
                      : '—'}
                  </span>
                </div>
              </div>

              <div className="border-t border-[#1E1E1E] pt-3 space-y-2 text-xs">
                <div className="text-[#858585] font-medium">
                  Configurations techniques brutes
                </div>
                {ind?.detectedPatterns.length ? (
                  <ul className="space-y-1 text-white">
                    {ind.detectedPatterns.map((p) => (
                      <li key={p}>· {p}</li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-[#858585]">
                    Aucun croisement ou compression extrême détecté sur la
                    dernière bougie.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: LENS AI Decision Summary */}
        <div className="xl:col-span-7 bg-[#111111] border border-[#1F1F1F] rounded-lg p-5">
          {!displayedAnalysis ? (
            <div className="py-16 text-center space-y-3">
              <BrainCircuit className="w-8 h-8 text-[#FFD400] mx-auto" />
              <h2 className="text-base font-semibold text-white">
                Prêt pour Deep Analysis LENS AI
              </h2>
              <p className="text-xs text-[#858585] max-w-md mx-auto leading-relaxed">
                Cliquez sur « Lancer Deep Analysis » pour exécuter les 6 étapes
                d’analyse technique, comparer les unités de temps et générer le
                rapport interactif complet pour {selectedAssetId} (
                {selectedTimeframe}).
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#1E1E1E]">
                <div>
                  <div className="text-xs text-[#858585]">
                    {displayedAnalysis.symbol} · {displayedAnalysis.timeframe} ·{' '}
                    {getProviderLabel(displayedAnalysis.provider)} · MAJ{' '}
                    {formatDateTime(displayedAnalysis.dataTimestamp)}
                  </div>
                  <h2 className="text-lg font-bold text-white mt-1">
                    {displayedAnalysis.setupDetected}
                  </h2>
                </div>

                <div className="text-right font-mono">
                  <div
                    className={`text-xl font-bold ${
                      displayedAnalysis.signal === 'BUY'
                        ? 'text-emerald-400'
                        : displayedAnalysis.signal === 'SELL'
                          ? 'text-red-400'
                          : 'text-[#FFD400]'
                    }`}
                  >
                    {displayedAnalysis.signal}
                  </div>
                  <div className="text-xs text-[#858585] tabular-nums">
                    Confiance {displayedAnalysis.confidence}% · Biais{' '}
                    {displayedAnalysis.marketBias}
                  </div>
                </div>
              </div>

              {/* Execution Levels */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums text-xs">
                <div className="p-3 bg-[#080808] rounded-lg border border-[#1B1B1B]">
                  <div className="text-[#858585]">Zone d’entrée</div>
                  <div className="text-sm font-semibold text-white mt-1">
                    {displayedAnalysis.entryZone}
                  </div>
                </div>
                <div className="p-3 bg-[#080808] rounded-lg border border-[#1B1B1B]">
                  <div className="text-[#858585]">Stop Loss</div>
                  <div className="text-sm font-semibold text-red-400 mt-1">
                    {displayedAnalysis.stopLoss}
                  </div>
                </div>
                <div className="p-3 bg-[#080808] rounded-lg border border-[#1B1B1B]">
                  <div className="text-[#858585]">Take Profit</div>
                  <div className="text-sm font-semibold text-emerald-400 mt-1">
                    {displayedAnalysis.takeProfit}
                  </div>
                </div>
                <div className="p-3 bg-[#080808] rounded-lg border border-[#1B1B1B]">
                  <div className="text-[#858585]">Ratio R:R</div>
                  <div className="text-sm font-semibold text-[#FFD400] mt-1">
                    {displayedAnalysis.riskReward}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-[#858585]">
                  Synthèse décisionnelle
                </div>
                <p className="text-sm text-white leading-relaxed">
                  {displayedAnalysis.summary}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#1E1E1E] text-xs">
                <div>
                  <div className="text-[#858585] font-medium mb-2">
                    Facteurs techniques observés
                  </div>
                  <ul className="space-y-1.5 text-white">
                    {displayedAnalysis.keyFactors.map((f, i) => (
                      <li key={i}>· {f}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <div className="text-[#858585] font-medium mb-2">
                    Condition d’invalidation
                  </div>
                  <p className="text-white leading-relaxed">
                    {displayedAnalysis.invalidation}
                  </p>
                </div>
              </div>

              {displayedAnalysis.signal !== 'NO TRADE' && (
                <div className="pt-3 border-t border-[#1E1E1E] flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAssetId(displayedAnalysis.assetId);
                      setActivePage('demo-trading');
                    }}
                    className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-2"
                  >
                    <Wallet className="w-4 h-4" />
                    <span>Tester en Demo Trading</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* INTERACTIVE 12-CARD INTELLIGENCE REPORT */}
      {displayedAnalysis && reportCards.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                Rapport d’analyse interactif ({reportCards.length} modules)
              </h2>
              <p className="text-xs text-[#858585]">
                Développez chaque carte pour consulter les métriques, seuils et
                scénarios détaillés pour {displayedAnalysis.symbol}
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => expandAllCards(true)}
                className="px-3 py-1.5 rounded-lg bg-[#111111] border border-[#242424] hover:border-[#FFD400] text-white"
              >
                Tout développer
              </button>
              <button
                type="button"
                onClick={() => expandAllCards(false)}
                className="px-3 py-1.5 rounded-lg bg-[#111111] border border-[#242424] hover:border-[#FFD400] text-[#858585] hover:text-white"
              >
                Tout réduire
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
            {reportCards.map((card) => {
              const isOpen = Boolean(expandedCards[card.id]);
              const badgeColor =
                card.tone === 'positive'
                  ? 'text-emerald-400'
                  : card.tone === 'negative'
                    ? 'text-red-400'
                    : card.tone === 'warning'
                      ? 'text-[#FFD400]'
                      : 'text-white';

              return (
                <div
                  key={card.id}
                  className={`bg-[#111111] border rounded-lg transition-colors ${
                    isOpen ? 'border-[#FFD400]/50' : 'border-[#1F1F1F]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleCard(card.id)}
                    aria-expanded={isOpen}
                    className="w-full p-4 text-left flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">
                          {card.title}
                        </span>
                        <span className="text-[#858585]">·</span>
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${badgeColor}`}
                        >
                          {card.badge}
                        </span>
                      </div>
                      <p className="text-xs text-[#858585] leading-relaxed">
                        {card.summary}
                      </p>
                    </div>

                    <ChevronDown
                      className={`w-4 h-4 text-[#858585] shrink-0 mt-0.5 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#FFD400]' : ''
                      }`}
                    />
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2, ease: 'easeOut' }}
                        className="overflow-hidden"
                      >
                        <div className="px-4 pb-4 pt-3 border-t border-[#1C1C1C] space-y-1.5">
                          {card.details.map((line, i) => (
                            <div
                              key={i}
                              className="text-xs text-white/90 leading-relaxed flex items-start gap-2"
                            >
                              <span className="text-[#FFD400] shrink-0">·</span>
                              <span>{line}</span>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* MODE ASK LENS — Grounded Conversational Assistant */}
      {displayedAnalysis && (
        <section className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1E1E1E]">
            <div className="flex items-center gap-2.5">
              <MessageSquare className="w-4 h-4 text-[#FFD400]" />
              <div>
                <h2 className="text-base font-semibold text-white">
                  Ask LENS · Assistant analytique
                </h2>
                <p className="text-xs text-[#858585]">
                  Posez une question sur cette analyse de{' '}
                  {displayedAnalysis.symbol} ({displayedAnalysis.timeframe}) —
                  réponses basées uniquement sur les données réelles affichées
                </p>
              </div>
            </div>
          </div>

          {/* Suggested Prompts */}
          <div className="flex flex-wrap gap-2">
            {ASK_LENS_SUGGESTIONS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={askingLens}
                onClick={() => void handleAskLens(prompt)}
                className="px-3 py-1.5 rounded-lg bg-[#080808] border border-[#242424] hover:border-[#FFD400] text-xs text-white/90 hover:text-[#FFD400] transition-colors text-left"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Conversation Thread */}
          {chatMessages.length > 0 && (
            <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
              {chatMessages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-lg text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#17150A] border border-[#FFD400]/40 text-white ml-4 sm:ml-12'
                      : 'bg-[#080808] border border-[#1E1E1E] text-white/95 mr-4 sm:mr-12'
                  }`}
                >
                  <div className="text-[11px] font-semibold mb-1 text-[#FFD400]">
                    {m.role === 'user' ? 'Vous' : 'LENS AI'}
                  </div>
                  <p className="whitespace-pre-line">{m.content}</p>
                </div>
              ))}
              {askingLens && (
                <div className="p-3.5 rounded-lg bg-[#080808] border border-[#1E1E1E] text-xs text-[#858585] flex items-center gap-2 mr-12">
                  <Loader2 className="w-3.5 h-3.5 text-[#FFD400] animate-spin" />
                  <span>Analyse des données réelles en cours...</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
          )}

          {/* Question Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskLens(questionInput);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              disabled={askingLens}
              placeholder={`Interrogez LENS AI sur ${displayedAnalysis.symbol} (RSI, tendance, niveaux, scénarios...)`}
              className="flex-1 bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3.5 py-2.5 text-xs text-white placeholder-[#858585] outline-none"
            />
            <button
              type="submit"
              disabled={askingLens || !questionInput.trim()}
              className="px-4 py-2.5 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-50 text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Demander</span>
            </button>
          </form>
        </section>
      )}
    </div>
  );
};
