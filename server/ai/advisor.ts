import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  AppNotification,
  ChartDataResponse,
  MarketQuote,
} from '../../src/types/market.ts';
import { MarketProviderManager } from '../providers/manager.ts';
import { callGroqJson } from './groq.ts';

function formatNum(val: number, decimals = 2): string {
  return val.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

async function askArrivalSuggestion(
  snapshotSummary: unknown
): Promise<{
  assetId: string;
  title: string;
  entryHint: string;
  whenHint: string;
  message: string;
} | null> {
  const sys =
    'Tu es le conseiller quantitatif proactif de LENS AI. Utilise UNIQUEMENT les prix réels fournis. Réponds en français clair en JSON valide : {"assetId":"string","title":"string","entryHint":"string","whenHint":"string","message":"string"}.';
  const usr = `Analyse ces données réelles d'arrivée sur la plateforme et propose une opportunité BUY concrète (quelle monnaie/actif, à quel prix acheter, et à quel moment précis entrer) :\n${JSON.stringify(
    snapshotSummary
  )}`;

  try {
    return await callGroqJson<{
      assetId: string;
      title: string;
      entryHint: string;
      whenHint: string;
      message: string;
    }>(sys, usr);
  } catch (err) {
    if (!(err instanceof Error && err.message === 'GROQ_MISSING')) {
      // Allow deterministic or secondary fallback below if Groq call fails
    }
  }

  const fallbackKey = process.env.GEMINI_API_KEY?.trim();
  if (fallbackKey && fallbackKey !== 'MY_GEMINI_API_KEY') {
    const ai = new GoogleGenAI({
      apiKey: fallbackKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: usr,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: sys,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            assetId: { type: Type.STRING },
            title: { type: Type.STRING },
            entryHint: { type: Type.STRING },
            whenHint: { type: Type.STRING },
            message: { type: Type.STRING },
          },
          required: ['assetId', 'title', 'entryHint', 'whenHint', 'message'],
        },
      },
    });
    return JSON.parse((res.text ?? '{}').trim());
  }

  return null;
}

