import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  AiAnalysisResult,
  ChartDataResponse,
  DemoPosition,
  JournalEntry,
  MarketQuote,
  SignalDirection,
  WeeklyJournalReport,
} from '../../src/types/market.ts';
import { callGroqJson } from './groq.ts';

function getFallbackClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function fmtLevel(val: number, decimals: number): string {
  return val.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function roundNum(val: number | null | undefined, digits = 4): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const factor = Math.pow(10, digits);
  return Math.round(val * factor) / factor;
}

export function buildQuantitativeMarketAnalysis(
  chartData: ChartDataResponse,
  quote?: MarketQuote
): AiAnalysisResult {
  const latest = chartData.candles[chartData.candles.length - 1];
  const price = quote?.price ?? latest.close;
  const dec = chartData.asset.decimals;
  const ind = chartData.indicators;

  let score = 0;
  const reasons: string[] = [];

  const isBearishStructure =
    ind.ema20 !== null &&
    ind.ema50 !== null &&
    ind.ema20 < ind.ema50 &&
    price <= ind.ema20;
  const isBullishStructure =
    ind.ema20 !== null &&
    ind.ema50 !== null &&
    ind.ema20 > ind.ema50 &&
    price >= ind.ema20;

  if (isBullishStructure) {
    score += 1.8;
    reasons.push('Structure haussière EMA20 > EMA50 avec prix au-dessus');
  } else if (isBearishStructure) {
    score -= 1.8;
    reasons.push('Structure baissière EMA20 < EMA50 avec prix sous EMA20');
  } else if (
    ind.ema20 !== null &&
    ind.ema50 !== null &&
    price < ind.ema20 &&
    ind.ema20 > ind.ema50
  ) {
    score += 0.7;
    reasons.push('Repli technique sous EMA20 dans une tendance EMA50 haussière');
  }

  if (ind.macd) {
    if (ind.macd.histogram > 0 && ind.macd.macd > ind.macd.signal) {
      score += 1.5;
      reasons.push('Momentum MACD haussier en accélération');
    } else if (ind.macd.histogram < 0 && ind.macd.macd < ind.macd.signal) {
      score -= 1.5;
      reasons.push('Momentum MACD baissier actif');
    }
  }

  if (ind.rsi14 !== null) {
    if (ind.rsi14 <= 25 && isBearishStructure) {
      const nearSupport =
        ind.supportLevels.length > 0 && price <= ind.supportLevels[0] * 1.008;
      if (nearSupport && ind.macd && ind.macd.histogram > -price * 0.0005) {
        score += 3.6;
        reasons.push(
          `Rebond technique sur support clé (${fmtLevel(ind.supportLevels[0], dec)}) avec RSI survente (${ind.rsi14.toFixed(1)})`
        );
      } else {
        score -= 0.8;
        reasons.push(
          `Pression vendeuse intense (RSI ${ind.rsi14.toFixed(1)}) sous les moyennes mobiles`
        );
      }
    } else if (ind.rsi14 <= 34) {
      score += 2.2;
      reasons.push(`RSI(14) en zone de survente à ${ind.rsi14.toFixed(1)}`);
    } else if (ind.rsi14 >= 75 && isBullishStructure) {
      const nearResistance =
        ind.resistanceLevels.length > 0 &&
        price >= ind.resistanceLevels[0] * 0.992;
      if (nearResistance) {
        score -= 3.6;
        reasons.push(
          `Zone de résistance (${fmtLevel(ind.resistanceLevels[0], dec)}) avec RSI surachat (${ind.rsi14.toFixed(1)})`
        );
      } else {
        score += 0.8;
        reasons.push(`Forte dynamique acheteuse (RSI ${ind.rsi14.toFixed(1)})`);
      }
    } else if (ind.rsi14 >= 66) {
      score -= 2.2;
      reasons.push(`RSI(14) en zone de surachat à ${ind.rsi14.toFixed(1)}`);
    } else if (ind.rsi14 >= 48 && isBullishStructure) {
      score += 0.7;
      reasons.push(`RSI(14) haussier sain à ${ind.rsi14.toFixed(1)}`);
    } else if (ind.rsi14 <= 52 && isBearishStructure) {
      score -= 0.7;
      reasons.push(
        `RSI(14) baissier à ${ind.rsi14.toFixed(1)} avec marge de baisse`
      );
    }
  }

  if (ind.bollinger) {
    if (price <= ind.bollinger.lower * 1.002 && !isBearishStructure) {
      score += 1.2;
      reasons.push('Contact bande de Bollinger inférieure (rebond potentiel)');
    } else if (price >= ind.bollinger.upper * 0.998 && !isBullishStructure) {
      score -= 1.2;
      reasons.push('Contact bande de Bollinger supérieure (essoufflement)');
    }
  }

  if (ind.detectedPatterns.length > 0) {
    reasons.push(`Configuration détectée : ${ind.detectedPatterns[0]}`);
  }

  let signal: SignalDirection = 'NO TRADE';
  if (score >= 1.5) signal = 'BUY';
  else if (score <= -1.5) signal = 'SELL';

  const atr = ind.atr14 && ind.atr14 > 0 ? ind.atr14 : price * 0.008;
  const slDist = Math.max(atr * 1.4, price * 0.0025);
  const tpDist = slDist * 2.1;

  const stopLossVal =
    signal === 'BUY'
      ? price - slDist
      : signal === 'SELL'
        ? price + slDist
        : price - slDist;
  const takeProfitVal =
    signal === 'BUY'
      ? price + tpDist
      : signal === 'SELL'
        ? price - tpDist
        : price + tpDist;

  const confidence =
    signal === 'NO TRADE'
      ? Math.min(54, Math.max(35, Math.round(45 + Math.abs(score) * 5)))
      : Math.min(91, Math.max(62, Math.round(58 + Math.abs(score) * 7.5)));

  const bias: AiAnalysisResult['marketBias'] =
    signal === 'BUY'
      ? 'BULLISH'
      : signal === 'SELL'
        ? 'BEARISH'
        : (ind.volatilityPct ?? 0) > 1.8
          ? 'HIGH_VOLATILITY'
          : 'NEUTRAL';

  return {
    id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    assetId: chartData.asset.id,
    symbol: chartData.asset.symbol,
    provider: chartData.provider,
    providerSymbol: chartData.providerSymbol,
    timeframe: chartData.timeframe,
    priceAtAnalysis: price,
    dataTimestamp:
      quote?.lastUpdatedAt ??
      chartData.lastUpdatedAt ??
      new Date(latest.time * 1000).toISOString(),
    createdAt: new Date().toISOString(),
    signal,
    confidence,
    marketBias: bias,
    setupDetected:
      signal === 'BUY'
        ? ind.detectedPatterns[0] ?? 'Impulsion / Rebond haussier quantitatif'
        : signal === 'SELL'
          ? ind.detectedPatterns[0] ?? 'Pression vendeuse / Cassure baissière'
          : 'Consolidation sans avantage directionnel net',
    entryZone: fmtLevel(price, dec),
    stopLoss: fmtLevel(stopLossVal, dec),
    takeProfit: fmtLevel(takeProfitVal, dec),
    riskReward: '1 : 2.1',
    summary:
      signal === 'BUY'
        ? `Opportunité BUY identifiée sur ${chartData.asset.symbol} (${chartData.timeframe}) à ${fmtLevel(price, dec)}. Objectif ${fmtLevel(takeProfitVal, dec)}, protection ${fmtLevel(stopLossVal, dec)}.`
        : signal === 'SELL'
          ? `Opportunité SELL identifiée sur ${chartData.asset.symbol} (${chartData.timeframe}) à ${fmtLevel(price, dec)}. Objectif ${fmtLevel(takeProfitVal, dec)}, protection ${fmtLevel(stopLossVal, dec)}.`
          : `Marché ${chartData.asset.symbol} équilibré autour de ${fmtLevel(price, dec)} sur ${chartData.timeframe}, en attente de cassure directionnelle nette.`,
    keyFactors:
      reasons.length > 0
        ? reasons.slice(0, 4)
        : [`Cours observé à ${fmtLevel(price, dec)} sur ${chartData.timeframe}`],
    invalidation:
      signal === 'BUY'
        ? `Clôture sous ${fmtLevel(stopLossVal, dec)}`
        : `Clôture au-dessus de ${fmtLevel(stopLossVal, dec)}`,
    indicators: chartData.indicators,
    status: 'ACTIVE',
  };
}

