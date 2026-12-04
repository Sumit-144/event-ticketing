import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { Public } from '../common/decorators/public.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { DatabaseHealthIndicator } from './database.health-indicator';
import { RedisHealthIndicator } from './redis.health-indicator';
import { ApiEnvelope } from '../common/swagger/api-envelope.decorator';
import { HealthResponseDto } from './dto/health-response.dto';

/** GET /api/health (version-neutral): DB + Redis + uptime. 200 when all up, 503 otherwise. */
@ApiTags('health')
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
    private readonly redis: RedisHealthIndicator,
  ) {}

  @Get()
  @Public()
  @SkipThrottle()
  @HealthCheck()
  @ResponseMessage('Service is healthy')
  @ApiOperation({ summary: 'Liveness and dependency check (database, Redis, uptime)' })
  @ApiEnvelope(HealthResponseDto)
  check() {
    return this.health.check([
      () => this.database.isHealthy(),
      () => this.redis.isHealthy(),
      () => ({ app: { status: 'up' as const, uptimeSeconds: Math.round(process.uptime()) } }),
    ]);
  }
}