export async function generateArrivalInsights(
  providerManager: MarketProviderManager
): Promise<Array<Omit<AppNotification, 'id' | 'createdAt' | 'read'>>> {
  const allQuotes = providerManager.getAllQuotes();
  const validQuotes = allQuotes.filter(
    (q): q is MarketQuote & { price: number; changePercent: number } =>
      q.price !== null && q.changePercent !== null
  );

  if (validQuotes.length === 0) {
    return [];
  }

  const sortedByChange = [...validQuotes].sort(
    (a, b) => b.changePercent - a.changePercent
  );
  const topGainer = sortedByChange[0];
  const topLoser = sortedByChange[sortedByChange.length - 1];

  const candidateIds = Array.from(
    new Set([
      topGainer.assetId,
      topLoser.assetId,
      'BTC/USD',
      'EUR/USD',
      'XAU/USD',
    ])
  ).slice(0, 4);

  const charts: ChartDataResponse[] = [];
  for (const id of candidateIds) {
    try {
      const c = await providerManager.getChartData(id, '1h');
      if (c.candles.length >= 20) {
        charts.push(c);
      }
    } catch {
      // skip unavailable
    }
  }

  const notifications: Array<
    Omit<AppNotification, 'id' | 'createdAt' | 'read'>
  > = [];

  const strongestMover =
    Math.abs(topLoser.changePercent) > Math.abs(topGainer.changePercent)
      ? topLoser
      : topGainer;

  const isRising = strongestMover.changePercent >= 0;
  const provLabel =
    strongestMover.provider === 'binance'
      ? 'Binance'
      : strongestMover.provider === 'yahoo'
        ? 'Yahoo Finance'
        : 'Twelve Data';

  notifications.push({
    type: 'SIGNAL',
    title: `${isRising ? 'Forte hausse' : 'Forte baisse'} · ${strongestMover.symbol} (${strongestMover.changePercent >= 0 ? '+' : ''}${strongestMover.changePercent.toFixed(2)}%)`,
    message: `Cours réel actuel : ${formatNum(
      strongestMover.price,
      strongestMover.assetId.includes('JPY') ? 3 : 2
    )} (${provLabel}). Hausse leader : ${topGainer.symbol} (${topGainer.changePercent >= 0 ? '+' : ''}${topGainer.changePercent.toFixed(2)}%).`,
    assetId: strongestMover.assetId,
    severity: isRising ? 'positive' : 'error',
    actionLabel: 'Voir le graphique',
  });

  if (charts.length > 0) {
    try {
      const snapshotSummary = charts.map((ch) => ({
        asset: ch.asset.symbol,
        decimals: ch.asset.decimals,
        provider: ch.provider,
        currentPrice:
          validQuotes.find((q) => q.assetId === ch.asset.id)?.price ??
          ch.candles[ch.candles.length - 1].close,
        changePercent24h:
          validQuotes.find((q) => q.assetId === ch.asset.id)?.changePercent ?? 0,
        rsi14: ch.indicators.rsi14,
        ema20: ch.indicators.ema20,
        ema50: ch.indicators.ema50,
        trend: ch.indicators.trend,
        supportLevels: ch.indicators.supportLevels,
        resistanceLevels: ch.indicators.resistanceLevels,
      }));

      const parsed = await askArrivalSuggestion(snapshotSummary);
      if (parsed) {
        const matched = charts.find(
          (c) =>
            c.asset.id.toUpperCase() === parsed.assetId?.toUpperCase() ||
            c.asset.symbol.toUpperCase() === parsed.assetId?.toUpperCase()
        );
        if (matched) {
          notifications.push({
            type: 'SIGNAL',
            title: parsed.title || `Proposition BUY · ${matched.asset.symbol}`,
            message: parsed.message,
            assetId: matched.asset.id,
            suggestedSide: 'LONG',
            entryHint: parsed.entryHint,
            whenHint: parsed.whenHint,
            actionLabel: 'Ouvrir dans MT5',
            severity: 'warning',
          });
          return notifications;
        }
      }
    } catch {
      // Fall back to deterministic indicator logic below
    }

    const ranked = [...charts].sort((a, b) => {
      const rsiA = a.indicators.rsi14 ?? 50;
      const rsiB = b.indicators.rsi14 ?? 50;
      return rsiA - rsiB;
    });
    const best = ranked[0];
    const lastPrice =
      validQuotes.find((q) => q.assetId === best.asset.id)?.price ??
      best.candles[best.candles.length - 1].close;
    const dec = best.asset.decimals;
    const support =
      best.indicators.supportLevels[0] ??
      best.indicators.ema20 ??
      lastPrice * 0.985;
    const resistance =
      best.indicators.resistanceLevels[0] ?? lastPrice * 1.02;
    const rsi = best.indicators.rsi14;

    const whenCondition =
      rsi !== null && rsi <= 38
        ? `Maintenant ou sur confirmation bougie 1h > ${formatNum(
            lastPrice,
            dec
          )} (RSI 1h bas à ${rsi.toFixed(1)})`
        : `Sur repli vers le support ${formatNum(
            support,
            dec
          )} ou cassure > ${formatNum(resistance, dec)}`;

    notifications.push({
      type: 'SIGNAL',
      title: `Proposition BUY · ${best.asset.symbol}`,
      message: `Zone d'achat vers ${formatNum(
        support,
        dec
      )} (cours actuel ${formatNum(lastPrice, dec)}, RSI 1h : ${
        rsi !== null ? rsi.toFixed(1) : '—'
      }). Quand entrer : ${whenCondition}.`,
      assetId: best.asset.id,
      suggestedSide: 'LONG',
      entryHint: formatNum(support, dec),
      whenHint: whenCondition,
      actionLabel: 'Ouvrir dans MT5',
      severity: 'warning',
    });
  }

  return notifications;
}
