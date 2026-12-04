import fs from 'fs';
import path from 'path';
import * as webpush from 'web-push';
import { PushSubscriptionRecord } from '../../src/types/market.ts';
import { LensStore, resolveWritableDataDir } from '../store/persistence.ts';

interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export class WebPushService {
  private keys: VapidKeyPair | null = null;
  private store: LensStore;

  constructor(store: LensStore) {
    this.store = store;
    this.initKeys();
  }

  private initKeys(): void {
    const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
    const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
    const subject =
      process.env.VAPID_SUBJECT?.trim() || 'mailto:alerts@lens-ai.app';

    if (envPub && envPriv) {
      this.keys = { publicKey: envPub, privateKey: envPriv, subject };
    } else {
      const dir = resolveWritableDataDir();
      const keyFile = path.resolve(dir, 'vapid-keys.json');
      try {
        if (fs.existsSync(keyFile)) {
          const parsed = JSON.parse(
            fs.readFileSync(keyFile, 'utf-8')
          ) as Partial<VapidKeyPair>;
          if (parsed.publicKey && parsed.privateKey) {
            this.keys = {
              publicKey: parsed.publicKey,
              privateKey: parsed.privateKey,
              subject: parsed.subject ?? subject,
            };
          }
        }
        if (!this.keys) {
          const generated = webpush.generateVAPIDKeys();
          this.keys = {
            publicKey: generated.publicKey,
            privateKey: generated.privateKey,
            subject,
          };
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
          }
          fs.writeFileSync(keyFile, JSON.stringify(this.keys, null, 2));
        }
      } catch {
        const generated = webpush.generateVAPIDKeys();
        this.keys = {
          publicKey: generated.publicKey,
          privateKey: generated.privateKey,
          subject,
        };
      }
    }

    if (this.keys) {
      try {
        webpush.setVapidDetails(
          this.keys.subject,
          this.keys.publicKey,
          this.keys.privateKey
        );
      } catch {
        this.keys = null;
      }
    }
  }

  isReady(): boolean {
    return this.keys !== null;
  }

  getPublicKey(): string | null {
    return this.keys?.publicKey ?? null;
  }

  async sendToAll(payload: {
    title: string;
    body: string;
    url?: string;
    assetId?: string;
    tag?: string;
  }): Promise<{ sent: number; failed: number }> {
    if (!this.keys) return { sent: 0, failed: 0 };

    const subs: PushSubscriptionRecord[] =
      this.store.getState().pushSubscriptions ?? [];
    if (subs.length === 0) return { sent: 0, failed: 0 };

    let sent = 0;
    let failed = 0;
    const message = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url ?? '/',
      assetId: payload.assetId ?? '',
      tag: payload.tag ?? 'lens-watchtower',
    });

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys,
            },
            message
          );
          sent += 1;
        } catch (err) {
          failed += 1;
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            await this.store.removePushSubscription(sub.endpoint);
          }
        }
      })
    );

    return { sent, failed };
  }
}
