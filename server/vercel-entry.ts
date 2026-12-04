import type { IncomingMessage, ServerResponse } from 'node:http';
import { createLensRuntime, type LensRuntime } from './app.ts';

let runtime: LensRuntime | null = null;
let initPromise: Promise<LensRuntime> | null = null;

async function getRuntime(): Promise<LensRuntime> {
  if (runtime) return runtime;
  if (!initPromise) {
    initPromise = (async () => {
      const rt = createLensRuntime();
      await rt.store.hydrateFromSupabase();
      runtime = rt;
      return rt;
    })();
  }
  return initPromise;
}

function normalizeVercelUrl(rawUrl: string | undefined): string {
  const url = rawUrl || '/api/health';
  try {
    const parsed = new URL(url, 'http://localhost');
    const subPath = parsed.searchParams.get('__path');
    if (subPath !== null) {
      parsed.searchParams.delete('__path');
      const cleaned = subPath.replace(/^\/+/, '');
      const qs = parsed.searchParams.toString();
      return `/api/${cleaned}${qs ? `?${qs}` : ''}`;
    }
  } catch {
    // keep rawUrl if parsing fails
  }
  return url;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  try {
    req.url = normalizeVercelUrl(req.url);
    const rt = await getRuntime();
    rt.app(
      req as unknown as Parameters<typeof rt.app>[0],
      res as unknown as Parameters<typeof rt.app>[1]
    );
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error:
          err instanceof Error
            ? err.message
            : 'Erreur interne du serveur Vercel LENS AI.',
      })
    );
  }
}
