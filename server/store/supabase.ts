import {
  PushSubscriptionRecord,
  WatchtowerEvent,
  WatchtowerRule,
} from '../../src/types/market.ts';

interface SupabaseConfig {
  url: string;
  key: string;
  usingServiceRole: boolean;
}

export interface SupabaseStatusSnapshot {
  configured: boolean;
  connected: boolean;
  lastSyncAt: string | null;
  error?: string;
}

function getSupabaseConfig(): SupabaseConfig | null {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const key = serviceKey || anonKey;
  if (!url || !key) return null;
  return {
    url,
    key,
    usingServiceRole: Boolean(serviceKey),
  };
}

export class SupabasePersistenceAdapter {
  public lastSyncAt: string | null = null;
  public lastError: string | undefined;
  public connected = false;

  isConfigured(): boolean {
    return getSupabaseConfig() !== null;
  }

  private async request<T>(
    pathAndQuery: string,
    init: RequestInit = {}
  ): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
    const cfg = getSupabaseConfig();
    if (!cfg) {
      return {
        ok: false,
        status: 0,
        error: 'Variables SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY absentes.',
      };
    }

    try {
      const res = await fetch(`${cfg.url}/rest/v1/${pathAndQuery}`, {
        ...init,
        headers: {
          apikey: cfg.key,
          Authorization: `Bearer ${cfg.key}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(7000),
      });

      if (!res.ok) {
        const text = await res.text();
        const msg = `Supabase HTTP ${res.status}: ${text.slice(0, 180)}`;
        this.lastError = msg;
        this.connected = false;
        return { ok: false, status: res.status, error: msg };
      }

      this.lastSyncAt = new Date().toISOString();
      this.lastError = undefined;
      this.connected = true;

      if (res.status === 204) {
        return { ok: true, data: undefined as T };
      }
      const raw = await res.text();
      if (!raw) {
        return { ok: true, data: undefined as T };
      }
      return { ok: true, data: JSON.parse(raw) as T };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur réseau Supabase';
      this.lastError = msg;
      this.connected = false;
      return { ok: false, status: 0, error: msg };
    }
  }

  async checkHealth(): Promise<SupabaseStatusSnapshot> {
    if (!this.isConfigured()) {
      return {
        configured: false,
        connected: false,
        lastSyncAt: null,
        error: 'Supabase non configuré (variables manquantes).',
      };
    }

    const res = await this.request<Array<{ id: string }>>(
      'watchtower_rules?select=id&limit=1',
      { method: 'GET' }
    );
    if (!res.ok) {
      return {
        configured: true,
        connected: false,
        lastSyncAt: this.lastSyncAt,
        error: res.error,
      };
    }
    return {
      configured: true,
      connected: true,
      lastSyncAt: this.lastSyncAt,
    };
  }

  async loadAppState<T>(stateKey = 'primary'): Promise<T | null> {
    if (!this.isConfigured()) return null;
    const res = await this.request<Array<{ payload: T }>>(
      `lens_app_state?select=payload&state_key=eq.${encodeURIComponent(stateKey)}&limit=1`,
      { method: 'GET' }
    );
    if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
      return null;
    }
    return res.data[0].payload;
  }

  async saveAppState(payload: unknown, stateKey = 'primary'): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const res = await this.request('lens_app_state?on_conflict=state_key', {
      method: 'POST',
      headers: {
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        state_key: stateKey,
        payload,
        updated_at: new Date().toISOString(),
      }),
    });
    return res.ok;
  }

  async fetchWatchtowerRules(): Promise<WatchtowerRule[] | null> {
    if (!this.isConfigured()) return null;
    const res = await this.request<
      Array<{
        id: string;
        asset_id: string;
        symbol: string;
        asset_name: string;
        timeframe: WatchtowerRule['timeframe'];
        active: boolean;
        options: WatchtowerRule['options'];
        events_count: number;
        last_checked_at: string | null;
        last_event_at: string | null;
        created_at: string;
        updated_at: string;
      }>
    >('watchtower_rules?select=*&order=created_at.desc', { method: 'GET' });

    if (!res.ok || !Array.isArray(res.data)) return null;
    return res.data.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      symbol: row.symbol,
      assetName: row.asset_name,
      timeframe: row.timeframe,
      active: row.active,
      options: row.options,
      eventsCount: row.events_count ?? 0,
      lastCheckedAt: row.last_checked_at,
      lastEventAt: row.last_event_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async upsertWatchtowerRule(rule: WatchtowerRule): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const res = await this.request('watchtower_rules?on_conflict=id', {
      method: 'POST',
      headers: {
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: rule.id,
        asset_id: rule.assetId,
        symbol: rule.symbol,
        asset_name: rule.assetName,
        timeframe: rule.timeframe,
        active: rule.active,
        options: rule.options,
        events_count: rule.eventsCount,
        last_checked_at: rule.lastCheckedAt,
        last_event_at: rule.lastEventAt,
        created_at: rule.createdAt,
        updated_at: rule.updatedAt,
      }),
    });
    return res.ok;
  }

  async deleteWatchtowerRule(id: string): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const res = await this.request(
      `watchtower_rules?id=eq.${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    return res.ok;
  }

  async fetchWatchtowerEvents(limit = 100): Promise<WatchtowerEvent[] | null> {
    if (!this.isConfigured()) return null;
    const res = await this.request<
      Array<{
        id: string;
        rule_id: string;
        asset_id: string;
        symbol: string;
        timeframe: WatchtowerEvent['timeframe'];
        event_type: WatchtowerEvent['eventType'];
        title: string;
        observed_data: string;
        observed_price: number | null;
        ai_explanation: string;
        severity: WatchtowerEvent['severity'];
        linked_analysis_id?: string | null;
        pushed_at?: string | null;
        created_at: string;
      }>
    >(`watchtower_events?select=*&order=created_at.desc&limit=${limit}`, {
      method: 'GET',
    });

    if (!res.ok || !Array.isArray(res.data)) return null;
    return res.data.map((row) => ({
      id: row.id,
      ruleId: row.rule_id,
      assetId: row.asset_id,
      symbol: row.symbol,
      timeframe: row.timeframe,
      eventType: row.event_type,
      title: row.title,
      observedData: row.observed_data,
      observedPrice: row.observed_price,
      aiExplanation: row.ai_explanation,
      severity: row.severity,
      linkedAnalysisId: row.linked_analysis_id ?? undefined,
      pushedAt: row.pushed_at ?? null,
      createdAt: row.created_at,
    }));
  }

  async insertWatchtowerEvent(event: WatchtowerEvent): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const res = await this.request('watchtower_events?on_conflict=id', {
      method: 'POST',
      headers: {
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: event.id,
        rule_id: event.ruleId,
        asset_id: event.assetId,
        symbol: event.symbol,
        timeframe: event.timeframe,
        event_type: event.eventType,
        title: event.title,
        observed_data: event.observedData,
        observed_price: event.observedPrice,
        ai_explanation: event.aiExplanation,
        severity: event.severity,
        linked_analysis_id: event.linkedAnalysisId ?? null,
        pushed_at: event.pushedAt ?? null,
        created_at: event.createdAt,
      }),
    });
    return res.ok;
  }

  async fetchPushSubscriptions(): Promise<PushSubscriptionRecord[] | null> {
    if (!this.isConfigured()) return null;
    const res = await this.request<
      Array<{
        endpoint: string;
        keys: { p256dh: string; auth: string };
        user_agent?: string | null;
        created_at: string;
      }>
    >('watchtower_push_subscriptions?select=*', { method: 'GET' });
    if (!res.ok || !Array.isArray(res.data)) return null;
    return res.data.map((r) => ({
      endpoint: r.endpoint,
      keys: r.keys,
      userAgent: r.user_agent ?? undefined,
      createdAt: r.created_at,
    }));
  }

  async upsertPushSubscription(sub: PushSubscriptionRecord): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const res = await this.request(
      'watchtower_push_subscriptions?on_conflict=endpoint',
      {
        method: 'POST',
        headers: {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          keys: sub.keys,
          user_agent: sub.userAgent ?? null,
          created_at: sub.createdAt,
        }),
      }
    );
    return res.ok;
  }

  async deletePushSubscription(endpoint: string): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const res = await this.request(
      `watchtower_push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
      { method: 'DELETE' }
    );
    return res.ok;
  }
}
