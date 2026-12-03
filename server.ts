import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  AiAnalysisResult,
  JournalEntryCategory,
  MarketQuote,
  Mt5OrderType,
  SmartAlertCategory,
  Timeframe,
} from './src/types/market.ts';
import { generateArrivalInsights } from './server/ai/advisor.ts';
import {
  analyzeMarketWithGemini,
  analyzeRiskWithAi,
  generateMarketIntelligenceBrief,
  generateWeeklyJournalReport,
} from './server/ai/analyzer.ts';
import {
  answerAskLensQuestion,
  runDeepAnalysisPipeline,
} from './server/ai/deepAnalysis.ts';
import { SmartAlertEngine } from './server/ai/smartAlerts.ts';
import { AutonomousAiWatchdog } from './server/ai/watchdog.ts';
import { findAssetById } from './server/providers/assets.ts';
import { MarketProviderManager } from './server/providers/manager.ts';
import { LensStore, getMt5ContractSize } from './server/store/persistence.ts';

const PORT = Number(process.env.PORT ?? 3000);
const VALID_TIMEFRAMES: Timeframe[] = [
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
  '4h',
  '1D',
  '1W',
];

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const store = new LensStore();
  const providerManager = new MarketProviderManager();
  let lastArrivalRunMs = 0;

  const broadcast = (event: { type: string; payload: unknown }) => {
    const serialized = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  const smartAlerts = new SmartAlertEngine(providerManager, store, broadcast);
  const watchdog = new AutonomousAiWatchdog(
    providerManager,
    store,
    broadcast,
    smartAlerts
  );

  const broadcastDemoState = () => {
    const st = store.getState();
    broadcast({
      type: 'demo:update',
      payload: {
        demoPositions: st.demoPositions,
        pendingOrders: st.pendingOrders,
        demoCashBalance: st.demoCashBalance,
      },
    });
  };

  // Subscribe to real-time provider events & evaluate Alerts + MT5 SL/TP + Pending Orders
  providerManager.subscribe((event) => {
    broadcast(event);

    if (event.type === 'quote:update') {
      const quote = event.payload as MarketQuote;
      if (quote.price === null) return;
      const livePrice = quote.price;
      let demoChanged = false;

      // 1. Price Alerts
      const activeAlerts = store
        .getState()
        .alerts.filter((a) => a.active && a.assetId === quote.assetId);

      for (const alert of activeAlerts) {
        const hit =
          (alert.condition === 'ABOVE' && livePrice >= alert.targetPrice) ||
          (alert.condition === 'BELOW' && livePrice <= alert.targetPrice);

        if (hit) {
          store.triggerAlert(alert.id);
          const notif = store.addNotification({
            type: 'PRICE_ALERT',
            title: `Alerte prix ${quote.symbol}`,
            message: `${quote.symbol} a franchi ${alert.targetPrice} (cours réel : ${livePrice}).`,
            assetId: quote.assetId,
            severity: 'warning',
          });
          broadcast({ type: 'notification:new', payload: notif });
        }
      }

      // 2. MT5 Stop Loss / Take Profit auto-execution
      const openForAsset = store
        .getState()
        .demoPositions.filter(
          (p) => p.status === 'OPEN' && p.assetId === quote.assetId
        );

      for (const pos of openForAsset) {
        let hitReason: 'STOP_LOSS' | 'TAKE_PROFIT' | null = null;
        if (pos.side === 'LONG') {
          if (pos.stopLoss !== null && livePrice <= pos.stopLoss) {
            hitReason = 'STOP_LOSS';
          } else if (pos.takeProfit !== null && livePrice >= pos.takeProfit) {
            hitReason = 'TAKE_PROFIT';
          }
        } else {
          if (pos.stopLoss !== null && livePrice >= pos.stopLoss) {
            hitReason = 'STOP_LOSS';
          } else if (pos.takeProfit !== null && livePrice <= pos.takeProfit) {
            hitReason = 'TAKE_PROFIT';
          }
        }

        if (hitReason) {
          const closed = store.closeDemoPosition(pos.id, livePrice, hitReason);
          demoChanged = true;
          const notif = store.addNotification({
            type: 'SYSTEM',
            title: `MT5 #${closed.ticket} clôturé (${hitReason === 'TAKE_PROFIT' ? 'TP' : 'SL'})`,
            message: `${closed.symbol} ${closed.side} ${closed.lots} lot(s) clôturé @ ${livePrice}.`,
            assetId: closed.assetId,
            severity: (closed.realizedPnl ?? 0) >= 0 ? 'positive' : 'error',
          });
          broadcast({ type: 'notification:new', payload: notif });
        }
      }

      // 3. MT5 Pending Orders (Limit / Stop) execution on live tick
      const pendingForAsset = store
        .getState()
        .pendingOrders.filter((o) => o.assetId === quote.assetId);

      for (const ord of pendingForAsset) {
        const triggered =
          (ord.orderType === 'BUY_LIMIT' && livePrice <= ord.triggerPrice) ||
          (ord.orderType === 'BUY_STOP' && livePrice >= ord.triggerPrice) ||
          (ord.orderType === 'SELL_LIMIT' && livePrice >= ord.triggerPrice) ||
          (ord.orderType === 'SELL_STOP' && livePrice <= ord.triggerPrice);

        if (triggered) {
          store.cancelPendingOrder(ord.id);
          try {
            const opened = store.openDemoPosition({
              assetId: ord.assetId,
              symbol: ord.symbol,
              provider: ord.provider,
              side: ord.side,
              lots: ord.lots,
              contractSize: ord.contractSize,
              quantity: ord.quantity,
              entryPrice: livePrice,
              stopLoss: ord.stopLoss,
              takeProfit: ord.takeProfit,
              comment: ord.comment ?? `Ordre #${ord.ticket}`,
            });
            demoChanged = true;
            const notif = store.addNotification({
              type: 'SYSTEM',
              title: `Ordre MT5 déclenché · ${opened.symbol}`,
              message: `${ord.orderType} exécuté (${opened.lots} lot(s) @ ${livePrice}).`,
              assetId: opened.assetId,
              severity: 'info',
            });
            broadcast({ type: 'notification:new', payload: notif });
          } catch {
            // Margin insufficient when triggered
          }
        }
      }

      if (demoChanged) {
        broadcastDemoState();
      }

      // 4. Feed tick to 24/7 Autonomous AI Watchdog & Real-Time Smart Alerts
      smartAlerts.evaluateQuoteTick(quote);
      watchdog.onQuoteUpdate(quote);
    }
  });

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        type: 'init',
        payload: {
          quotes: providerManager.getAllQuotes(),
          health: providerManager.getHealth(),
          watchdog: watchdog.getStatus(),
        },
      })
    );
  });

  void providerManager.start();
  watchdog.start();
  setTimeout(() => {
    void smartAlerts.scanRules(undefined, false);
  }, 6000);

  // --- API Routes ---

  app.get('/api/health', (_req, res) => {
    res.json(providerManager.getHealth());
  });

  app.get('/api/markets/assets', (_req, res) => {
    res.json({ assets: providerManager.getAssets() });
  });

  app.get('/api/markets/quotes', (_req, res) => {
    res.json({
      quotes: providerManager.getAllQuotes(),
      health: providerManager.getHealth(),
    });
  });

  app.post('/api/markets/refresh', async (_req, res) => {
    await Promise.allSettled([
      providerManager.refreshBinance(),
      providerManager.refreshTwelveData(),
    ]);
    res.json({
      quotes: providerManager.getAllQuotes(),
      health: providerManager.getHealth(),
    });
  });

  app.get('/api/markets/chart', async (req, res) => {
    const assetParam = String(req.query.asset ?? 'BTC/USD');
    const tfParam = String(req.query.timeframe ?? '1h') as Timeframe;
    const timeframe: Timeframe = VALID_TIMEFRAMES.includes(tfParam)
      ? tfParam
      : '1h';

    const asset = findAssetById(assetParam);
    if (!asset) {
      res.status(404).json({ error: `Actif non trouvé : ${assetParam}` });
      return;
    }

    const chartData = await providerManager.getChartData(asset.id, timeframe);
    res.json(chartData);
  });

  app.get('/api/state', (_req, res) => {
    res.json({
      ...store.getState(),
      watchdog: watchdog.getStatus(),
    });
  });

  app.get('/api/ai/watchdog', (_req, res) => {
    res.json(watchdog.getStatus());
  });

  app.post('/api/ai/watchdog', (req, res) => {
    const { active, scanAssetId } = req.body ?? {};
    if (typeof active === 'boolean') {
      watchdog.setActive(active);
    }
    if (typeof scanAssetId === 'string' && scanAssetId.trim()) {
      watchdog.triggerImmediateScan(scanAssetId.trim());
    } else if (active === undefined) {
      watchdog.triggerImmediateScan();
    }
    res.json(watchdog.getStatus());
  });

  app.post('/api/watchlist/toggle', (req, res) => {
    const assetId = String(req.body?.assetId ?? '').trim();
    const asset = findAssetById(assetId);
    if (!asset) {
      res.status(400).json({ error: 'Actif invalide.' });
      return;
    }
    const watchlist = store.toggleWatchlist(asset.id);
    res.json({ watchlist });
  });

  // Proactive arrival notifications (real market rises/drops + BUY where & when)
  app.post('/api/ai/arrival-insights', async (_req, res) => {
    try {
      const now = Date.now();
      // Cooldown 2 minutes unless no notifications exist yet
      if (
        now - lastArrivalRunMs < 120_000 &&
        store.getState().notifications.length > 0
      ) {
        res.json({
          created: [],
          notifications: store.getState().notifications,
        });
        return;
      }

      const items = await generateArrivalInsights(providerManager);
      if (items.length === 0) {
        res.json({
          created: [],
          notifications: store.getState().notifications,
        });
        return;
      }

      lastArrivalRunMs = now;
      const created = items.map((item) => {
        const notif = store.addNotification(item);
        broadcast({ type: 'notification:new', payload: notif });
        return notif;
      });

      res.json({
        created,
        notifications: store.getState().notifications,
      });
    } catch {
      res.json({
        created: [],
        notifications: store.getState().notifications,
      });
    }
  });

  app.post('/api/ai/analyze', async (req, res) => {
    try {
      const assetParam = String(req.body?.assetId ?? 'BTC/USD');
      const tfParam = String(req.body?.timeframe ?? '1h') as Timeframe;
      const timeframe: Timeframe = VALID_TIMEFRAMES.includes(tfParam)
        ? tfParam
        : '1h';

      const asset = findAssetById(assetParam);
      if (!asset) {
        res.status(404).json({ error: `Actif inconnu : ${assetParam}` });
        return;
      }

      const chartData = await providerManager.getChartData(asset.id, timeframe);
      const quote = providerManager.getQuote(asset.id);

      const analysis = await analyzeMarketWithGemini(chartData, quote);
      const analyses = store.addAnalysis(analysis);

      if (
        store.getState().settings.notificationsEnabled &&
        analysis.confidence >= store.getState().settings.signalMinConfidence
      ) {
        const notif = store.addNotification({
          type: 'SIGNAL',
          title: `Signal ${analysis.signal} · ${analysis.symbol}`,
          message: `${analysis.setupDetected} (${analysis.timeframe}) — Entrée ${analysis.entryZone} · Confiance ${analysis.confidence}%`,
          assetId: analysis.assetId,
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

      res.json({ analysis, analyses });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Erreur lors de l'analyse LENS AI.";
      res.status(400).json({ error: message });
    }
  });

  // Streaming 6-step Deep Analysis + 12-card Interactive Report
  app.post('/api/ai/deep-analyze', async (req, res) => {
    const assetParam = String(req.body?.assetId ?? 'BTC/USD');
    const tfParam = String(req.body?.timeframe ?? '1h') as Timeframe;
    const timeframe: Timeframe = VALID_TIMEFRAMES.includes(tfParam)
      ? tfParam
      : '1h';

    const asset = findAssetById(assetParam);
    if (!asset) {
      res.status(404).json({ error: `Actif inconnu : ${assetParam}` });
      return;
    }

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };

    try {
      const analysis = await runDeepAnalysisPipeline({
        assetId: asset.id,
        timeframe,
        providerManager,
        store,
        broadcast,
        onStep: (stepId, status, detail) => {
          writeEvent({ type: 'step', stepId, status, detail });
        },
      });
      writeEvent({
        type: 'complete',
        analysis,
        analyses: store.getState().analyses,
      });
    } catch (err) {
      writeEvent({
        type: 'error',
        error:
          err instanceof Error
            ? err.message
            : "Erreur lors du Deep Analysis LENS AI.",
      });
    } finally {
      res.end();
    }
  });

  // Ask LENS conversational Q&A grounded in displayed analysis & real data
  app.post('/api/ai/ask-lens', async (req, res) => {
    try {
      const question = String(req.body?.question ?? '').trim();
      if (!question) {
        res.status(400).json({ error: 'Veuillez saisir une question.' });
        return;
      }

      const analysisId =
        typeof req.body?.analysisId === 'string' ? req.body.analysisId : '';
      const storedAnalysis = analysisId
        ? store.getState().analyses.find((a) => a.id === analysisId)
        : undefined;
      const analysis =
        storedAnalysis ?? (req.body?.analysis as AiAnalysisResult | undefined);

      if (!analysis || !analysis.symbol) {
        res.status(400).json({
          error:
            "Aucune analyse active trouvée. Lancez d'abord une Deep Analysis.",
        });
        return;
      }

      const history = Array.isArray(req.body?.history)
        ? (req.body.history as Array<{
            role: 'user' | 'assistant';
            content: string;
          }>)
        : [];

      const answer = await answerAskLensQuestion({
        question: question.slice(0, 600),
        history,
        analysis,
      });

      res.json({ answer });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la réponse Ask LENS.',
      });
    }
  });

  app.post('/api/ai/scan', async (req, res) => {
    try {
      const tfParam = String(req.body?.timeframe ?? '1h') as Timeframe;
      const timeframe: Timeframe = VALID_TIMEFRAMES.includes(tfParam)
        ? tfParam
        : '1h';
      const requestedIds: string[] = Array.isArray(req.body?.assetIds)
        ? req.body.assetIds.slice(0, 6)
        : ['BTC/USD', 'ETH/USD', 'SOL/USD'];

      const results: AiAnalysisResult[] = [];
      const errors: Array<{ assetId: string; error: string }> = [];

      for (const id of requestedIds) {
        const asset = findAssetById(id);
        if (!asset) continue;
        try {
          const chartData = await providerManager.getChartData(
            asset.id,
            timeframe
          );
          if (chartData.candles.length < 20) {
            errors.push({
              assetId: asset.id,
              error: chartData.errorReason ?? chartData.status,
            });
            continue;
          }
          const quote = providerManager.getQuote(asset.id);
          const analysis = await analyzeMarketWithGemini(chartData, quote);
          store.addAnalysis(analysis);
          results.push(analysis);
        } catch (err) {
          errors.push({
            assetId: asset.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      res.json({
        results,
        errors,
        analyses: store.getState().analyses,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Scanner error',
      });
    }
  });

  app.post('/api/ai/intelligence-brief', async (_req, res) => {
    try {
      const brief = await generateMarketIntelligenceBrief(
        providerManager.getAllQuotes()
      );
      res.json(brief);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Brief error',
      });
    }
  });

  app.post('/api/ai/risk-analysis', async (req, res) => {
    try {
      const body = req.body ?? {};
      const report = await analyzeRiskWithAi({
        symbol: String(body.symbol ?? 'BTC/USD'),
        side: body.side === 'SHORT' ? 'SHORT' : 'LONG',
        accountCapital: Number(body.accountCapital ?? 10000),
        riskPercent: Number(body.riskPercent ?? 1),
        entryPrice: Number(body.entryPrice ?? 0),
        stopLoss: Number(body.stopLoss ?? 0),
        takeProfit: Number(body.takeProfit ?? 0),
        leverage: Number(body.leverage ?? 10),
        netRiskReward: Number(body.netRiskReward ?? 0),
        estimatedFeesUsd: Number(body.estimatedFeesUsd ?? 0),
        atr14: typeof body.atr14 === 'number' ? body.atr14 : null,
        volatilityPct:
          typeof body.volatilityPct === 'number' ? body.volatilityPct : null,
        nearestSupport:
          typeof body.nearestSupport === 'number' ? body.nearestSupport : null,
        nearestResistance:
          typeof body.nearestResistance === 'number'
            ? body.nearestResistance
            : null,
        drawdown5LossesPct: Number(body.drawdown5LossesPct ?? 0),
        recoveryGainNeededPct: Number(body.recoveryGainNeededPct ?? 0),
        scenariosSummary: Array.isArray(body.scenariosSummary)
          ? body.scenariosSummary
          : [],
      });
      res.json(report);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Risk analysis error',
      });
    }
  });

  app.patch('/api/signals/:id/status', (req, res) => {
    const id = req.params.id;
    const status = req.body?.status as AiAnalysisResult['status'];
    const allowed: AiAnalysisResult['status'][] = [
      'ACTIVE',
      'TARGET_HIT',
      'STOP_HIT',
      'INVALIDATED',
      'CLOSED',
    ];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'Statut invalide.' });
      return;
    }
    const updated = store.updateAnalysisStatus(id, status);
    if (!updated) {
      res.status(404).json({ error: 'Signal introuvable.' });
      return;
    }
    res.json({ signal: updated, analyses: store.getState().analyses });
  });

  // MetaTrader 5 Demo Trading endpoints
  app.post('/api/demo/open', (req, res) => {
    try {
      const assetId = String(req.body?.assetId ?? '');
      const orderType: Mt5OrderType = [
        'MARKET',
        'BUY_LIMIT',
        'SELL_LIMIT',
        'BUY_STOP',
        'SELL_STOP',
      ].includes(req.body?.orderType)
        ? req.body.orderType
        : 'MARKET';

      const side: 'LONG' | 'SHORT' =
        orderType === 'BUY_LIMIT' || orderType === 'BUY_STOP'
          ? 'LONG'
          : orderType === 'SELL_LIMIT' || orderType === 'SELL_STOP'
            ? 'SHORT'
            : req.body?.side === 'SHORT'
              ? 'SHORT'
              : 'LONG';

      const lots = Number(req.body?.lots ?? req.body?.quantity);
      const triggerPrice =
        req.body?.triggerPrice !== undefined && req.body?.triggerPrice !== null
          ? Number(req.body.triggerPrice)
          : null;
      const stopLoss =
        req.body?.stopLoss !== undefined && req.body?.stopLoss !== null
          ? Number(req.body.stopLoss)
          : null;
      const takeProfit =
        req.body?.takeProfit !== undefined && req.body?.takeProfit !== null
          ? Number(req.body.takeProfit)
          : null;
      const comment =
        typeof req.body?.comment === 'string'
          ? req.body.comment.slice(0, 60)
          : undefined;
      const signalId = req.body?.signalId
        ? String(req.body.signalId)
        : undefined;

      if (!Number.isFinite(lots) || lots <= 0) {
        res.status(400).json({ error: 'Volume (Lots) invalide.' });
        return;
      }

      const asset = findAssetById(assetId);
      const quote = providerManager.getQuote(assetId);
      if (!asset || !quote || quote.price === null) {
        res.status(400).json({
          error: `Impossible d'exécuter : cours réel indisponible pour ${assetId} (${quote?.status ?? 'DATA UNAVAILABLE'}).`,
        });
        return;
      }

      const contractSize = getMt5ContractSize(asset.category, asset.symbol);
      const quantity = lots * contractSize;

      if (orderType !== 'MARKET') {
        if (triggerPrice === null || !Number.isFinite(triggerPrice) || triggerPrice <= 0) {
          res.status(400).json({ error: 'Prix de déclenchement requis pour un ordre différé.' });
          return;
        }
        const pending = store.addPendingOrder({
          assetId: quote.assetId,
          symbol: quote.symbol,
          provider: quote.provider,
          orderType,
          side,
          lots,
          contractSize,
          quantity,
          triggerPrice,
          stopLoss: stopLoss !== null && Number.isFinite(stopLoss) ? stopLoss : null,
          takeProfit:
            takeProfit !== null && Number.isFinite(takeProfit) ? takeProfit : null,
          comment,
        });
        res.json({
          pendingOrder: pending,
          demoPositions: store.getState().demoPositions,
          pendingOrders: store.getState().pendingOrders,
          demoCashBalance: store.getState().demoCashBalance,
        });
        return;
      }

      const position = store.openDemoPosition({
        assetId: quote.assetId,
        symbol: quote.symbol,
        provider: quote.provider,
        side,
        lots,
        contractSize,
        quantity,
        entryPrice: quote.price,
        stopLoss: stopLoss !== null && Number.isFinite(stopLoss) ? stopLoss : null,
        takeProfit:
          takeProfit !== null && Number.isFinite(takeProfit) ? takeProfit : null,
        comment,
        signalId,
      });

      const notif = store.addNotification({
        type: 'SYSTEM',
        title: `MT5 #${position.ticket} ${side === 'LONG' ? 'BUY' : 'SELL'} · ${quote.symbol}`,
        message: `${lots} lot(s) @ ${quote.price} (${
          quote.provider === 'binance'
            ? 'Binance'
            : quote.provider === 'yahoo'
              ? 'Yahoo Finance'
              : 'Twelve Data'
        })`,
        assetId: quote.assetId,
        severity: 'info',
      });
      broadcast({ type: 'notification:new', payload: notif });

      res.json({
        position,
        demoPositions: store.getState().demoPositions,
        pendingOrders: store.getState().pendingOrders,
        demoCashBalance: store.getState().demoCashBalance,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur Demo Trading MT5',
      });
    }
  });

  app.patch('/api/demo/position/:id', (req, res) => {
    try {
      const stopLoss =
        req.body?.stopLoss !== undefined && req.body?.stopLoss !== null
          ? Number(req.body.stopLoss)
          : null;
      const takeProfit =
        req.body?.takeProfit !== undefined && req.body?.takeProfit !== null
          ? Number(req.body.takeProfit)
          : null;
      const position = store.modifyDemoPosition(
        req.params.id,
        stopLoss !== null && Number.isFinite(stopLoss) ? stopLoss : null,
        takeProfit !== null && Number.isFinite(takeProfit) ? takeProfit : null
      );
      res.json({
        position,
        demoPositions: store.getState().demoPositions,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur modification SL/TP',
      });
    }
  });

  app.delete('/api/demo/pending/:id', (req, res) => {
    const pendingOrders = store.cancelPendingOrder(req.params.id);
    res.json({ pendingOrders });
  });

  app.post('/api/demo/close/:id', (req, res) => {
    try {
      const id = req.params.id;
      const pos = store.getState().demoPositions.find((p) => p.id === id);
      if (!pos) {
        res.status(404).json({ error: 'Position introuvable.' });
        return;
      }
      const quote = providerManager.getQuote(pos.assetId);
      if (!quote || quote.price === null) {
        res.status(400).json({
          error: `Clôture impossible : cours réel indisponible pour ${pos.symbol}.`,
        });
        return;
      }
      const closed = store.closeDemoPosition(id, quote.price, 'MANUAL');
      res.json({
        position: closed,
        demoPositions: store.getState().demoPositions,
        pendingOrders: store.getState().pendingOrders,
        demoCashBalance: store.getState().demoCashBalance,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur clôture position',
      });
    }
  });

  app.post('/api/demo/reset', (_req, res) => {
    const result = store.resetDemoAccount();
    res.json(result);
  });

  app.post('/api/alerts', (req, res) => {
    const assetId = String(req.body?.assetId ?? '');
    const condition = req.body?.condition === 'BELOW' ? 'BELOW' : 'ABOVE';
    const targetPrice = Number(req.body?.targetPrice);
    const asset = findAssetById(assetId);

    if (!asset || !Number.isFinite(targetPrice) || targetPrice <= 0) {
      res.status(400).json({ error: 'Paramètres d’alerte invalides.' });
      return;
    }

    const alert = store.addAlert({
      assetId: asset.id,
      symbol: asset.symbol,
      condition,
      targetPrice,
    });
    res.json({ alert, alerts: store.getState().alerts });
  });

  app.delete('/api/alerts/:id', (req, res) => {
    const alerts = store.deleteAlert(req.params.id);
    res.json({ alerts });
  });

  // --- Smart Alerts Customization & Live Evaluation Routes ---
  app.get('/api/smart-alerts', (_req, res) => {
    const st = store.getState();
    res.json({
      smartAlertRules: st.smartAlertRules,
      notifications: st.notifications,
    });
  });

  app.post('/api/smart-alerts', async (req, res) => {
    const body = req.body ?? {};
    const rawAssetId = String(body.assetId ?? 'BTC/USD').trim();
    const isWatchlist = rawAssetId.toUpperCase() === 'WATCHLIST';
    const asset = isWatchlist ? undefined : findAssetById(rawAssetId);

    if (!isWatchlist && !asset) {
      res.status(400).json({ error: 'Actif invalide pour la règle Smart Alert.' });
      return;
    }

    const tfParam = String(body.timeframe ?? '15m') as Timeframe;
    const timeframe: Timeframe = VALID_TIMEFRAMES.includes(tfParam)
      ? tfParam
      : '15m';

    const allowedCats: SmartAlertCategory[] = [
      'RESISTANCE_SUPPORT',
      'MOMENTUM_SHIFT',
      'HIGH_VOLATILITY',
      'TECHNICAL_PATTERN',
      'SCENARIO_INVALIDATION',
    ];
    const requestedCats = Array.isArray(body.categories)
      ? body.categories.filter((c: unknown): c is SmartAlertCategory =>
          allowedCats.includes(c as SmartAlertCategory)
        )
      : [];
    const categories: SmartAlertCategory[] =
      requestedCats.length > 0 ? requestedCats : allowedCats;

    const sensitivity = body.sensitivity === 'HIGH' ? 'HIGH' : 'NORMAL';

    const rule = store.addSmartAlertRule({
      assetId: isWatchlist ? 'WATCHLIST' : asset!.id,
      symbol: isWatchlist ? 'Tous les actifs suivis' : asset!.symbol,
      timeframe,
      categories,
      sensitivity,
      active: true,
    });

    // Immediate real-time scan on newly created rule
    const emitted = await smartAlerts.scanRules(rule.id, true);

    res.json({
      rule,
      emitted,
      smartAlertRules: store.getState().smartAlertRules,
      notifications: store.getState().notifications,
    });
  });

  app.patch('/api/smart-alerts/:id', (req, res) => {
    const body = req.body ?? {};
    const allowedCats: SmartAlertCategory[] = [
      'RESISTANCE_SUPPORT',
      'MOMENTUM_SHIFT',
      'HIGH_VOLATILITY',
      'TECHNICAL_PATTERN',
      'SCENARIO_INVALIDATION',
    ];
    const updated = store.updateSmartAlertRule(req.params.id, {
      ...(typeof body.active === 'boolean' ? { active: body.active } : {}),
      ...(VALID_TIMEFRAMES.includes(body.timeframe)
        ? { timeframe: body.timeframe }
        : {}),
      ...(body.sensitivity === 'HIGH' || body.sensitivity === 'NORMAL'
        ? { sensitivity: body.sensitivity }
        : {}),
      ...(Array.isArray(body.categories)
        ? {
            categories: body.categories.filter(
              (c: unknown): c is SmartAlertCategory =>
                allowedCats.includes(c as SmartAlertCategory)
            ),
          }
        : {}),
    });
    if (!updated) {
      res.status(404).json({ error: 'Règle Smart Alert introuvable.' });
      return;
    }
    res.json({
      rule: updated,
      smartAlertRules: store.getState().smartAlertRules,
    });
  });

  app.delete('/api/smart-alerts/:id', (req, res) => {
    const smartAlertRules = store.deleteSmartAlertRule(req.params.id);
    res.json({ smartAlertRules });
  });

  app.post('/api/smart-alerts/scan', async (req, res) => {
    try {
      const ruleId =
        typeof req.body?.ruleId === 'string' && req.body.ruleId.trim()
          ? req.body.ruleId.trim()
          : undefined;
      const emitted = await smartAlerts.scanRules(ruleId, true);
      res.json({
        emitted,
        smartAlertRules: store.getState().smartAlertRules,
        notifications: store.getState().notifications,
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Erreur lors du scan Smart Alerts.',
      });
    }
  });

  // --- AI Trading Journal Routes ---
  app.get('/api/journal', (_req, res) => {
    const st = store.getState();
    res.json({
      journalEntries: st.journalEntries,
      weeklyReports: st.weeklyReports,
    });
  });

  app.post('/api/journal', (req, res) => {
    const body = req.body ?? {};
    const validCategories: JournalEntryCategory[] = [
      'ANALYSE',
      'SCÉNARIO',
      'SIMULATION',
      'ERREUR',
      'PERFORMANCE',
    ];
    const category: JournalEntryCategory = validCategories.includes(
      body.category
    )
      ? body.category
      : 'SCÉNARIO';

    const assetId = String(body.assetId ?? 'BTC/USD').trim();
    const asset = findAssetById(assetId);
    const symbol = String(body.symbol ?? asset?.symbol ?? assetId).trim();
    const title = String(body.title ?? '').trim();
    if (!title) {
      res.status(400).json({ error: 'Le titre de l’entrée est requis.' });
      return;
    }

    const entry = store.addJournalEntry({
      category,
      assetId: asset?.id ?? assetId,
      symbol,
      title: title.slice(0, 140),
      side:
        body.side === 'LONG' || body.side === 'SHORT' ? body.side : undefined,
      entryPrice:
        typeof body.entryPrice === 'number' && Number.isFinite(body.entryPrice)
          ? body.entryPrice
          : null,
      stopLoss:
        typeof body.stopLoss === 'number' && Number.isFinite(body.stopLoss)
          ? body.stopLoss
          : null,
      takeProfit:
        typeof body.takeProfit === 'number' && Number.isFinite(body.takeProfit)
          ? body.takeProfit
          : null,
      outcomePnl:
        typeof body.outcomePnl === 'number' && Number.isFinite(body.outcomePnl)
          ? body.outcomePnl
          : null,
      outcomeStatus:
        body.outcomeStatus === 'GAIN' ||
        body.outcomeStatus === 'PERTE' ||
        body.outcomeStatus === 'EN COURS' ||
        body.outcomeStatus === 'NEUTRE'
          ? body.outcomeStatus
          : 'NEUTRE',
      errorTag:
        typeof body.errorTag === 'string' && body.errorTag.trim()
          ? body.errorTag.trim().slice(0, 80)
          : undefined,
      userComment: String(body.userComment ?? '').slice(0, 2000),
      lessonLearned:
        typeof body.lessonLearned === 'string' && body.lessonLearned.trim()
          ? body.lessonLearned.trim().slice(0, 1000)
          : undefined,
      linkedAnalysisId:
        typeof body.linkedAnalysisId === 'string'
          ? body.linkedAnalysisId
          : undefined,
      linkedPositionId:
        typeof body.linkedPositionId === 'string'
          ? body.linkedPositionId
          : undefined,
    });

    res.json({
      entry,
      journalEntries: store.getState().journalEntries,
    });
  });

  app.patch('/api/journal/:id', (req, res) => {
    const body = req.body ?? {};
    const updated = store.updateJournalEntry(req.params.id, {
      ...(typeof body.title === 'string'
        ? { title: body.title.slice(0, 140) }
        : {}),
      ...(typeof body.userComment === 'string'
        ? { userComment: body.userComment.slice(0, 2000) }
        : {}),
      ...(typeof body.lessonLearned === 'string'
        ? { lessonLearned: body.lessonLearned.slice(0, 1000) }
        : {}),
      ...(typeof body.errorTag === 'string'
        ? { errorTag: body.errorTag.slice(0, 80) }
        : {}),
      ...(typeof body.outcomePnl === 'number'
        ? { outcomePnl: body.outcomePnl }
        : {}),
      ...(body.outcomeStatus === 'GAIN' ||
      body.outcomeStatus === 'PERTE' ||
      body.outcomeStatus === 'EN COURS' ||
      body.outcomeStatus === 'NEUTRE'
        ? { outcomeStatus: body.outcomeStatus }
        : {}),
    });
    if (!updated) {
      res.status(404).json({ error: 'Entrée de journal introuvable.' });
      return;
    }
    res.json({
      entry: updated,
      journalEntries: store.getState().journalEntries,
    });
  });

  app.delete('/api/journal/:id', (req, res) => {
    const journalEntries = store.deleteJournalEntry(req.params.id);
    res.json({ journalEntries });
  });

  app.post('/api/journal/weekly-report', async (_req, res) => {
    try {
      const st = store.getState();
      const draft = await generateWeeklyJournalReport({
        journalEntries: st.journalEntries,
        analyses: st.analyses,
        demoPositions: st.demoPositions,
      });
      const report = store.addWeeklyReport(draft);
      res.json({
        report,
        weeklyReports: store.getState().weeklyReports,
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la génération du rapport hebdomadaire.',
      });
    }
  });

  app.post('/api/notifications/read-all', (_req, res) => {
    const notifications = store.markAllNotificationsRead();
    res.json({ notifications });
  });

  app.delete('/api/notifications', (_req, res) => {
    const notifications = store.clearNotifications();
    res.json({ notifications });
  });

  app.patch('/api/settings', (req, res) => {
    const allowed = req.body ?? {};
    const updated = store.updateSettings({
      ...(typeof allowed.displayName === 'string'
        ? { displayName: allowed.displayName.slice(0, 60) }
        : {}),
      ...(typeof allowed.email === 'string'
        ? { email: allowed.email.slice(0, 120) }
        : {}),
      ...(typeof allowed.role === 'string'
        ? { role: allowed.role.slice(0, 60) }
        : {}),
      ...(VALID_TIMEFRAMES.includes(allowed.defaultTimeframe)
        ? { defaultTimeframe: allowed.defaultTimeframe }
        : {}),
      ...(typeof allowed.autoRefreshIntervalSec === 'number'
        ? { autoRefreshIntervalSec: Math.max(10, allowed.autoRefreshIntervalSec) }
        : {}),
      ...(typeof allowed.notificationsEnabled === 'boolean'
        ? { notificationsEnabled: allowed.notificationsEnabled }
        : {}),
      ...(typeof allowed.soundEnabled === 'boolean'
        ? { soundEnabled: allowed.soundEnabled }
        : {}),
      ...(typeof allowed.signalMinConfidence === 'number'
        ? {
            signalMinConfidence: Math.max(
              0,
              Math.min(100, allowed.signalMinConfidence)
            ),
          }
        : {}),
      ...(allowed.preferredChartEngine === 'sync' ||
      allowed.preferredChartEngine === 'tradingview'
        ? { preferredChartEngine: allowed.preferredChartEngine }
        : {}),
    });
    res.json({ settings: updated });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`LENS AI server running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start LENS AI server:', err);
  process.exit(1);
});
