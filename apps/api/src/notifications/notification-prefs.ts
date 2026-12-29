import { z } from 'zod';

/**
 * Automatic push notifications (push only, never in the in-app list), per person: a morning and an evening meal
 * pick at the time they chose, a check-in reminder (in place of the morning pick on a day they haven't checked in),
 * and a streak-at-risk alert. Stored on users.notification_prefs; null = these defaults.
 */
const time = z.string().regex(/^([01]\d|2[0-3]):(00|15|30|45)$/, 'Use a quarter-hour time like 08:30');

export const notificationPrefsSchema = z.object({
  enabled: z.boolean(),
  morning: z.object({ on: z.boolean(), time }),
  evening: z.object({ on: z.boolean(), time }),
  checkinReminder: z.boolean(),
  streak: z.boolean(),
});
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;

export const DEFAULT_PREFS: NotificationPrefs = {
  enabled: true,
  morning: { on: true, time: '08:30' },
  evening: { on: true, time: '19:30' },
  checkinReminder: true,
  streak: true,
};

/** Times people may choose (the app's pickers): mornings 06:30–11:00, evenings 17:00–21:00. */
export const MORNING_RANGE = ['06:30', '11:00'] as const;
export const EVENING_RANGE = ['17:00', '21:00'] as const;
/** The streak alert goes at a fixed time, after most dinners; nothing automatic after QUIET_FROM. */
export const STREAK_TIME = '20:30';
export const QUIET_FROM = '21:30';
/** A slot is still due this long after its time (a tick can be late or missed on a deploy). */
export const DUE_WINDOW_MIN = 45;

/** Stored value (maybe partial or from an older app) → full prefs; anything invalid falls back to the default. */
export function readPrefs(stored: unknown): NotificationPrefs {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const merged = {
    ...DEFAULT_PREFS,
    ...s,
    morning: { ...DEFAULT_PREFS.morning, ...((s.morning as object) ?? {}) },
    evening: { ...DEFAULT_PREFS.evening, ...((s.evening as object) ?? {}) },
  };
  const ok = notificationPrefsSchema.safeParse(merged);
  if (!ok.success) return DEFAULT_PREFS;
  const p = ok.data;
  return {
    ...p,
    morning: { ...p.morning, time: within(p.morning.time, MORNING_RANGE) ? p.morning.time : DEFAULT_PREFS.morning.time },
    evening: { ...p.evening, time: within(p.evening.time, EVENING_RANGE) ? p.evening.time : DEFAULT_PREFS.evening.time },
  };
}

/** A partial update from the app, validated (times inside their ranges). */
export const prefsPatchSchema = z.object({
  enabled: z.boolean().optional(),
  morning: z.object({ on: z.boolean().optional(), time: time.optional() }).optional()
    .refine((m) => !m?.time || within(m.time, MORNING_RANGE), `Morning time must be between ${MORNING_RANGE[0]} and ${MORNING_RANGE[1]}`),
  evening: z.object({ on: z.boolean().optional(), time: time.optional() }).optional()
    .refine((e) => !e?.time || within(e.time, EVENING_RANGE), `Evening time must be between ${EVENING_RANGE[0]} and ${EVENING_RANGE[1]}`),
  checkinReminder: z.boolean().optional(),
  streak: z.boolean().optional(),
});

export function applyPatch(current: NotificationPrefs, patch: z.infer<typeof prefsPatchSchema>): NotificationPrefs {
  return readPrefs({
    ...current,
    ...patch,
    morning: { ...current.morning, ...(patch.morning ?? {}) },
    evening: { ...current.evening, ...(patch.evening ?? {}) },
  });
}

function within(t: string, [from, to]: readonly [string, string]) {
  return t >= from && t <= to;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** IST date and minute of the day. */
export function istClock(now: Date): { date: string; yesterday: string; minute: number } {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  return {
    date: ist.toISOString().slice(0, 10),
    yesterday: new Date(ist.getTime() - 86_400_000).toISOString().slice(0, 10),
    minute: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
  };
}

export type PushSlot = 'morning' | 'evening' | 'streak';

/** The slots due right now for these prefs (each still has to pass its own checks and the once-a-day key). */
export function dueSlots(prefs: NotificationPrefs, now: Date): PushSlot[] {
  if (!prefs.enabled) return [];
  const { minute } = istClock(now);
  if (minute >= minutes(QUIET_FROM)) return [];
  const due = (t: string) => minute >= minutes(t) && minute < minutes(t) + DUE_WINDOW_MIN;
  const out: PushSlot[] = [];
  if ((prefs.morning.on || prefs.checkinReminder) && due(prefs.morning.time)) out.push('morning');
  if (prefs.evening.on && due(prefs.evening.time)) out.push('evening');
  if (prefs.streak && due(STREAK_TIME)) out.push('streak');
  return out;
}
