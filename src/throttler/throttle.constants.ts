/** Stricter per-IP limits for credential endpoints (brute-force and signup-spam protection). */
export const AUTH_THROTTLE = {
  register: { limit: 3, ttl: 60_000 },
  login: { limit: 5, ttl: 60_000 },
  refresh: { limit: 10, ttl: 60_000 },
} as const;