export async function analyzeMarketWithGemini(
  chartData: ChartDataResponse,
  quote?: MarketQuote
): Promise<AiAnalysisResult> {
  if (chartData.candles.length < 20) {
    throw new Error(
      `Données historiques insuffisantes pour ${chartData.asset.symbol} (${chartData.errorReason ?? chartData.status}).`
    );
  }

  const latestCandle = chartData.candles[chartData.candles.length - 1];
  const dec = Math.max(2, chartData.asset.decimals);

  // Keep payload compact (~450 tokens) to minimize TPM consumption
  const recentCandles = chartData.candles.slice(-12).map((c) => ({
    o: roundNum(c.open, dec),
    h: roundNum(c.high, dec),
    l: roundNum(c.low, dec),
    c: roundNum(c.close, dec),
  }));

  const currentPrice = quote?.price ?? latestCandle.close;
  const dataTimestamp =
    quote?.lastUpdatedAt ??
    chartData.lastUpdatedAt ??
    new Date(latestCandle.time * 1000).toISOString();

  const ind = chartData.indicators;
  const promptPayload = {
    asset: chartData.asset.symbol,
    tf: chartData.timeframe,
    price: roundNum(currentPrice, dec),
    chg24h: roundNum(quote?.changePercent, 2),
    rsi14: roundNum(ind.rsi14, 1),
    macdH: roundNum(ind.macd?.histogram, 4),
    ema20: roundNum(ind.ema20, dec),
    ema50: roundNum(ind.ema50, dec),
    atr14: roundNum(ind.atr14, dec),
    volPct: roundNum(ind.volatilityPct, 2),
    trend: ind.trend,
    sup: ind.supportLevels.map((v) => roundNum(v, dec)),
    res: ind.resistanceLevels.map((v) => roundNum(v, dec)),
    patterns: ind.detectedPatterns.slice(0, 3),
    bars12: recentCandles,
  };

  const systemInstruction =
    "Tu es le moteur d'analyse technique de LENS AI (plateforme d'aide à la décision, ni banque ni broker). " +
    'Rédige en français concis et factuel basé uniquement sur ces chiffres réels. ' +
    'Réponds en JSON valide : ' +
    '{"signal":"BUY|SELL|NO TRADE","confidence":0-100,"marketBias":"BULLISH|BEARISH|NEUTRAL|HIGH_VOLATILITY","setupDetected":"string","entryZone":"string","stopLoss":"string","takeProfit":"string","riskReward":"string","summary":"string","keyFactors":["string"],"invalidation":"string"}.';

  let parsed: {
    signal: string;
    confidence: number;
    marketBias: string;
    setupDetected: string;
    entryZone: string;
    stopLoss: string;
    takeProfit: string;
    riskReward: string;
    summary: string;
    keyFactors: string[];
    invalidation: string;
  };

  try {
    // 1. Primary: Groq (auto-discovers models and rotates smoothly on HTTP 429)
    parsed = await callGroqJson(
      systemInstruction,
      JSON.stringify(promptPayload)
    );
  } catch (groqErr) {
    const errMsg = groqErr instanceof Error ? groqErr.message : String(groqErr);
    if (errMsg.includes('HTTP 401')) {
      throw groqErr;
    }

    // 2. Fallback to runtime fallback client if configured
    const ai = getFallbackClient();
    if (ai) {
      try {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Analyse technique factuelle :\n${JSON.stringify(promptPayload)}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                signal: { type: Type.STRING },
                confidence: { type: Type.INTEGER },
                marketBias: { type: Type.STRING },
                setupDetected: { type: Type.STRING },
                entryZone: { type: Type.STRING },
                stopLoss: { type: Type.STRING },
                takeProfit: { type: Type.STRING },
                riskReward: { type: Type.STRING },
                summary: { type: Type.STRING },
                keyFactors: { type: Type.ARRAY, items: { type: Type.STRING } },
                invalidation: { type: Type.STRING },
              },
              required: [
                'signal',
                'confidence',
                'marketBias',
                'setupDetected',
                'entryZone',
                'stopLoss',
                'takeProfit',
                'riskReward',
                'summary',
                'keyFactors',
                'invalidation',
              ],
            },
          },
        });
        parsed = JSON.parse((response.text ?? '{}').trim());
      } catch {
        // 3. Always guarantee a deterministic quantitative analysis from real OHLCV candles if rate-limited
        return buildQuantitativeMarketAnalysis(chartData, quote);
      }
    } else {
      // 3. Deterministic quantitative analysis built strictly from live OHLCV candles & indicators
      return buildQuantitativeMarketAnalysis(chartData, quote);
    }
  }

  const normalizedSignal: SignalDirection =
    parsed.signal === 'BUY' || parsed.signal === 'SELL'
      ? parsed.signal
      : 'NO TRADE';

  const normalizedBias =
    parsed.marketBias === 'BULLISH' ||
    parsed.marketBias === 'BEARISH' ||
    parsed.marketBias === 'HIGH_VOLATILITY'
      ? parsed.marketBias
      : 'NEUTRAL';

  return {
    id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    assetId: chartData.asset.id,
    symbol: chartData.asset.symbol,
    provider: chartData.provider,
    providerSymbol: chartData.providerSymbol,
    timeframe: chartData.timeframe,
    priceAtAnalysis: currentPrice,
    dataTimestamp,
    createdAt: new Date().toISOString(),
    signal: normalizedSignal,
    confidence: Math.max(0, Math.min(100, Math.round(parsed.confidence || 0))),
    marketBias: normalizedBias,
    setupDetected: parsed.setupDetected || 'Structure neutre',
    entryZone: parsed.entryZone || 'N/A',
    stopLoss: parsed.stopLoss || 'N/A',
    takeProfit: parsed.takeProfit || 'N/A',
    riskReward: parsed.riskReward || 'N/A',
    summary: parsed.summary,
    keyFactors: Array.isArray(parsed.keyFactors) ? parsed.keyFactors : [],
    invalidation: parsed.invalidation,
    indicators: chartData.indicators,
    status: 'ACTIVE',
  };
}

