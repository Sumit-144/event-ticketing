import { Injectable, Logger } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { RedisService } from '../redis/redis.service';
import { withTimeout } from './with-timeout';

/** Redis liveness: PING through the shared fail-fast client. */
@Injectable()
export class RedisHealthIndicator {
  private readonly logger = new Logger(RedisHealthIndicator.name);

  constructor(
    private readonly redis: RedisService,
    private readonly indicators: HealthIndicatorService,
  ) {}

  async isHealthy(key = 'redis') {
    const indicator = this.indicators.check(key);
    try {
      await withTimeout(this.redis.ping(), 2000);
      return indicator.up();
    } catch (error) {
      this.logger.error(`Redis check failed: ${error instanceof Error ? error.message : String(error)}`);
      return indicator.down();
    }
  }
}