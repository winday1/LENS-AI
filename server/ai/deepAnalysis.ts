import {
  AiAnalysisResult,
  ChartDataResponse,
  DeepAnalysisReport,
  DeepAnalysisStepId,
  DeepAnalysisStepStatus,
  DeepReportCard,
  MarketQuote,
  OhlcvCandle,
  Timeframe,
  TimeframeSnapshotSummary,
} from '../../src/types/market.ts';
import { MarketProviderManager } from '../providers/manager.ts';
import { LensStore } from '../store/persistence.ts';
import { analyzeMarketWithGemini } from './analyzer.ts';
import { callGroqJson } from './groq.ts';

export type StepEmitter = (
  stepId: DeepAnalysisStepId,
  status: DeepAnalysisStepStatus,
  detail: string
) => void;

function fmt(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function roundNum(val: number | null | undefined, digits = 4): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const f = Math.pow(10, digits);
  return Math.round(val * f) / f;
}

function detectCandlePatterns(candles: OhlcvCandle[]): string[] {
  if (candles.length < 3) return [];
  const prev = candles[candles.length - 2];
  const curr = candles[candles.length - 1];
  const prevBody = Math.abs(prev.close - prev.open);
  const currBody = Math.abs(curr.close - curr.open);
  const range = Math.max(curr.high - curr.low, 1e-9);
  const found: string[] = [];

  if (
    prev.close < prev.open &&
    curr.close > curr.open &&
    curr.open <= prev.close &&
    curr.close >= prev.open &&
    currBody > prevBody * 1.05
  ) {
    found.push('Avalement haussier (Bullish Engulfing)');
  } else if (
    prev.close > prev.open &&
    curr.close < curr.open &&
    curr.open >= prev.close &&
    curr.close <= prev.open &&
    currBody > prevBody * 1.05
  ) {
    found.push('Avalement baissier (Bearish Engulfing)');
  }

  const lowerShadow = Math.min(curr.open, curr.close) - curr.low;
  const upperShadow = curr.high - Math.max(curr.open, curr.close);

  if (lowerShadow > currBody * 2.1 && upperShadow < range * 0.25) {
    found.push('Marteau de rejet acheteur (Hammer)');
  } else if (upperShadow > currBody * 2.1 && lowerShadow < range * 0.25) {
    found.push('Étoile filante / Rejet vendeur (Shooting Star)');
  } else if (currBody <= range * 0.12) {
    found.push('Doji d’indécision');
  }

  return found;
}

function toTimeframeSummary(chart: ChartDataResponse): TimeframeSnapshotSummary {
  const latest = chart.candles[chart.candles.length - 1];
  return {
    timeframe: chart.timeframe,
    price: latest?.close ?? 0,
    trend: chart.indicators.trend,
    rsi14: chart.indicators.rsi14,
    macdHistogram: chart.indicators.macd?.histogram ?? null,
    ema20: chart.indicators.ema20,
    ema50: chart.indicators.ema50,
    volatilityPct: chart.indicators.volatilityPct,
    candlesCount: chart.candles.length,
  };
}