export async function generateMarketIntelligenceBrief(
  quotes: MarketQuote[]
): Promise<{
  headline: string;
  regime: string;
  narrative: string;
  riskNote: string;
  generatedAt: string;
}> {
  const validQuotes = quotes.filter((q) => q.price !== null);
  if (validQuotes.length === 0) {
    throw new Error(
      'Aucune cotation réelle disponible pour générer une synthèse Market Intelligence.'
    );
  }

  const compact = validQuotes.slice(0, 12).map((q) => ({
    s: q.symbol,
    cat: q.category,
    p: q.price,
    chg: roundNum(q.changePercent, 2),
  }));

  const systemInstruction =
    'Tu es analyste macro-financier sur LENS AI. Réponds en français clair et factuel sans inventer aucun chiffre absent du JSON. ' +
    'Retourne UNIQUEMENT un JSON valide : {"headline":"string","regime":"string","narrative":"string","riskNote":"string"}.';

  let parsed: {
    headline: string;
    regime: string;
    narrative: string;
    riskNote: string;
  };

  const buildBriefFallback = () => {
    const withChg = validQuotes.filter((q) => q.changePercent !== null);
    const sorted = [...withChg].sort(
      (a, b) => (b.changePercent ?? 0) - (a.changePercent ?? 0)
    );
    const leader = sorted[0];
    const laggard = sorted[sorted.length - 1];
    const avgChg =
      withChg.length > 0
        ? withChg.reduce((acc, q) => acc + (q.changePercent ?? 0), 0) /
          withChg.length
        : 0;
    const regime =
      avgChg >= 0.4
        ? 'Appétit pour le risque (Haussier)'
        : avgChg <= -0.4
          ? 'Aversion au risque (Prudence)'
          : 'Consolidation mixte multi-actifs';

    return {
      headline: leader
        ? `Focus marché : ${leader.symbol} en tête (${(leader.changePercent ?? 0) >= 0 ? '+' : ''}${(leader.changePercent ?? 0).toFixed(2)}%)`
        : 'Synthèse multi-actifs en direct',
      regime,
      narrative:
        leader && laggard
          ? `Sur ${validQuotes.length} actifs suivis en temps réel, la variation moyenne s'établit à ${avgChg >= 0 ? '+' : ''}${avgChg.toFixed(2)}%. ${leader.symbol} mène la séance (${(leader.changePercent ?? 0) >= 0 ? '+' : ''}${(leader.changePercent ?? 0).toFixed(2)}%), tandis que ${laggard.symbol} affiche ${(laggard.changePercent ?? 0) >= 0 ? '+' : ''}${(laggard.changePercent ?? 0).toFixed(2)}%.`
          : 'Flux temps réel actifs sur cryptomonnaies, Forex, matières premières et indices.',
      riskNote:
        'Surveillez les niveaux de support/résistance et ajustez la taille de position à la volatilité ATR(14) actuelle.',
    };
  };

  try {
    parsed = await callGroqJson(systemInstruction, JSON.stringify(compact));
  } catch (groqErr) {
    const errMsg = groqErr instanceof Error ? groqErr.message : String(groqErr);
    if (errMsg.includes('HTTP 401')) throw groqErr;

    const ai = getFallbackClient();
    if (ai) {
      try {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Briefing multi-actifs basé STRICTEMENT sur ces données en direct :\n${JSON.stringify(compact)}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                regime: { type: Type.STRING },
                narrative: { type: Type.STRING },
                riskNote: { type: Type.STRING },
              },
              required: ['headline', 'regime', 'narrative', 'riskNote'],
            },
          },
        });
        parsed = JSON.parse((response.text ?? '{}').trim());
      } catch {
        parsed = buildBriefFallback();
      }
    } else {
      parsed = buildBriefFallback();
    }
  }

  return {
    ...parsed,
    generatedAt: new Date().toISOString(),
  };
}

