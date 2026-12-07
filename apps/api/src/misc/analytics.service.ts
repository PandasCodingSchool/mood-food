import { Inject, Injectable, Logger } from '@nestjs/common';
import { DB, type Database } from '../core/tokens.js';
import { analyticsEvents } from '../db/schema.js';

/** Event names are `object_action` in snake_case: `mood_checkin_saved`, `haldi_action_applied`. See docs/analytics-events.md. */
export const EVENT_NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;

/** Property keys that would put personal data in analytics; dropped before storage. */
const PII_KEY = new RegExp([
  '(^|_)(e_?mail|phone|mobile|address|password|token|otp)$', // any *_email, delivery_address, …
  '^(name|full_name|first_name|last_name|user_name|username|ip|ip_address|lat|lng|latitude|longitude)$', // not dish_name
].join('|'), 'i');
const MAX_PROPERTIES_BYTES = 4_000;

/** Top-level properties without personal-data keys; oversized payloads keep only their scalar fields. */
export function cleanProperties(properties: Record<string, unknown>): Record<string, unknown> {
  const out = Object.fromEntries(Object.entries(properties).filter(([key]) => !PII_KEY.test(key)));
  if (JSON.stringify(out).length <= MAX_PROPERTIES_BYTES) return out;
  return { ...Object.fromEntries(Object.entries(out).filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 200) : v])), truncated: true };
}

/**
 * Product analytics in our own Postgres (`analytics_events`): what people do, for funnels and retention. Separate from
 * `signals`, which is what the product learns from. Never throws: analytics must not fail the work it describes.
 */
@Injectable()
export class AnalyticsService {
  private readonly log = new Logger('Analytics');

  constructor(@Inject(DB) private readonly db: Database) {}

  /** A client event (POST /analytics). */
  async record(event: string, properties: Record<string, unknown>, meta: { userId: string | null; userAgent: string | null; ipAddress: string | null }) {
    try {
      await this.db.insert(analyticsEvents).values({ eventName: event, properties: { ...cleanProperties(properties), source: 'client' }, ...meta });
      return true;
    } catch (err) {
      this.log.warn(`analytics insert failed: ${(err as Error).message}`);
      return false;
    }
  }

  /** A server-side event, for things that must be counted even if the app never reports them. */
  async track(event: string, userId: string | null, properties: Record<string, unknown> = {}) {
    if (!EVENT_NAME.test(event)) {
      this.log.warn(`analytics event name ${event} is not object_action snake_case; dropped`);
      return false;
    }
    try {
      await this.db.insert(analyticsEvents).values({ eventName: event, properties: { ...cleanProperties(properties), source: 'server' }, userId });
      return true;
    } catch (err) {
      this.log.warn(`analytics insert failed for ${event}: ${(err as Error).message}`);
      return false;
    }
  }
}
