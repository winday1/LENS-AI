const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';

// Prioritize high-TPM, fast-reasoning Groq models before low-TPM models like gpt-oss-120b
const PREFERRED_MODEL_ORDER = [
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'llama-3.1-8b-instant',
  'qwen/qwen3-32b',
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'deepseek-r1-distill-llama-70b',
  'llama3-70b-8192',
  'llama3-8b-8192',
  'gemma2-9b-it',
];

const EXCLUDED_MODEL_PATTERNS = [
  'whisper',
  'tts',
  'playai',
  'orpheus',
  'guard',
  'safeguard',
  'embed',
  'moderation',
  'speech',
  'audio',
  'compound',
  'allam',
];

interface GroqModelListResponse {
  data?: Array<{
    id?: string;
    active?: boolean;
  }>;
}

let cachedModels: string[] = [];
let cachedModelsFetchedAt = 0;
let cachedWorkingModel: string | null = null;
const rateLimitedUntil = new Map<string, number>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function isSupportedChatModel(id: string): boolean {
  const lower = id.toLowerCase();
  return !EXCLUDED_MODEL_PATTERNS.some((pattern) => lower.includes(pattern));
}

function rankModels(models: string[]): string[] {
  const unique = Array.from(new Set(models)).filter(isSupportedChatModel);
  return unique.sort((a, b) => {
    const idxA = PREFERRED_MODEL_ORDER.indexOf(a);
    const idxB = PREFERRED_MODEL_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });
}

function parseRetryCooldownMs(body: string, retryAfterHeader: string | null): number {
  if (retryAfterHeader) {
    const sec = Number(retryAfterHeader);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(180_000, Math.max(10_000, Math.ceil(sec * 1000) + 2000));
    }
  }
  const match = body.match(/try again in\s+([\d.]+)\s*(ms|s|m)/i);
  if (match) {
    const val = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (Number.isFinite(val)) {
      const ms = unit === 'm' ? val * 60_000 : unit === 's' ? val * 1000 : val;
      return Math.min(180_000, Math.max(15_000, Math.ceil(ms) + 2000));
    }
  }
  return 65_000;
}

async function discoverGroqModels(groqKey: string): Promise<string[]> {
  const now = Date.now();
  if (cachedModels.length > 0 && now - cachedModelsFetchedAt < CACHE_TTL_MS) {
    return cachedModels;
  }

  try {
    const res = await fetch(GROQ_MODELS_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${groqKey}`,
      },
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      const json = (await res.json()) as GroqModelListResponse;
      const ids = (json.data ?? [])
        .filter((m) => m.active !== false && typeof m.id === 'string')
        .map((m) => m.id as string);

      const ranked = rankModels(ids);
      if (ranked.length > 0) {
        cachedModels = ranked;
        cachedModelsFetchedAt = now;
        return ranked;
      }
    }
  } catch {
    // Fall back to curated candidate list
  }

  return PREFERRED_MODEL_ORDER;
}

function extractJsonObject<T>(raw: string): T {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const strippedFence = withoutThink
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(strippedFence) as T;
  } catch {
    const start = strippedFence.indexOf('{');
    const end = strippedFence.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(strippedFence.slice(start, end + 1)) as T;
    }
    throw new Error('Réponse JSON invalide retournée par Groq.');
  }
}

async function requestGroqCompletion(
  groqKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  useJsonFormat: boolean
): Promise<
  | { ok: true; content: string }
  | { ok: false; status: number; body: string; retryAfter: string | null }
> {
  const payload: Record<string, unknown> = {
    model,
    temperature: 0.2,
    max_tokens: 750,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };

  if (useJsonFormat) {
    payload.response_format = { type: 'json_object' };
  }

  const res = await fetch(GROQ_CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${groqKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const body = await res.text();
    return {
      ok: false,
      status: res.status,
      body,
      retryAfter: res.headers.get('retry-after'),
    };
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content?.trim() ?? '';
  return { ok: true, content };
}

export async function callGroqJson<T>(
  systemPrompt: string,
  userPrompt: string
): Promise<T> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey || groqKey === 'MY_GROQ_API_KEY') {
    throw new Error('GROQ_MISSING');
  }

  const now = Date.now();
  const discovered = await discoverGroqModels(groqKey);

  // Build candidate list putting active non-rate-limited models first
  const ordered = cachedWorkingModel
    ? [
        cachedWorkingModel,
        ...discovered.filter((m) => m !== cachedWorkingModel),
      ]
    : discovered;

  const available = ordered.filter(
    (m) => (rateLimitedUntil.get(m) ?? 0) <= now
  );
  const candidates = available.length > 0 ? available : ordered;

  let lastError = 'Aucun modèle Groq disponible actuellement.';
  const startedAt = Date.now();

  for (const model of candidates.slice(0, 5)) {
    if (Date.now() - startedAt > 22_000) {
      lastError = 'GROQ_TIMEOUT_BUDGET';
      break;
    }
    let result = await requestGroqCompletion(
      groqKey,
      model,
      systemPrompt,
      userPrompt,
      true
    );

    // Some models do not support response_format: json_object -> retry once without it
    if (
      !result.ok &&
      result.status === 400 &&
      /response_format|json_object|json mode/i.test(result.body)
    ) {
      result = await requestGroqCompletion(
        groqKey,
        model,
        `${systemPrompt} Retourne EXCLUSIVEMENT un objet JSON valide sans aucun texte autour.`,
        userPrompt,
        false
      );
    }

    if (result.ok) {
      if (!result.content) {
        lastError = `Réponse vide retournée par Groq (${model}).`;
        continue;
      }
      cachedWorkingModel = model;
      return extractJsonObject<T>(result.content);
    }

    if (result.status === 401) {
      throw new Error('Clé API Groq invalide ou non autorisée (HTTP 401).');
    }

    const isRateLimited =
      result.status === 429 ||
      result.status === 413 ||
      /rate_limit|rate limit|tokens per minute|requests per minute/i.test(
        result.body
      );

    if (isRateLimited) {
      const cooldownMs = parseRetryCooldownMs(result.body, result.retryAfter);
      rateLimitedUntil.set(model, Date.now() + cooldownMs);
      if (cachedWorkingModel === model) {
        cachedWorkingModel = null;
      }
      lastError = `GROQ_RATE_LIMITED:${model}`;
      continue;
    }

    const isModelUnavailable =
      result.status === 404 ||
      result.status === 403 ||
      /model_not_found|decommissioned|does not exist|not supported|does not support/i.test(
        result.body
      );

    if (isModelUnavailable) {
      if (cachedWorkingModel === model) {
        cachedWorkingModel = null;
      }
      lastError = `Erreur Groq HTTP ${result.status} (${model}): ${result.body.slice(0, 160)}`;
      continue;
    }

    lastError = `Erreur Groq HTTP ${result.status}: ${result.body.slice(0, 160)}`;
  }

  throw new Error(lastError);
}

export function getCachedGroqModel(): string | null {
  return cachedWorkingModel;
}

export function getGroqDiagnostics(): {
  configured: boolean;
  cachedWorkingModel: string | null;
  rateLimitedModelsCount: number;
} {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const configured = Boolean(groqKey && groqKey !== 'MY_GROQ_API_KEY');
  const now = Date.now();
  let rateLimitedModelsCount = 0;
  for (const until of rateLimitedUntil.values()) {
    if (until > now) rateLimitedModelsCount += 1;
  }
  return {
    configured,
    cachedWorkingModel,
    rateLimitedModelsCount,
  };
}