function build12InteractiveCards(params: {
  chartData: ChartDataResponse;
  quote?: MarketQuote;
  analysis: AiAnalysisResult;
  multiTimeframe: TimeframeSnapshotSummary[];
  extraPatterns: string[];
}): DeepReportCard[] {
  const { chartData, quote, analysis, multiTimeframe, extraPatterns } = params;
  const ind = chartData.indicators;
  const dec = chartData.asset.decimals;
  const price = quote?.price ?? analysis.priceAtAnalysis;
  const candles = chartData.candles;
  const latestCandle = candles[candles.length - 1];
  const prev20 = candles.slice(-20);
  const swingHigh20 = Math.max(...prev20.map((c) => c.high));
  const swingLow20 = Math.min(...prev20.map((c) => c.low));

  const avgVol =
    prev20.reduce((sum, c) => sum + c.volume, 0) / Math.max(1, prev20.length);
  const volRatio = avgVol > 0 ? latestCandle.volume / avgVol : 1;

  const bullTfCount = multiTimeframe.filter((m) => m.trend === 'BULLISH').length;
  const bearTfCount = multiTimeframe.filter((m) => m.trend === 'BEARISH').length;
  const alignedBias =
    bullTfCount > bearTfCount
      ? `Confluence haussière (${bullTfCount}/${multiTimeframe.length} UT)`
      : bearTfCount > bullTfCount
        ? `Confluence baissière (${bearTfCount}/${multiTimeframe.length} UT)`
        : `Signaux mixtes multi-UT (${bullTfCount} haussier / ${bearTfCount} baissier)`;

  const res1 = ind.resistanceLevels[0] ?? swingHigh20;
  const sup1 = ind.supportLevels[0] ?? swingLow20;
  const resDistPct = ((res1 - price) / Math.max(price, 1e-9)) * 100;
  const supDistPct = ((price - sup1) / Math.max(price, 1e-9)) * 100;

  const bbWidthPct = ind.bollinger
    ? ((ind.bollinger.upper - ind.bollinger.lower) / ind.bollinger.middle) * 100
    : null;

  const rsiState =
    ind.rsi14 === null
      ? 'Indisponible'
      : ind.rsi14 >= 70
        ? `Surachat (${ind.rsi14.toFixed(1)})`
        : ind.rsi14 <= 30
          ? `Survente (${ind.rsi14.toFixed(1)})`
          : ind.rsi14 >= 55
            ? `Momentum acheteur (${ind.rsi14.toFixed(1)})`
            : ind.rsi14 <= 45
              ? `Momentum vendeur (${ind.rsi14.toFixed(1)})`
              : `Zone neutre (${ind.rsi14.toFixed(1)})`;

  const macdState = !ind.macd
    ? 'Indisponible'
    : ind.macd.histogram > 0
      ? `Haussier (Hist +${ind.macd.histogram.toFixed(4)})`
      : `Baissier (Hist ${ind.macd.histogram.toFixed(4)})`;

  const allPatterns = Array.from(
    new Set([...extraPatterns, ...ind.detectedPatterns])
  );

  const atr = ind.atr14 && ind.atr14 > 0 ? ind.atr14 : price * 0.008;
  const bullTarget = Math.max(res1, price + atr * 2.2);
  const bearTarget = Math.min(sup1, price - atr * 2.2);

  return [
    {
      id: 'market_overview',
      title: 'Market Overview',
      badge: `${chartData.asset.symbol} · ${fmt(price, dec)}`,
      tone:
        (quote?.changePercent ?? 0) > 0
          ? 'positive'
          : (quote?.changePercent ?? 0) < 0
            ? 'negative'
            : 'neutral',
      summary: `Cours actuel à ${fmt(price, dec)} (${quote?.changePercent !== null && quote?.changePercent !== undefined ? `${quote.changePercent >= 0 ? '+' : ''}${quote.changePercent.toFixed(2)}% sur 24h` : `TF ${chartData.timeframe}`}).`,
      details: [
        `Actif : ${chartData.asset.name} (${chartData.asset.category})`,
        `Plus haut / Plus bas récent (20 bougies) : ${fmt(swingHigh20, dec)} / ${fmt(swingLow20, dec)}`,
        quote?.high24h && quote?.low24h
          ? `Amplitude 24h observée : ${fmt(quote.low24h, dec)} – ${fmt(quote.high24h, dec)}`
          : `Clôture dernière bougie ${chartData.timeframe} : ${fmt(latestCandle.close, dec)}`,
        `Volume dernière bougie : ${volRatio.toFixed(2)}× la moyenne des 20 dernières périodes`,
      ],
    },
    {
      id: 'market_structure',
      title: 'Market Structure',
      badge:
        ind.ema20 && ind.ema50
          ? ind.ema20 > ind.ema50
            ? 'Structure Haussière'
            : 'Structure Baissière'
          : 'Structure Mixte',
      tone:
        ind.ema20 && ind.ema50
          ? ind.ema20 > ind.ema50
            ? 'positive'
            : 'negative'
          : 'neutral',
      summary:
        ind.ema20 && ind.ema50
          ? `${price >= ind.ema20 ? 'Prix au-dessus' : 'Prix sous'} l’EMA20 (${fmt(ind.ema20, dec)}) et ${ind.ema20 > ind.ema50 ? 'EMA20 > EMA50' : 'EMA20 < EMA50'}.`
          : `Structure analysée sur ${candles.length} bougies ${chartData.timeframe}.`,
      details: [
        `Position vs EMA 20 : ${ind.ema20 ? `${fmt(ind.ema20, dec)} (${price >= ind.ema20 ? 'au-dessus' : 'en dessous'})` : '—'}`,
        `Position vs EMA 50 : ${ind.ema50 ? `${fmt(ind.ema50, dec)} (${price >= ind.ema50 ? 'au-dessus' : 'en dessous'})` : '—'}`,
        `Position vs SMA 200 : ${ind.sma200 ? `${fmt(ind.sma200, dec)} (${price >= ind.sma200 ? 'biais macro haussier' : 'biais macro baissier'})` : 'Historique < 200 bougies'}`,
        `Zone pivot 20 bougies : borne haute ${fmt(swingHigh20, dec)} · borne basse ${fmt(swingLow20, dec)}`,
      ],
    },
    {
      id: 'trend_direction',
      title: 'Trend Direction',
      badge: alignedBias,
      tone:
        bullTfCount > bearTfCount
          ? 'positive'
          : bearTfCount > bullTfCount
            ? 'negative'
            : 'warning',
      summary: `${alignedBias} sur l’analyse comparée ${multiTimeframe.map((m) => m.timeframe).join(' / ')}.`,
      details: multiTimeframe.map(
        (m) =>
          `${m.timeframe} : Tendance ${m.trend} · RSI(14) ${m.rsi14 !== null ? m.rsi14.toFixed(1) : '—'} · MACD Hist ${m.macdHistogram !== null ? (m.macdHistogram >= 0 ? '+' : '') + m.macdHistogram.toFixed(4) : '—'}`
      ),
    },
    {
      id: 'technical_indicators',
      title: 'Technical Indicators',
      badge: `RSI ${ind.rsi14 !== null ? ind.rsi14.toFixed(1) : '—'} · ${ind.trend}`,
      tone:
        ind.trend === 'BULLISH'
          ? 'positive'
          : ind.trend === 'BEARISH'
            ? 'negative'
            : 'neutral',
      summary: `RSI(14) : ${rsiState} · MACD : ${macdState}.`,
      details: [
        `RSI (14) : ${rsiState}`,
        `MACD (12, 26, 9) : ${macdState}${ind.macd ? ` (Ligne ${ind.macd.macd.toFixed(4)} / Signal ${ind.macd.signal.toFixed(4)})` : ''}`,
        `Moyennes mobiles : EMA20 ${fmt(ind.ema20, dec)} · EMA50 ${fmt(ind.ema50, dec)} · SMA50 ${fmt(ind.sma50, dec)}`,
        ind.bollinger
          ? `Bandes de Bollinger (20, 2) : Sup ${fmt(ind.bollinger.upper, dec)} · Méd ${fmt(ind.bollinger.middle, dec)} · Inf ${fmt(ind.bollinger.lower, dec)}`
          : 'Bandes de Bollinger : calcul en attente',
      ],
    },
    {
      id: 'pattern_recognition',
      title: 'Pattern Recognition',
      badge:
        allPatterns.length > 0
          ? `${allPatterns.length} configuration(s)`
          : 'Aucune figure extrême',
      tone: allPatterns.length > 0 ? 'warning' : 'neutral',
      summary:
        allPatterns.length > 0
          ? `Configuration principale : ${allPatterns[0]}.`
          : 'Aucune figure de retournement ou compression majeure sur la dernière bougie.',
      details:
        allPatterns.length > 0
          ? allPatterns.map((p) => `Détecté : ${p}`)
          : [
              'Les dernières bougies évoluent sans figure d’avalement ni compression Bollinger extrême.',
              'Surveillez l’approche des bornes pivots pour une nouvelle configuration.',
            ],
    },
    {
      id: 'support_resistance',
      title: 'Support & Resistance',
      badge: `S1 ${fmt(sup1, dec)} · R1 ${fmt(res1, dec)}`,
      tone: 'neutral',
      summary: `Support proche à ${fmt(sup1, dec)} (-${supDistPct.toFixed(2)}%) et résistance proche à ${fmt(res1, dec)} (+${resDistPct.toFixed(2)}%).`,
      details: [
        `Résistances pivots : ${ind.resistanceLevels.length ? ind.resistanceLevels.map((r) => fmt(r, dec)).join(' · ') : fmt(res1, dec)}`,
        `Supports pivots : ${ind.supportLevels.length ? ind.supportLevels.map((s) => fmt(s, dec)).join(' · ') : fmt(sup1, dec)}`,
        `Distance au prochain support : ${supDistPct.toFixed(2)}%`,
        `Distance à la prochaine résistance : ${resDistPct.toFixed(2)}%`,
      ],
    },
    {
      id: 'volatility_analysis',
      title: 'Volatility Analysis',
      badge:
        ind.volatilityPct !== null
          ? `ATR ${ind.volatilityPct.toFixed(2)}%`
          : 'Modérée',
      tone: (ind.volatilityPct ?? 0) >= 1.5 ? 'warning' : 'neutral',
      summary: `ATR(14) estimé à ${fmt(ind.atr14, dec)} (${ind.volatilityPct !== null ? `${ind.volatilityPct.toFixed(2)}% du prix` : '—'}).`,
      details: [
        `ATR (14 périodes) : ${fmt(ind.atr14, dec)} par bougie ${chartData.timeframe}`,
        `Volatilité relative : ${ind.volatilityPct !== null ? `${ind.volatilityPct.toFixed(2)}%` : '—'}`,
        bbWidthPct !== null
          ? `Largeur des bandes de Bollinger : ${bbWidthPct.toFixed(2)}% (${bbWidthPct < 1.8 ? 'Compression / Squeeze en cours' : 'Dispersion normale'})`
          : 'Largeur Bollinger : —',
        `Écart suggéré pour Stop Loss technique (1.4× ATR) : ±${fmt(atr * 1.4, dec)}`,
      ],
    },
    {
      id: 'bullish_scenario',
      title: 'Bullish Scenario',
      badge: `Seuil > ${fmt(res1, dec)}`,
      tone: 'positive',
      summary: `Activation haussière sur maintien au-dessus de ${fmt(sup1, dec)} et franchissement de ${fmt(res1, dec)}.`,
      details: [
        `Déclencheur : Clôture ${chartData.timeframe} au-dessus de ${fmt(res1, dec)} (ou rebond confirmé sur ${fmt(sup1, dec)})`,
        `Objectif technique potentiel : ${fmt(bullTarget, dec)}`,
        `Condition RSI / Momentum : RSI(14) orienté > 50 avec histogramme MACD en progression`,
        `Invalidation du scénario haussier : Cassure nette sous ${fmt(sup1, dec)}`,
      ],
    },
    {
      id: 'bearish_scenario',
      title: 'Bearish Scenario',
      badge: `Seuil < ${fmt(sup1, dec)}`,
      tone: 'negative',
      summary: `Activation baissière sur cassure de ${fmt(sup1, dec)} ou rejet confirmé sous ${fmt(res1, dec)}.`,
      details: [
        `Déclencheur : Clôture ${chartData.timeframe} sous le support ${fmt(sup1, dec)}`,
        `Objectif technique potentiel : ${fmt(bearTarget, dec)}`,
        `Condition RSI / Momentum : Pression vendeuse sous l’EMA20 (${fmt(ind.ema20, dec)})`,
        `Invalidation du scénario baissier : Reprise durable au-dessus de ${fmt(res1, dec)}`,
      ],
    },
    {
      id: 'neutral_scenario',
      title: 'Neutral Scenario',
      badge: `Range ${fmt(sup1, dec)} – ${fmt(res1, dec)}`,
      tone: 'warning',
      summary: `Consolidation probable entre ${fmt(sup1, dec)} et ${fmt(res1, dec)} tant qu’aucune borne ne cède.`,
      details: [
        `Zone d’équilibre : [${fmt(sup1, dec)} — ${fmt(res1, dec)}]`,
        `Contexte actuel : ${analysis.signal === 'NO TRADE' ? 'Patience recommandée avant sortie de range.' : 'Alternative de latéralisation si les volumes diminuent.'}`,
        `Signal de sortie de range : Bougie de rupture avec volume > 1.3× la moyenne`,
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
        `Signal principal : ${analysis.signal} · Confiance ${analysis.confidence}% · Biais ${analysis.marketBias}`,
        `Zone d’entrée : ${analysis.entryZone} · SL : ${analysis.stopLoss} · TP : ${analysis.takeProfit} (R:R ${analysis.riskReward})`,
        ...analysis.keyFactors,
        `Invalidation : ${analysis.invalidation}`,
      ],
    },
    {
      id: 'data_reliability',
      title: 'Data Reliability',
      badge: chartData.status,
      tone: chartData.status === 'LIVE DATA' ? 'positive' : 'warning',
      summary: `Flux ${chartData.provider === 'binance' ? 'Binance' : chartData.provider === 'yahoo' ? 'Yahoo Finance' : 'Twelve Data'} (${chartData.providerSymbol}) · ${candles.length} bougies vérifiées.`,
      details: [
        `Statut du flux : ${chartData.status}`,
        `Source des données : ${chartData.provider === 'binance' ? 'Binance Spot REST / WebSocket' : 'Yahoo Finance Market Feed'}`,
        `Horodatage dernière donnée : ${new Date(analysis.dataTimestamp).toLocaleString('fr-FR')}`,
        `Cohérence multi-timeframes : ${multiTimeframe.length} unités de temps contrôlées (${multiTimeframe.map((m) => `${m.timeframe}:${m.candlesCount}`).join(', ')})`,
      ],
    },
  ];
}

