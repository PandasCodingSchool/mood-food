import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { Expo } from 'expo-server-sdk';
import type { Env } from '../config/env.js';
import { DB, ENV, type Database } from '../core/tokens.js';
import { notifications, users } from '../db/schema.js';

export interface NewNotification {
  userId: string;
  type?: string;
  title: string;
  body?: string | null;
  data?: Record<string, unknown>;
}

/** In-app notification rows plus best-effort Expo push delivery. */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Notifications');
  private readonly expo: Expo;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) env: Env,
  ) {
    this.expo = new Expo({ accessToken: env.EXPO_ACCESS_TOKEN || undefined });
  }

  /** Never throws: notifying is a side effect of the caller's real work. */
  async create(n: NewNotification): Promise<string | null> {
    let id: string;
    try {
      [{ id }] = await this.db
        .insert(notifications)
        .values({ userId: n.userId, type: n.type ?? 'info', title: n.title, body: n.body ?? null, data: n.data ?? {} })
        .returning({ id: notifications.id });
    } catch (err) {
      this.log.error(`create failed: ${(err as Error).message}`);
      return null;
    }
    void this.push(n).catch((err) => this.log.warn(`push failed: ${(err as Error).message}`));
    return id;
  }

  /**
   * Push only: a phone notification with no row in the in-app list (automatic nudges and meal picks). Android shows it
   * on `channelId` (the app creates the channel). Never throws. `no_token`: they never allowed notifications here.
   */
  async pushOnly(n: NewNotification & { channelId?: string }): Promise<'sent' | 'no_token' | 'failed'> {
    try {
      const [row] = await this.db.select({ pushToken: users.pushToken }).from(users).where(eq(users.id, n.userId));
      const to = row?.pushToken;
      if (!to || !Expo.isExpoPushToken(to)) return 'no_token';
      const [ticket] = await this.expo.sendPushNotificationsAsync([
        { to, sound: 'default', title: n.title, body: n.body ?? '', data: { ...n.data, type: n.type ?? 'info' },
          ...(n.channelId && { channelId: n.channelId }), priority: 'high' },
      ]);
      if (ticket?.status === 'error') {
        // The app was uninstalled or notifications were turned off: stop sending to that token.
        if (ticket.details?.error === 'DeviceNotRegistered') {
          await this.db.update(users).set({ pushToken: null }).where(and(eq(users.id, n.userId), eq(users.pushToken, to)));
        }
        this.log.warn(`push refused for ${n.userId}: ${ticket.details?.error ?? ticket.message}`);
        return 'failed';
      }
      return 'sent';
    } catch (err) {
      this.log.warn(`push failed for ${n.userId}: ${(err as Error).message}`);
      return 'failed';
    }
  }

  private async push(n: NewNotification) {
    const [row] = await this.db.select({ pushToken: users.pushToken }).from(users).where(eq(users.id, n.userId));
    const to = row?.pushToken;
    if (!to || !Expo.isExpoPushToken(to)) return;
    const chunks = this.expo.chunkPushNotifications([
      { to, sound: 'default', title: n.title, body: n.body ?? '', data: { ...n.data, type: n.type ?? 'info' } },
    ]);
    for (const chunk of chunks) await this.expo.sendPushNotificationsAsync(chunk);
  }
}
