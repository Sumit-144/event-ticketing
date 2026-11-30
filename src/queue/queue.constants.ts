import type { EmailTemplate } from './queue.types';

export const QUEUES = {
  EMAIL: 'email',
  TICKET: 'ticket',
  REMINDER: 'reminder',
  DEAD_LETTER: 'dead-letter',
  EVENT_CANCELLATION: 'event-cancellation',
  MAINTENANCE: 'maintenance', // NEW (5e-2)
} as const;

export const JOB_NAMES = {
  SEND_EMAIL: 'send-email',
  GENERATE_TICKET: 'generate-ticket',
  SEND_REMINDER: 'send-reminder',
  DEAD_LETTER: 'dead-letter-entry',
  CANCEL_EVENT_BOOKINGS: 'cancel-event-bookings',
  PURGE_REFRESH_TOKENS: 'purge-refresh-tokens', //  NEW (5e-2)
  CLEANUP_BANNERS: 'cleanup-banners', //  NEW (5e-2)
} as const;

/** Reminder fires this long before the event starts (D25). */
export const REMINDER_LEAD_MS = 24 * 60 * 60 * 1000;

/**
 * Deterministic job ids (D24). BullMQ forbids ':' in custom ids, so hyphens only.
 * Same id while the first job still exists = duplicate add is ignored.
 */
export const jobIds = {
  email: (template: EmailTemplate, bookingId: string) => `email-${template}-${bookingId}`,
  ticket: (bookingId: string) => `ticket-${bookingId}`,
  reminder: (bookingId: string) => `reminder-${bookingId}`,
  eventCancellation: (eventId: string) => `cancel-event-bookings-${eventId}`,
};

/**
 * Repeatable maintenance jobs (D36). The scheduler id is stable so `upsertJobScheduler`
 * is idempotent across boots; the cron timezone is pinned to UTC, never the server's.
 */
export const MAINTENANCE_SCHEDULES = {
  PURGE_REFRESH_TOKENS: {
    schedulerId: 'maintenance-purge-refresh-tokens',
    jobName: JOB_NAMES.PURGE_REFRESH_TOKENS,
    pattern: '0 3 * * *', // daily 03:00 UTC
    tz: 'UTC',
  },
  CLEANUP_BANNERS: {
    schedulerId: 'maintenance-cleanup-banners',
    jobName: JOB_NAMES.CLEANUP_BANNERS,
    pattern: '0 4 * * 0', // Sundays 04:00 UTC
    tz: 'UTC',
  },
} as const;

/** Banner cleanup safety rails (D37): never touch fresh files, never delete in bulk. */
export const BANNER_CLEANUP_MIN_AGE_MS = 24 * 60 * 60 * 1000;
export const BANNER_CLEANUP_MAX_DELETIONS = 200;