export async function runDeepAnalysisPipeline(params: {
  assetId: string;
  timeframe: Timeframe;
  providerManager: MarketProviderManager;
  store: LensStore;
  onStep: StepEmitter;
  broadcast: (event: { type: string; payload: unknown }) => void;
}): Promise<AiAnalysisResult> {
  const { assetId, timeframe, providerManager, store, onStep, broadcast } =
    params;

  // STEP 1: Market Scan
  onStep('market_scan', 'running', `Connexion au flux temps réel pour ${assetId}...`);
  let chartData: ChartDataResponse;
  let quote: MarketQuote | undefined;

  try {
    chartData = await providerManager.getChartData(assetId, timeframe);
    quote = providerManager.getQuote(assetId);
    if (chartData.candles.length < 20) {
      throw new Error(
        `Données insuffisantes (${chartData.candles.length} bougies, statut ${chartData.status}).`
      );
    }
    const price = quote?.price ?? chartData.candles[chartData.candles.length - 1].close;
    onStep(
      'market_scan',
      'completed',
      `${chartData.candles.length} bougies ${timeframe} collectées · Cours ${fmt(price, chartData.asset.decimals)}`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Échec collecte marché.';
    onStep('market_scan', 'error', msg);
    throw err;
  }

  // STEP 2: Technical Analysis
  onStep(
    'technical_analysis',
    'running',
    'Calcul RSI(14), MACD, EMA20/50, Bollinger et ATR(14)...'
  );
  const ind = chartData.indicators;
  onStep(
    'technical_analysis',
    'completed',
    `RSI ${ind.rsi14 !== null ? ind.rsi14.toFixed(1) : '—'} · Tendance ${ind.trend} · ATR ${ind.volatilityPct !== null ? `${ind.volatilityPct.toFixed(2)}%` : '—'}`
  );

  // STEP 3: Pattern Detection
  onStep(
    'pattern_detection',
    'running',
    'Recherche des figures de chandeliers et niveaux pivots...'
  );
  const extraPatterns = detectCandlePatterns(chartData.candles);
  const totalPatterns = Array.from(
    new Set([...extraPatterns, ...ind.detectedPatterns])
  );
  onStep(
    'pattern_detection',
    'completed',
    totalPatterns.length > 0
      ? `${totalPatterns.length} configuration(s) : ${totalPatterns[0]}`
      : `${ind.supportLevels.length} support(s) / ${ind.resistanceLevels.length} résistance(s) identifié(s)`
  );

  // STEP 4: Multi-Timeframe Analysis (15m, 1h, 4h, 1D)
  onStep(
    'multi_timeframe',
    'running',
    'Comparaison des unités de temps 15m, 1h, 4h et 1D...'
  );
  const targetTfs: Timeframe[] = Array.from(
    new Set<Timeframe>([timeframe, '15m', '1h', '4h', '1D'])
  ).slice(0, 4);

  const mtfSnapshots: TimeframeSnapshotSummary[] = [];
  const fetchedCharts = await Promise.allSettled(
    targetTfs.map((tf) =>
      tf === timeframe
        ? Promise.resolve(chartData)
        : providerManager.getChartData(assetId, tf)
    )
  );
  for (const res of fetchedCharts) {
    if (res.status === 'fulfilled' && res.value.candles.length >= 20) {
      mtfSnapshots.push(toTimeframeSummary(res.value));
    }
  }
  const tfOrder: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W'];
  mtfSnapshots.sort(
    (a, b) => tfOrder.indexOf(a.timeframe) - tfOrder.indexOf(b.timeframe)
  );
  const bullC = mtfSnapshots.filter((m) => m.trend === 'BULLISH').length;
  const bearC = mtfSnapshots.filter((m) => m.trend === 'BEARISH').length;
  onStep(
    'multi_timeframe',
    'completed',
    `${mtfSnapshots.length} UT comparées (${bullC} haussière(s), ${bearC} baissière(s))`
  );

  // STEP 5: AI Reasoning
  onStep(
    'ai_reasoning',
    'running',
    'Interprétation quantitative & raisonnement Groq en cours...'
  );
  let analysis: AiAnalysisResult;
  try {
    analysis = await analyzeMarketWithGemini(chartData, quote);
    onStep(
      'ai_reasoning',
      'completed',
      `Verdict ${analysis.signal} · Confiance ${analysis.confidence}% (${analysis.marketBias})`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erreur raisonnement IA.';
    onStep('ai_reasoning', 'error', msg);
    throw err;
  }

  // STEP 6: Final Intelligence Report
  onStep(
    'final_report',
    'running',
    'Structuration des 12 cartes d’intelligence interactive...'
  );
  const cards = build12InteractiveCards({
    chartData,
    quote,
    analysis,
    multiTimeframe: mtfSnapshots,
    extraPatterns,
  });

  const deepReport: DeepAnalysisReport = {
    multiTimeframe: mtfSnapshots,
    cards,
  };
  analysis.deepReport = deepReport;

  store.addAnalysis(analysis);
  broadcast({ type: 'signal:new', payload: analysis });

  if (
    store.getState().settings.notificationsEnabled &&
    analysis.confidence >= store.getState().settings.signalMinConfidence
  ) {
    const notif = store.addNotification({
      type: 'SIGNAL',
      title: `Deep Analysis ${analysis.signal} · ${analysis.symbol}`,
      message: `${analysis.setupDetected} (${analysis.timeframe}) — Entrée ${analysis.entryZone} · Confiance ${analysis.confidence}%`,
      assetId: analysis.assetId,
      timeframe: analysis.timeframe,
      suggestedSide:
        analysis.signal === 'BUY'
          ? 'LONG'
          : analysis.signal === 'SELL'
            ? 'SHORT'
            : undefined,
      entryHint: analysis.entryZone,
      severity:
        analysis.signal === 'BUY'
          ? 'positive'
          : analysis.signal === 'SELL'
            ? 'error'
            : 'info',
    });
    broadcast({ type: 'notification:new', payload: notif });
  }

  onStep(
    'final_report',
    'completed',
    `Rapport interactif prêt (${cards.length} sections détaillées)`
  );

  return analysis;
}

function buildGroundedFallbackAnswer(params: {
  question: string;
  analysis: AiAnalysisResult;
  multiTimeframe: TimeframeSnapshotSummary[];
  cards: DeepReportCard[];
}): string {
  const { question, analysis, multiTimeframe } = params;
  const q = question.toLowerCase();
  const ind = analysis.indicators;

  if (q.includes('rsi')) {
    const rsi = ind.rsi14;
    if (rsi === null) {
      return `Le RSI(14) n'est pas disponible sur cet historique pour ${analysis.symbol} (${analysis.timeframe}).`;
    }
    const zone =
      rsi >= 70
        ? 'zone de surachat (risque d’essoufflement ou de prise de bénéfices)'
        : rsi <= 30
          ? 'zone de survente (pression vendeuse extrême ou possibilité de rebond technique)'
          : rsi >= 50
            ? 'zone haussière modérée (> 50)'
            : 'zone baissière (< 50)';
    return `Sur ${analysis.symbol} (${analysis.timeframe}), le RSI(14) actuel est à ${rsi.toFixed(
      2
    )}, ce qui correspond à une ${zone}. Le cours évolue actuellement à ${fmt(
      analysis.priceAtAnalysis
    )} avec une tendance globale ${ind.trend}.`;
  }

  if (q.includes('15') && (q.includes('4') || q.includes('compar'))) {
    const tf15 = multiTimeframe.find((m) => m.timeframe === '15m');
    const tf4h = multiTimeframe.find((m) => m.timeframe === '4h');
    if (tf15 && tf4h) {
      return `Comparaison directe sur ${analysis.symbol} : en 15 minutes, la tendance est ${tf15.trend} (RSI ${tf15.rsi14?.toFixed(1) ?? '—'}, MACD Hist ${tf15.macdHistogram?.toFixed(4) ?? '—'}). En 4 heures, la tendance est ${tf4h.trend} (RSI ${tf4h.rsi14?.toFixed(1) ?? '—'}, MACD Hist ${tf4h.macdHistogram?.toFixed(4) ?? '—'}). ${
        tf15.trend === tf4h.trend
          ? 'Les deux horizons convergent dans la même direction.'
          : 'Il existe une divergence court/moyen terme entre le 15m et le 4h.'
      }`;
    }
    return `Snapshots multi-timeframes disponibles : ${multiTimeframe
      .map(
        (m) =>
          `${m.timeframe} (${m.trend}, RSI ${m.rsi14?.toFixed(1) ?? '—'})`
      )
      .join(' · ')}.`;
  }

  if (q.includes('inval')) {
    return `Le scénario actuel (${analysis.signal} sur ${analysis.symbol} ${analysis.timeframe}) serait invalidé selon le critère suivant : ${analysis.invalidation}. Le niveau de Stop Loss technique identifié est ${analysis.stopLoss}.`;
  }

  if (q.includes('contredit') || q.includes('risque') || q.includes('oppos')) {
    const contradictions: string[] = [];
    if (
      analysis.marketBias === 'BEARISH' &&
      ind.rsi14 !== null &&
      ind.rsi14 < 35
    ) {
      contradictions.push(
        `un RSI(14) bas (${ind.rsi14.toFixed(1)}) indiquant une possible survente à court terme`
      );
    }
    if (
      analysis.marketBias === 'BULLISH' &&
      ind.rsi14 !== null &&
      ind.rsi14 > 65
    ) {
      contradictions.push(
        `un RSI(14) tendu (${ind.rsi14.toFixed(1)}) proche du surachat`
      );
    }
    const oppositeTfs = multiTimeframe.filter(
      (m) =>
        (analysis.marketBias === 'BEARISH' && m.trend === 'BULLISH') ||
        (analysis.marketBias === 'BULLISH' && m.trend === 'BEARISH')
    );
    if (oppositeTfs.length > 0) {
      contradictions.push(
        `une divergence sur les unités ${oppositeTfs.map((t) => `${t.timeframe} (${t.trend})`).join(', ')}`
      );
    }
    if (contradictions.length === 0) {
      contradictions.push(
        `la proximité des niveaux pivots (Support ${ind.supportLevels[0] ? fmt(ind.supportLevels[0]) : '—'} / Résistance ${ind.resistanceLevels[0] ? fmt(ind.resistanceLevels[0]) : '—'}) et l'invalidation ${analysis.invalidation}`
      );
    }
    return `Éléments pouvant nuancer ou contredire l’analyse actuelle sur ${analysis.symbol} : ${contradictions.join(' ; ')}.`;
  }

  return `Sur ${analysis.symbol} (${analysis.timeframe}) au cours de ${fmt(
    analysis.priceAtAnalysis
  )}, le biais est ${analysis.marketBias} (signal ${analysis.signal}, confiance ${analysis.confidence}%). Facteurs clés : ${analysis.keyFactors.join(' · ')}. RSI(14) : ${ind.rsi14 !== null ? ind.rsi14.toFixed(1) : '—'}, EMA20 : ${fmt(ind.ema20)}, EMA50 : ${fmt(ind.ema50)}.`;
}

export async function answerAskLensQuestion(params: {
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  analysis: AiAnalysisResult;
}): Promise<string> {
  const { question, history, analysis } = params;
  const multiTimeframe = analysis.deepReport?.multiTimeframe ?? [];
  const cards = analysis.deepReport?.cards ?? [];

  const compactContext = {
    asset: analysis.symbol,
    timeframe_analyzed: analysis.timeframe,
    price: analysis.priceAtAnalysis,
    signal: analysis.signal,
    confidence_pct: analysis.confidence,
    bias: analysis.marketBias,
    setup: analysis.setupDetected,
    entryZone: analysis.entryZone,
    stopLoss: analysis.stopLoss,
    takeProfit: analysis.takeProfit,
    riskReward: analysis.riskReward,
    invalidation: analysis.invalidation,
    summary: analysis.summary,
    keyFactors: analysis.keyFactors,
    indicators: {
      rsi_14_periods: roundNum(analysis.indicators.rsi14, 2),
      macd_histogram: roundNum(analysis.indicators.macd?.histogram, 4),
      ema20: roundNum(analysis.indicators.ema20, 4),
      ema50: roundNum(analysis.indicators.ema50, 4),
      atr14: roundNum(analysis.indicators.atr14, 4),
      volatility_pct: roundNum(analysis.indicators.volatilityPct, 2),
      trend: analysis.indicators.trend,
      supports: analysis.indicators.supportLevels,
      resistances: analysis.indicators.resistanceLevels,
      patterns: analysis.indicators.detectedPatterns,
    },
    multiTimeframe: multiTimeframe.map((m) => ({
      timeframe: m.timeframe,
      trend: m.trend,
      rsi_14_periods: roundNum(m.rsi14, 1),
      macd_histogram: roundNum(m.macdHistogram, 4),
      ema20: roundNum(m.ema20, 4),
      ema50: roundNum(m.ema50, 4),
    })),
    recentMessages: history.slice(-4),
    question,
  };

  const systemPrompt =
    'Tu es Ask LENS, l’assistant d’analyse technique de LENS AI. ' +
    'Réponds en français clair, pédagogique et structuré (3 à 5 phrases) en te basant STRICTEMENT sur les données réelles du JSON. ' +
    'Note importante : rsi_14_periods désigne le RSI calculé sur 14 périodes (jamais une heure) ; interprète toujours son niveau (<=30 survente, >=70 surachat, 30-70 zone intermédiaire) en lien avec la tendance, les EMA et le MACD. ' +
    'N’invente JAMAIS de prix ni de chiffre absent du JSON. Si une donnée manque, indique-le explicitement. ' +
    'Retourne UNIQUEMENT un objet JSON valide : {"answer":"string"}.';

  try {
    const res = await callGroqJson<{ answer?: string }>(
      systemPrompt,
      JSON.stringify(compactContext)
    );
    if (res.answer && res.answer.trim()) {
      return res.answer.trim();
    }
  } catch {
    // Fall back gracefully to data-grounded response from real numbers
  }

  return buildGroundedFallbackAnswer({
    question,
    analysis,
    multiTimeframe,
    cards,
  });
}
