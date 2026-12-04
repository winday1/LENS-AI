import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { createLensRuntime } from './server/app.ts';

const PORT = Number(process.env.PORT ?? 3000);

async function bootstrap() {
  const runtime = createLensRuntime();
  const { app, providerManager, watchdog, startBackgroundServices, setBroadcaster } =
    runtime;

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  setBroadcaster((event) => {
    const serialized = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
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

  void startBackgroundServices();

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
