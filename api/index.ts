import type { IncomingMessage, ServerResponse } from 'node:http';
import { createLensRuntime, type LensRuntime } from '../server/app.ts';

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

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  try {
    const rt = await getRuntime();
    rt.app(req as unknown as Parameters<typeof rt.app>[0], res as unknown as Parameters<typeof rt.app>[1]);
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
