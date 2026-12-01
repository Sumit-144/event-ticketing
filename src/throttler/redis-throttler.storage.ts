import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppConfigService } from '../config/config.service';

/** Same shape @nestjs/throttler expects back from a storage (the type is not exported in v6). */
interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/**
 * Atomic fixed-window counter: INCR, set the expiry on the first hit, return hits + ms left.
 * Doing this in Lua means a crash between INCR and PEXPIRE cannot leave an immortal key.
 */
const INCREMENT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end
return { hits, ttl }
`;

const WARN_EVERY_MS = 30_000;

/**
 * Redis-backed ThrottlerStorage so rate limits are shared across API instances.
 * Own connection with the offline queue disabled: a Redis outage fails fast, and the
 * limiter FAILS OPEN (allows the request) instead of taking the whole API down.
 */
@Injectable()
export class RedisThrottlerStorage implements OnModuleDestroy {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly client: Redis;
  private lastWarnAt = 0;

  constructor(config: AppConfigService) {
    this.client = new Redis({
      host: config.redisHost,
      port: config.redisPort,
      password: config.redisPassword,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
      retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
    });
    // Without a listener ioredis prints every connection error as an unhandled event.
    this.client.on('error', (error) => this.warn(`connection error: ${error.message}`));
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    _blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    try {
      const [hits, ttlMs] = (await this.client.eval(
        INCREMENT_SCRIPT,
        1,
        `throttle:${throttlerName}:${key}`,
        String(ttl),
      )) as [number, number];
      const secondsLeft = Math.ceil(ttlMs / 1000);
      const isBlocked = hits > limit;
      return {
        totalHits: hits,
        timeToExpire: secondsLeft,
        isBlocked,
        timeToBlockExpire: isBlocked ? secondsLeft : 0,
      };
    } catch (error) {
      this.warn(`storage unavailable, allowing request: ${error instanceof Error ? error.message : String(error)}`);
      return { totalHits: 0, timeToExpire: 0, isBlocked: false, timeToBlockExpire: 0 };
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit().catch(() => this.client.disconnect());
  }

  /** At most one warning per 30 s so an outage does not flood the log. */
  private warn(message: string): void {
    const now = Date.now();
    if (now - this.lastWarnAt < WARN_EVERY_MS) return;
    this.lastWarnAt = now;
    this.logger.warn(`Throttler ${message}`);
  }
}