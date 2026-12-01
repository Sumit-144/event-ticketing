import { Injectable, Logger } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PrismaService } from '../prisma/prisma.service';
import { withTimeout } from './with-timeout';

/** PostgreSQL liveness: a trivial query through the app's own Prisma client. */
@Injectable()
export class DatabaseHealthIndicator {
  private readonly logger = new Logger(DatabaseHealthIndicator.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly indicators: HealthIndicatorService,
  ) {}

  async isHealthy(key = 'database') {
    const indicator = this.indicators.check(key);
    try {
      await withTimeout(this.prisma.$queryRaw`SELECT 1`, 2000);
      return indicator.up();
    } catch (error) {
      // Details go to the log only; the public response just says "down".
      this.logger.error(`Database check failed: ${error instanceof Error ? error.message : String(error)}`);
      return indicator.down();
    }
  }
}