export async function analyzeRiskWithAi(input: {
  symbol: string;
  side: 'LONG' | 'SHORT';
  accountCapital: number;
  riskPercent: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  leverage: number;
  netRiskReward: number;
  estimatedFeesUsd: number;
  atr14: number | null;
  volatilityPct: number | null;
  nearestSupport: number | null;
  nearestResistance: number | null;
  drawdown5LossesPct: number;
  recoveryGainNeededPct: number;
  scenariosSummary: Array<{
    name: string;
    riskPercent: number;
    netRiskReward: number;
    drawdown5LossesPct: number;
    feesUsd: number;
  }>;
}): Promise<{
  riskGrade: 'FAIBLE' | 'MODÉRÉ' | 'ÉLEVÉ' | 'CRITIQUE';
  headline: string;
  stopLossVerdict: string;
  drawdownInsight: string;
  feeImpactNote: string;
  bestScenarioAdvice: string;
  recommendations: string[];
  generatedAt: string;
}> {
  const systemInstruction =
    "Tu es le directeur pédagogique de gestion des risques de LENS AI (plateforme éducative et d'aide à la décision, ni banque ni broker). " +
    "Rédige en français clair, pédagogique et concret pour aider l'utilisateur à comprendre ses risques. " +
    'Base ton analyse STRICTEMENT sur les chiffres réels fournis. ' +
    'Retourne UNIQUEMENT un JSON valide avec exactement ces clés : ' +
    '{"riskGrade":"FAIBLE|MODÉRÉ|ÉLEVÉ|CRITIQUE","headline":"string","stopLossVerdict":"string","drawdownInsight":"string","feeImpactNote":"string","bestScenarioAdvice":"string","recommendations":["string","string","string"]}.';

  const slDist = Math.abs(input.entryPrice - input.stopLoss);
  const slAtrRatio =
    input.atr14 && input.atr14 > 0 ? slDist / input.atr14 : null;

  const fallbackReport = () => {
    const grade: 'FAIBLE' | 'MODÉRÉ' | 'ÉLEVÉ' | 'CRITIQUE' =
      input.riskPercent <= 1 && input.netRiskReward >= 1.8
        ? 'FAIBLE'
        : input.riskPercent <= 2 && input.netRiskReward >= 1.2
          ? 'MODÉRÉ'
          : input.riskPercent <= 4
            ? 'ÉLEVÉ'
            : 'CRITIQUE';

    const slVerdict =
      slAtrRatio === null
        ? `Distance Stop Loss de ${slDist.toFixed(4)} par rapport au point d'entrée.`
        : slAtrRatio < 0.75
          ? `Stop Loss serré (${slAtrRatio.toFixed(2)}x ATR) : risque élevé de déclenchement prématuré par la volatilité normale.`
          : slAtrRatio <= 2.4
            ? `Stop Loss équilibré (${slAtrRatio.toFixed(2)}x ATR) : cohérent avec la respiration actuelle du marché.`
            : `Stop Loss large (${slAtrRatio.toFixed(2)}x ATR) : impose une taille de position réduite pour maîtriser le risque en $.`;

    const sortedByBalance = [...input.scenariosSummary].sort(
      (a, b) =>
        b.netRiskReward / Math.max(0.5, b.riskPercent) -
        a.netRiskReward / Math.max(0.5, a.riskPercent)
    );
    const bestScenario = sortedByBalance[0];

    return {
      riskGrade: grade,
      headline: `Risque ${grade.toLowerCase()} sur ${input.symbol} (${input.side}) avec R:R net de 1:${input.netRiskReward.toFixed(2)}`,
      stopLossVerdict: slVerdict,
      drawdownInsight: `Une série de 5 pertes consécutives à ${input.riskPercent.toFixed(2)}% par position génère un drawdown de -${input.drawdown5LossesPct.toFixed(2)}%, nécessitant +${input.recoveryGainNeededPct.toFixed(2)}% de performance pour revenir à l'équilibre.`,
      feeImpactNote: `Les frais totaux estimés s'élèvent à $${input.estimatedFeesUsd.toFixed(2)}, réduisant le rendement net réel sur l'objectif fixé.`,
      bestScenarioAdvice: bestScenario
        ? `Le scénario « ${bestScenario.name} » (${bestScenario.riskPercent}% de risque, R:R net 1:${bestScenario.netRiskReward.toFixed(2)}) offre le meilleur compromis entre préservation du capital et rendement.`
        : 'Privilégiez un risque unitaire ≤ 1,5% avec un ratio R:R net supérieur à 1:1,8.',
      recommendations: [
        input.riskPercent > 2
          ? 'Réduisez le risque par trade entre 0,5% et 1,5% pour contenir le drawdown en série négative.'
          : 'Maintenez votre discipline de risque unitaire sous 2% par position.',
        input.netRiskReward < 1.5
          ? 'Visez un Take Profit plus ambitieux ou attendez un meilleur point d’entrée pour dépasser un R:R net de 1:1,5.'
          : 'Votre asymétrie gain/risque nette reste mathématiquement favorable sur le long terme.',
        'Placez toujours votre Stop Loss au-delà du dernier niveau structurel et tenez compte du spread/frais.',
      ],
      generatedAt: new Date().toISOString(),
    };
  };

  try {
    const parsed = await callGroqJson<{
      riskGrade: string;
      headline: string;
      stopLossVerdict: string;
      drawdownInsight: string;
      feeImpactNote: string;
      bestScenarioAdvice: string;
      recommendations: string[];
    }>(
      systemInstruction,
      `Analyse ces paramètres complets de gestion du risque :\n${JSON.stringify({
        ...input,
        slDistance: slDist,
        slToAtrRatio: slAtrRatio,
      })}`
    );

    const normalizedGrade =
      parsed.riskGrade === 'FAIBLE' ||
      parsed.riskGrade === 'MODÉRÉ' ||
      parsed.riskGrade === 'ÉLEVÉ' ||
      parsed.riskGrade === 'CRITIQUE'
        ? parsed.riskGrade
        : fallbackReport().riskGrade;

    return {
      riskGrade: normalizedGrade,
      headline: parsed.headline,
      stopLossVerdict: parsed.stopLossVerdict,
      drawdownInsight: parsed.drawdownInsight,
      feeImpactNote: parsed.feeImpactNote,
      bestScenarioAdvice: parsed.bestScenarioAdvice,
      recommendations: Array.isArray(parsed.recommendations)
        ? parsed.recommendations
        : [],
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return fallbackReport();
  }
}

export async function generateWeeklyJournalReport(params: {
  journalEntries: JournalEntry[];
  analyses: AiAnalysisResult[];
  demoPositions: DemoPosition[];
}): Promise<Omit<WeeklyJournalReport, 'id'>> {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

  const recentJournal = params.journalEntries.filter(
    (j) => new Date(j.createdAt).getTime() >= sevenDaysAgo
  );
  const effectiveJournal =
    recentJournal.length > 0 ? recentJournal : params.journalEntries;

  const recentAnalyses = params.analyses.filter(
    (a) => new Date(a.createdAt).getTime() >= sevenDaysAgo
  );
  const effectiveAnalyses =
    recentAnalyses.length > 0 ? recentAnalyses : params.analyses;

  const closedDemo = params.demoPositions.filter((p) => p.status === 'CLOSED');
  const recentClosed = closedDemo.filter(
    (p) => p.closedAt && new Date(p.closedAt).getTime() >= sevenDaysAgo
  );
  const effectiveClosed = recentClosed.length > 0 ? recentClosed : closedDemo;

  const journalSimTrades = effectiveJournal.filter(
    (j) => j.category === 'SIMULATION' || j.category === 'PERFORMANCE'
  );

  // Combine closed demo trades + scored journal simulation entries for honest metrics
  const pnls: number[] = [
    ...effectiveClosed.map((p) => p.realizedPnl ?? 0),
    ...journalSimTrades
      .filter((j) => typeof j.outcomePnl === 'number' && !j.linkedPositionId)
      .map((j) => j.outcomePnl as number),
  ];

  const winsCount = pnls.filter((v) => v > 0).length;
  const closedTradesCount = pnls.length;
  const winRatePct =
    closedTradesCount > 0 ? (winsCount / closedTradesCount) * 100 : 0;
  const netPnlUsd = pnls.reduce((acc, v) => acc + v, 0);

  const errorEntries = effectiveJournal.filter(
    (j) => j.category === 'ERREUR' || Boolean(j.errorTag?.trim())
  );

  const statsSnapshot = {
    analysesCount:
      effectiveAnalyses.length +
      effectiveJournal.filter((j) => j.category === 'ANALYSE').length,
    simulationsCount:
      params.demoPositions.length + journalSimTrades.length,
    closedTradesCount,
    winRatePct: Number(winRatePct.toFixed(1)),
    netPnlUsd: Number(netPnlUsd.toFixed(2)),
    errorsCount: errorEntries.length,
    journalEntriesCount: effectiveJournal.length,
  };

  const endDateStr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
  });
  const startDateStr = new Date(sevenDaysAgo).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
  });
  const periodLabel = `Semaine du ${startDateStr} au ${endDateStr}`;

  const errorTagsFreq = new Map<string, number>();
  for (const e of errorEntries) {
    const tag = (e.errorTag || e.title).trim();
    errorTagsFreq.set(tag, (errorTagsFreq.get(tag) ?? 0) + 1);
  }
  const topErrors = Array.from(errorTagsFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([tag, count]) => `${tag} (${count}x)`);

  const buildFallback = (): Omit<WeeklyJournalReport, 'id'> => {
    const verdict: WeeklyJournalReport['verdict'] =
      closedTradesCount === 0 && effectiveJournal.length === 0
        ? 'À AMÉLIORER'
        : netPnlUsd > 0 && winRatePct >= 55 && errorEntries.length <= 2
          ? 'EXCELLENT'
          : netPnlUsd >= 0 || winRatePct >= 48
            ? 'SOLIDE'
            : errorEntries.length >= 4
              ? 'CRITIQUE'
              : 'À AMÉLIORER';

    return {
      periodLabel,
      verdict,
      headline:
        closedTradesCount > 0
          ? `Bilan hebdomadaire : ${winRatePct.toFixed(1)}% de réussite (${netPnlUsd >= 0 ? '+' : ''}$${netPnlUsd.toFixed(2)}) sur ${closedTradesCount} simulations clôturées`
          : `Bilan hebdomadaire : ${statsSnapshot.journalEntriesCount} entrées journalisées et ${statsSnapshot.analysesCount} analyses observées`,
      statsSnapshot,
      performanceSummary:
        closedTradesCount > 0
          ? `Au cours de la période observée, ${closedTradesCount} simulations ont été clôturées avec un résultat net cumulé de ${netPnlUsd >= 0 ? '+' : ''}$${netPnlUsd.toFixed(2)} et un taux de réussite de ${winRatePct.toFixed(1)}%. ${statsSnapshot.analysesCount} analyses techniques et ${effectiveJournal.filter((j) => j.category === 'SCÉNARIO').length} scénarios ont été enregistrés.`
          : `${statsSnapshot.analysesCount} analyses et ${effectiveJournal.length} notes de journal ont été consignées cette semaine. Clôturez quelques simulations pour mesurer votre taux de réussite et votre profit factor hebdomadaires.`,
      strengths: [
        statsSnapshot.analysesCount > 0
          ? `Régularité analytique avec ${statsSnapshot.analysesCount} analyses suivies sur la période.`
          : 'Démarrage structuré du suivi dans le Journal IA.',
        effectiveJournal.some((j) => j.userComment.trim().length > 10)
          ? 'Prise de recul active grâce aux commentaires et retours d’expérience consignés.'
          : 'Centralisation des scénarios et niveaux de risque au même endroit.',
      ],
      recurringErrors:
        topErrors.length > 0
          ? topErrors
          : ['Aucune erreur récurrente consignée cette semaine — continuez à taguer chaque écart de discipline.'],
      weeklyActionPlan: [
        errorEntries.length > 0
          ? `Priorité n°1 : éliminer l'erreur la plus fréquente (${topErrors[0] ?? 'discipline'}) via une check-list avant chaque entrée.`
          : 'Documentez systématiquement le motif d’entrée et le ressenti après chaque clôture.',
        'Respectez un risque fixe ≤ 1,5% par scénario et vérifiez votre Stop Loss face à l’ATR(14) dans AI Risk Manager.',
        'Révisez vos 3 meilleurs et 3 pires scénarios en fin de semaine avant d’ajuster votre taille de lot.',
      ],
      generatedAt: new Date().toISOString(),
    };
  };

  try {
    const compactContext = {
      periodLabel,
      statsSnapshot,
      recentErrors: topErrors,
      sampleJournalEntries: effectiveJournal.slice(0, 12).map((j) => ({
        category: j.category,
        symbol: j.symbol,
        title: j.title,
        outcomeStatus: j.outcomeStatus,
        outcomePnl: j.outcomePnl,
        errorTag: j.errorTag,
        userComment: j.userComment,
        lessonLearned: j.lessonLearned,
      })),
      sampleClosedSimulations: effectiveClosed.slice(0, 10).map((p) => ({
        symbol: p.symbol,
        side: p.side,
        realizedPnl: p.realizedPnl,
        closeReason: p.closeReason,
      })),
    };

    const systemInstruction =
      "Tu es le coach de performance et analyste quantitatif de LENS AI. Produis un rapport hebdomadaire objectif, factuel et constructif en français basé STRICTEMENT sur les données observées dans le journal de l'utilisateur. " +
      'Retourne UNIQUEMENT un JSON valide avec exactement ces clés : ' +
      '{"verdict":"EXCELLENT|SOLIDE|À AMÉLIORER|CRITIQUE","headline":"string","performanceSummary":"string","strengths":["string"],"recurringErrors":["string"],"weeklyActionPlan":["string"]}.';

    const parsed = await callGroqJson<{
      verdict: string;
      headline: string;
      performanceSummary: string;
      strengths: string[];
      recurringErrors: string[];
      weeklyActionPlan: string[];
    }>(
      systemInstruction,
      `Génère le rapport hebdomadaire sur les performances observées :\n${JSON.stringify(
        compactContext
      )}`
    );

    const validVerdicts: Array<WeeklyJournalReport['verdict']> = [
      'EXCELLENT',
      'SOLIDE',
      'À AMÉLIORER',
      'CRITIQUE',
    ];
    const verdict = validVerdicts.includes(
      parsed.verdict as WeeklyJournalReport['verdict']
    )
      ? (parsed.verdict as WeeklyJournalReport['verdict'])
      : buildFallback().verdict;

    return {
      periodLabel,
      verdict,
      headline: parsed.headline,
      statsSnapshot,
      performanceSummary: parsed.performanceSummary,
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths : [],
      recurringErrors: Array.isArray(parsed.recurringErrors)
        ? parsed.recurringErrors
        : topErrors,
      weeklyActionPlan: Array.isArray(parsed.weeklyActionPlan)
        ? parsed.weeklyActionPlan
        : [],
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return buildFallback();
  }
}


