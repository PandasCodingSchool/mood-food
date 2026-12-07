import { Controller, Get, Inject, Query } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AdminOnly } from '../auth/auth.guard.js';
import { DB, type Database } from '../core/tokens.js';
import { IntelligenceService } from '../intelligence/intelligence.service.js';

/** The activation funnel, in order (distinct users who reached each step in the window). */
export const FUNNEL = ['onboarding_finished', 'mood_checkin_saved', 'recommendation_viewed', 'game_completed', 'recommendation_liked'] as const;

/**
 * Something a person did: a client analytics event, or a signal that isn't a background import. Swiggy/Instamart
 * history syncs (source swiggy_history) and server bookkeeping don't make someone active.
 */
const ACTIVITY = sql`(
  select user_id, created_at from analytics_events where user_id is not null and coalesce(properties->>'source', 'client') = 'client'
  union all
  select user_id, created_at from signals
  where coalesce(context->>'source', '') <> 'swiggy_history' and type not in ('grocery_order', 'grocery_go_to')
)`;

type Row = Record<string, unknown>;
const rowsOf = (res: unknown): Row[] => (res as { rows?: Row[] }).rows ?? (res as Row[]);
const n = (v: unknown) => Number(v ?? 0);

/** Retention table rows: share of a weekly cohort active again 1, 2 and 4 weeks later. */
export function retentionRows(rows: Row[]) {
  return rows.map((r) => {
    const size = n(r.users);
    const pct = (k: string) => (size ? Math.round((n(r[k]) / size) * 1000) / 10 : null);
    return { cohort_week: String(r.cohort_week), users: size, w1_pct: pct('w1'), w2_pct: pct('w2'), w4_pct: pct('w4') };
  });
}

/** Product metrics from our own Postgres (food-memory PRD §8.3): activity, funnel, retention, KitchenCircle loop, model cost. */
@Controller('admin')
export class MetricsController {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly intelligence: IntelligenceService,
  ) {}

  @AdminOnly()
  @Get('metrics')
  async metrics(@Query({ schema: z.object({ days: z.coerce.number().int().min(1).max(90).default(28) }) }) query: { days: number }) {
    const since = sql`now() - make_interval(days => ${query.days})`;
    const [daily, wau, funnel, retention, kc, cost] = await Promise.all([
      this.db.execute(sql`select to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as day, count(distinct user_id) as users
        from ${ACTIVITY} a where created_at > ${since} group by 1 order by 1`),
      this.db.execute(sql`select count(distinct user_id) as users from ${ACTIVITY} a where created_at > now() - interval '7 days'`),
      this.db.execute(sql`select event_name, count(distinct user_id) as users from analytics_events
        where created_at > ${since} and user_id is not null and event_name in (${sql.join(FUNNEL.map((e) => sql`${e}`), sql`, `)}) group by 1`),
      this.db.execute(sql`with weeks as (
          select user_id, date_trunc('week', created_at) as week from ${ACTIVITY} a
          where created_at > now() - interval '12 weeks' group by 1, 2),
        firsts as (select user_id, min(week) as cohort from weeks group by 1)
        select to_char(f.cohort, 'YYYY-MM-DD') as cohort_week, count(*) as users,
          count(*) filter (where exists (select 1 from weeks w where w.user_id = f.user_id and w.week = f.cohort + interval '1 week')) as w1,
          count(*) filter (where exists (select 1 from weeks w where w.user_id = f.user_id and w.week = f.cohort + interval '2 weeks')) as w2,
          count(*) filter (where exists (select 1 from weeks w where w.user_id = f.user_id and w.week = f.cohort + interval '4 weeks')) as w4
        from firsts f where f.cohort > now() - interval '8 weeks' group by f.cohort order by f.cohort`),
      this.db.execute(sql`select type, count(*) as events, count(distinct user_id) as users from signals
        where type like 'kc\\_%' and created_at > ${since} group by 1 order by 1`),
      this.intelligence.tryJson<Row>('GET', `/api/learn/llm-costs?days=${Math.min(query.days, 90)}`),
    ]);
    const reached = new Map(rowsOf(funnel).map((r) => [String(r.event_name), n(r.users)]));
    return {
      days: query.days,
      weekly_active_users: n(rowsOf(wau)[0]?.users),
      daily_active_users: rowsOf(daily).map((r) => ({ day: String(r.day), users: n(r.users) })),
      funnel: FUNNEL.map((event) => ({ event, users: reached.get(event) ?? 0 })),
      retention: retentionRows(rowsOf(retention)),
      kitchen_circle: rowsOf(kc).map((r) => ({ type: String(r.type), events: n(r.events), users: n(r.users) })),
      model_calls: cost ?? { unavailable: true },
    };
  }
}
