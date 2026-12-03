import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  BrainCircuit,
  Check,
  Edit3,
  FileText,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import {
  JournalEntry,
  JournalEntryCategory,
  WeeklyJournalReport,
} from '../types/market.ts';
import { formatCurrencyUsd, formatDateTime } from '../utils/format.ts';

const CATEGORIES: JournalEntryCategory[] = [
  'ANALYSE',
  'SCÉNARIO',
  'SIMULATION',
  'ERREUR',
  'PERFORMANCE',
];

const ERROR_PRESETS = [
  '',
  'Entrée prématurée (FOMO)',
  'Stop Loss trop serré',
  'Sur-levier / Taille excessive',
  'Sortie anticipée',
  'Non-respect du plan initial',
  'Revenge Trading',
  'Contre-tendance non validée',
];

export const AiTradingJournalPage: React.FC = () => {
  const { assets, selectedAssetId, analyses, demoPositions } = useLens();

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [reports, setReports] = useState<WeeklyJournalReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [generatingReport, setGeneratingReport] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [filterCat, setFilterCat] = useState<'ALL' | JournalEntryCategory>('ALL');

  // Form state
  const [category, setCategory] = useState<JournalEntryCategory>('SCÉNARIO');
  const [assetId, setAssetId] = useState<string>(selectedAssetId || 'BTC/USD');
  const [title, setTitle] = useState<string>('');
  const [side, setSide] = useState<'LONG' | 'SHORT' | ''>('LONG');
  const [entryPrice, setEntryPrice] = useState<string>('');
  const [stopLoss, setStopLoss] = useState<string>('');
  const [takeProfit, setTakeProfit] = useState<string>('');
  const [outcomeStatus, setOutcomeStatus] =
    useState<JournalEntry['outcomeStatus']>('NEUTRE');
  const [outcomePnl, setOutcomePnl] = useState<string>('');
  const [errorTag, setErrorTag] = useState<string>('');
  const [userComment, setUserComment] = useState<string>('');
  const [lessonLearned, setLessonLearned] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  // Inline comment editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editComment, setEditComment] = useState<string>('');
  const [editLesson, setEditLesson] = useState<string>('');

  const loadJournal = async () => {
    try {
      const res = await fetch('/api/journal');
      if (res.ok) {
        const d = (await res.json()) as {
          journalEntries: JournalEntry[];
          weeklyReports: WeeklyJournalReport[];
        };
        setEntries(d.journalEntries ?? []);
        setReports(d.weeklyReports ?? []);
        if ((d.weeklyReports ?? []).length > 0 && !selectedReportId) {
          setSelectedReportId(d.weeklyReports[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJournal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closedDemo = useMemo(
    () => demoPositions.filter((p) => p.status === 'CLOSED'),
    [demoPositions]
  );

  const perfSummary = useMemo(() => {
    const simEntries = entries.filter(
      (e) =>
        (e.category === 'SIMULATION' || e.category === 'PERFORMANCE') &&
        typeof e.outcomePnl === 'number' &&
        !e.linkedPositionId
    );
    const allPnls = [
      ...closedDemo.map((p) => p.realizedPnl ?? 0),
      ...simEntries.map((e) => e.outcomePnl as number),
    ];
    const wins = allPnls.filter((v) => v > 0).length;
    const winRate = allPnls.length > 0 ? (wins / allPnls.length) * 100 : 0;
    const netPnl = allPnls.reduce((acc, v) => acc + v, 0);
    const errorsCount = entries.filter(
      (e) => e.category === 'ERREUR' || Boolean(e.errorTag)
    ).length;

    return {
      totalEntries: entries.length,
      totalAnalyses:
        analyses.length + entries.filter((e) => e.category === 'ANALYSE').length,
      closedSimCount: allPnls.length,
      winRate,
      netPnl,
      errorsCount,
    };
  }, [entries, analyses.length, closedDemo]);

  const filteredEntries = useMemo(() => {
    if (filterCat === 'ALL') return entries;
    return entries.filter((e) => e.category === filterCat);
  }, [entries, filterCat]);

  const activeReport = useMemo(() => {
    if (reports.length === 0) return null;
    return reports.find((r) => r.id === selectedReportId) ?? reports[0];
  }, [reports, selectedReportId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Ajoutez un titre à votre note de journal.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const assetObj = assets.find((a) => a.id === assetId);
      const res = await fetch('/api/journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          assetId,
          symbol: assetObj?.symbol ?? assetId,
          title: title.trim(),
          side: side || undefined,
          entryPrice: entryPrice ? Number(entryPrice) : null,
          stopLoss: stopLoss ? Number(stopLoss) : null,
          takeProfit: takeProfit ? Number(takeProfit) : null,
          outcomeStatus,
          outcomePnl: outcomePnl !== '' ? Number(outcomePnl) : null,
          errorTag: errorTag || undefined,
          userComment,
          lessonLearned,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? 'Erreur sauvegarde journal.');
      setEntries(d.journalEntries ?? []);
      setTitle('');
      setEntryPrice('');
      setStopLoss('');
      setTakeProfit('');
      setOutcomePnl('');
      setErrorTag('');
      setUserComment('');
      setLessonLearned('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  const handleImportLatestAnalysis = async () => {
    const latest = analyses[0];
    if (!latest) {
      setErrorMsg("Aucune analyse IA récente disponible à importer.");
      return;
    }
    setErrorMsg(null);
    const res = await fetch('/api/journal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'ANALYSE',
        assetId: latest.assetId,
        symbol: latest.symbol,
        title: `${latest.signal} · ${latest.symbol} (${latest.timeframe}) — ${latest.setupDetected}`,
        side:
          latest.signal === 'BUY'
            ? 'LONG'
            : latest.signal === 'SELL'
              ? 'SHORT'
              : undefined,
        entryPrice: latest.priceAtAnalysis,
        outcomeStatus: 'EN COURS',
        userComment: latest.summary,
        lessonLearned: `Confiance IA ${latest.confidence}% · Invalidation : ${latest.invalidation}`,
        linkedAnalysisId: latest.id,
      }),
    });
    if (res.ok) {
      const d = await res.json();
      setEntries(d.journalEntries ?? []);
    }
  };

  const handleImportLatestSimulation = async () => {
    const latestPos = closedDemo[0] ?? demoPositions[0];
    if (!latestPos) {
      setErrorMsg('Aucune simulation MT5 disponible à importer.');
      return;
    }
    if (entries.some((e) => e.linkedPositionId === latestPos.id)) {
      setErrorMsg('La simulation la plus récente est déjà dans le journal.');
      return;
    }
    setErrorMsg(null);
    const pnl = latestPos.realizedPnl ?? null;
    const status: JournalEntry['outcomeStatus'] =
      latestPos.status === 'OPEN'
        ? 'EN COURS'
        : (pnl ?? 0) >= 0
          ? 'GAIN'
          : 'PERTE';

    const res = await fetch('/api/journal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'SIMULATION',
        assetId: latestPos.assetId,
        symbol: latestPos.symbol,
        title: `Simulation MT5 #${latestPos.ticket} · ${latestPos.side} ${latestPos.symbol} (${latestPos.lots} lots)`,
        side: latestPos.side,
        entryPrice: latestPos.entryPrice,
        stopLoss: latestPos.stopLoss,
        takeProfit: latestPos.takeProfit,
        outcomePnl: pnl,
        outcomeStatus: status,
        userComment:
          latestPos.status === 'CLOSED'
            ? `Clôture ${latestPos.closeReason ?? 'MANUAL'} @ ${latestPos.exitPrice ?? '—'}`
            : 'Position de simulation en cours.',
        linkedPositionId: latestPos.id,
      }),
    });
    if (res.ok) {
      const d = await res.json();
      setEntries(d.journalEntries ?? []);
    }
  };

  const handleSaveInlineEdit = async (id: string) => {
    const res = await fetch(`/api/journal/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userComment: editComment,
        lessonLearned: editLesson,
      }),
    });
    if (res.ok) {
      const d = await res.json();
      setEntries(d.journalEntries ?? []);
      setEditingId(null);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    const res = await fetch(`/api/journal/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const d = await res.json();
      setEntries(d.journalEntries ?? []);
    }
  };

  const handleGenerateWeeklyReport = async () => {
    setGeneratingReport(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/journal/weekly-report', {
        method: 'POST',
      });
      const d = await res.json();
      if (!res.ok) {
        throw new Error(d.error ?? 'Erreur génération rapport hebdomadaire.');
      }
      setReports(d.weeklyReports ?? []);
      if (d.report?.id) {
        setSelectedReportId(d.report.id);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erreur rapport hebdomadaire'
      );
    } finally {
      setGeneratingReport(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#FFD400]/10 border border-[#FFD400]/40 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5 text-[#FFD400]" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">
              AI Trading Journal
            </h1>
            <p className="text-xs text-[#858585]">
              Journal intelligent · Analyses, scénarios, résultats de simulations, erreurs, performances et commentaires utilisateur
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleImportLatestAnalysis()}
            className="px-3 py-2 bg-[#111111] border border-[#262626] hover:border-[#FFD400] text-xs text-white rounded-lg"
          >
            + Importer dernière analyse
          </button>
          <button
            type="button"
            onClick={() => void handleImportLatestSimulation()}
            className="px-3 py-2 bg-[#111111] border border-[#262626] hover:border-[#FFD400] text-xs text-white rounded-lg"
          >
            + Importer simulation MT5
          </button>
          <button
            type="button"
            onClick={() => void handleGenerateWeeklyReport()}
            disabled={generatingReport}
            className="px-4 py-2 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-60 text-[#080808] text-xs font-semibold rounded-lg flex items-center gap-2"
          >
            <BrainCircuit className="w-4 h-4" />
            <span>
              {generatingReport
                ? 'Rédaction du rapport...'
                : 'Rapport Hebdomadaire IA'}
            </span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-3.5">
          <div className="text-[11px] text-[#858585]">Entrées journalisées</div>
          <div className="text-xl font-bold font-mono text-white mt-1">
            {perfSummary.totalEntries}
          </div>
        </div>
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-3.5">
          <div className="text-[11px] text-[#858585]">Analyses conservées</div>
          <div className="text-xl font-bold font-mono text-[#FFD400] mt-1">
            {perfSummary.totalAnalyses}
          </div>
        </div>
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-3.5">
          <div className="text-[11px] text-[#858585]">Simulations évaluées</div>
          <div className="text-xl font-bold font-mono text-white mt-1">
            {perfSummary.closedSimCount}
          </div>
        </div>
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-3.5">
          <div className="text-[11px] text-[#858585]">Performance / Win Rate</div>
          <div
            className={`text-lg font-bold font-mono mt-1 ${
              perfSummary.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {formatCurrencyUsd(perfSummary.netPnl)} ·{' '}
            {perfSummary.winRate.toFixed(0)}%
          </div>
        </div>
        <div className="bg-[#111111] border border-[#1F1F1F] rounded-lg p-3.5">
          <div className="text-[11px] text-[#858585]">Erreurs répertoriées</div>
          <div className="text-xl font-bold font-mono text-red-400 mt-1">
            {perfSummary.errorsCount}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-800/60 text-xs text-red-200 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="underline"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Weekly AI Performance Report Panel */}
      {activeReport && (
        <section className="bg-[#111111] border border-[#FFD400]/50 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E1E1E] pb-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-[#FFD400] shrink-0" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                      activeReport.verdict === 'EXCELLENT' ||
                      activeReport.verdict === 'SOLIDE'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : activeReport.verdict === 'À AMÉLIORER'
                          ? 'bg-[#FFD400]/20 text-[#FFD400]'
                          : 'bg-red-500/20 text-red-400'
                    }`}
                  >
                    {activeReport.verdict}
                  </span>
                  <h2 className="text-sm font-semibold text-white">
                    {activeReport.headline}
                  </h2>
                </div>
                <div className="text-[11px] text-[#858585] mt-0.5">
                  {activeReport.periodLabel} · Généré le{' '}
                  {formatDateTime(activeReport.generatedAt)}
                </div>
              </div>
            </div>

            {reports.length > 1 && (
              <select
                value={activeReport.id}
                onChange={(e) => setSelectedReportId(e.target.value)}
                className="bg-[#080808] border border-[#262626] rounded-lg px-3 py-1.5 text-xs text-white outline-none"
              >
                {reports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.periodLabel} ({formatDateTime(r.generatedAt)})
                  </option>
                ))}
              </select>
            )}
          </div>

          <p className="text-xs text-[#E0E0E0] leading-relaxed">
            {activeReport.performanceSummary}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-[#080808] border border-[#1E1E1E] rounded-lg p-3.5 space-y-2">
              <div className="font-semibold text-emerald-400">Points forts</div>
              <ul className="space-y-1 text-[#D4D4D4] list-disc list-inside">
                {activeReport.strengths.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>

            <div className="bg-[#080808] border border-[#1E1E1E] rounded-lg p-3.5 space-y-2">
              <div className="font-semibold text-red-400">
                Erreurs observées
              </div>
              <ul className="space-y-1 text-[#D4D4D4] list-disc list-inside">
                {activeReport.recurringErrors.map((er, i) => (
                  <li key={i}>{er}</li>
                ))}
              </ul>
            </div>

            <div className="bg-[#080808] border border-[#1E1E1E] rounded-lg p-3.5 space-y-2">
              <div className="font-semibold text-[#FFD400]">
                Plan d'action semaine suivante
              </div>
              <ul className="space-y-1 text-[#D4D4D4] list-disc list-inside">
                {activeReport.weeklyActionPlan.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Main Split: New Journal Entry Form + Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Composer */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="lg:col-span-5 bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4 h-fit"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-white border-b border-[#1E1E1E] pb-3">
            <FileText className="w-4 h-4 text-[#FFD400]" />
            <span>Nouvelle entrée dans le Journal</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Catégorie
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as JournalEntryCategory)
                }
                className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-[#858585] mb-1">
                Actif
              </label>
              <select
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white outline-none"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.symbol}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#858585] mb-1">
              Titre (analyse, scénario, simulation ou erreur)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex : Cassure support BTC/USD ou Entrée FOMO sur rebond"
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white placeholder-[#858585] outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Sens
              </label>
              <select
                value={side}
                onChange={(e) =>
                  setSide(e.target.value as 'LONG' | 'SHORT' | '')
                }
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs text-white outline-none"
              >
                <option value="LONG">BUY (LONG)</option>
                <option value="SHORT">SELL (SHORT)</option>
                <option value="">Neutre</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Statut résultat
              </label>
              <select
                value={outcomeStatus}
                onChange={(e) =>
                  setOutcomeStatus(
                    e.target.value as JournalEntry['outcomeStatus']
                  )
                }
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs text-white outline-none"
              >
                <option value="NEUTRE">Neutre</option>
                <option value="EN COURS">En cours</option>
                <option value="GAIN">Gain</option>
                <option value="PERTE">Perte</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Résultat ($)
              </label>
              <input
                type="number"
                step="any"
                value={outcomePnl}
                onChange={(e) => setOutcomePnl(e.target.value)}
                placeholder="Ex : 240 ou -110"
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Entrée
              </label>
              <input
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                placeholder="Optionnel"
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Stop Loss
              </label>
              <input
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                placeholder="Optionnel"
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#858585] mb-1">
                Take Profit
              </label>
              <input
                type="number"
                step="any"
                value={takeProfit}
                onChange={(e) => setTakeProfit(e.target.value)}
                placeholder="Optionnel"
                className="w-full bg-[#080808] border border-[#262626] rounded px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#858585] mb-1">
              Erreur identifiée (pour suivi par l'IA)
            </label>
            <select
              value={errorTag}
              onChange={(e) => setErrorTag(e.target.value)}
              className="w-full bg-[#080808] border border-[#262626] rounded-lg px-3 py-2 text-xs text-white outline-none"
            >
              <option value="">Aucune erreur spécifique</option>
              {ERROR_PRESETS.filter(Boolean).map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#858585] mb-1">
              Commentaires de l'utilisateur
            </label>
            <textarea
              rows={3}
              value={userComment}
              onChange={(e) => setUserComment(e.target.value)}
              placeholder="Contexte du marché, raison d'entrée, émotions ressenties..."
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white placeholder-[#858585] outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#858585] mb-1">
              Leçon retenue / Règle d'amélioration
            </label>
            <input
              type="text"
              value={lessonLearned}
              onChange={(e) => setLessonLearned(e.target.value)}
              placeholder="Ex : Attendre la clôture 15m avant de valider l'entrée"
              className="w-full bg-[#080808] border border-[#262626] focus:border-[#FFD400] rounded-lg px-3 py-2 text-xs text-white placeholder-[#858585] outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 bg-[#FFD400] hover:bg-[#F5B800] disabled:opacity-60 text-[#080808] text-xs font-semibold rounded-lg flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>
              {saving ? 'Enregistrement...' : 'Conserver dans le Journal'}
            </span>
          </button>
        </form>

        {/* Journal Archive */}
        <section className="lg:col-span-7 bg-[#111111] border border-[#1F1F1F] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E1E1E] pb-3">
            <h2 className="text-sm font-semibold text-white">
              Historique du Journal ({filteredEntries.length})
            </h2>

            <div className="flex flex-wrap items-center gap-1">
              {(['ALL', ...CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCat(cat)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium border ${
                    filterCat === cat
                      ? 'bg-[#FFD400] text-[#080808] border-[#FFD400] font-semibold'
                      : 'bg-[#080808] text-[#858585] border-[#242424] hover:text-white'
                  }`}
                >
                  {cat === 'ALL' ? 'Tout' : cat}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-[#858585]">
              Chargement du journal...
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#858585] space-y-2">
              <p>Aucune entrée enregistrée dans cette catégorie pour le moment.</p>
              <p>
                Ajoutez un scénario, importez une analyse/simulation ou notez une erreur à gauche pour démarrer votre suivi intelligent.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEntries.map((item) => {
                const isEditing = editingId === item.id;
                const badgeColor =
                  item.category === 'ERREUR'
                    ? 'bg-red-500/20 text-red-400'
                    : item.category === 'SIMULATION' ||
                        item.category === 'PERFORMANCE'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : item.category === 'ANALYSE'
                        ? 'bg-[#FFD400]/20 text-[#FFD400]'
                        : 'bg-[#222222] text-white';

                return (
                  <article
                    key={item.id}
                    className="bg-[#080808] border border-[#1E1E1E] rounded-lg p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${badgeColor}`}
                          >
                            {item.category}
                          </span>
                          <span className="text-xs font-mono text-[#FFD400]">
                            {item.symbol}
                          </span>
                          {item.side && (
                            <span
                              className={`text-[10px] font-mono font-semibold ${
                                item.side === 'LONG'
                                  ? 'text-emerald-400'
                                  : 'text-red-400'
                              }`}
                            >
                              {item.side}
                            </span>
                          )}
                          {typeof item.outcomePnl === 'number' && (
                            <span
                              className={`text-xs font-mono font-bold ${
                                item.outcomePnl >= 0
                                  ? 'text-emerald-400'
                                  : 'text-red-400'
                              }`}
                            >
                              {item.outcomePnl >= 0 ? '+' : ''}
                              {formatCurrencyUsd(item.outcomePnl)}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold text-white">
                          {item.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label="Modifier commentaire"
                          onClick={() => {
                            if (isEditing) {
                              setEditingId(null);
                            } else {
                              setEditingId(item.id);
                              setEditComment(item.userComment);
                              setEditLesson(item.lessonLearned ?? '');
                            }
                          }}
                          className="p-1.5 text-[#858585] hover:text-[#FFD400]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Supprimer entrée"
                          onClick={() => void handleDeleteEntry(item.id)}
                          className="p-1.5 text-[#858585] hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {(item.entryPrice || item.stopLoss || item.takeProfit) && (
                      <div className="flex flex-wrap gap-3 text-[11px] font-mono text-[#858585]">
                        {item.entryPrice && <span>Entrée : {item.entryPrice}</span>}
                        {item.stopLoss && (
                          <span className="text-red-400">
                            SL : {item.stopLoss}
                          </span>
                        )}
                        {item.takeProfit && (
                          <span className="text-emerald-400">
                            TP : {item.takeProfit}
                          </span>
                        )}
                      </div>
                    )}

                    {item.errorTag && (
                      <div className="text-[11px] text-red-400 font-medium">
                        Erreur taguée : {item.errorTag}
                      </div>
                    )}

                    {isEditing ? (
                      <div className="space-y-2 pt-1">
                        <textarea
                          rows={2}
                          value={editComment}
                          onChange={(e) => setEditComment(e.target.value)}
                          className="w-full bg-[#111111] border border-[#333333] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                        />
                        <input
                          type="text"
                          value={editLesson}
                          onChange={(e) => setEditLesson(e.target.value)}
                          placeholder="Leçon retenue..."
                          className="w-full bg-[#111111] border border-[#333333] rounded px-2.5 py-1.5 text-xs text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveInlineEdit(item.id)}
                          className="px-3 py-1 bg-[#FFD400] text-[#080808] rounded text-xs font-semibold flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Enregistrer modifications</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        {item.userComment && (
                          <p className="text-xs text-[#D4D4D4] leading-relaxed">
                            {item.userComment}
                          </p>
                        )}
                        {item.lessonLearned && (
                          <p className="text-xs text-[#FFD400]/90">
                            Leçon : {item.lessonLearned}
                          </p>
                        )}
                      </>
                    )}

                    <div className="text-[10px] font-mono text-[#858585]">
                      {formatDateTime(item.createdAt)}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
