import { ApiProperty } from '@nestjs/swagger';

/** One dependency entry, e.g. `{ status: 'up' }`. */
export class HealthIndicatorDto {
  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  status!: 'up' | 'down';
}

/** The `app` entry also reports process uptime. */
export class AppHealthIndicatorDto extends HealthIndicatorDto {
  @ApiProperty({ example: 147, description: 'Process uptime in seconds.' })
  uptimeSeconds!: number;
}

/** Shape of `info` and `details`: one entry per indicator in HealthController.check(). */
export class HealthIndicatorsDto {
  @ApiProperty({ type: HealthIndicatorDto })
  database!: HealthIndicatorDto;

  @ApiProperty({ type: HealthIndicatorDto })
  redis!: HealthIndicatorDto;

  @ApiProperty({ type: AppHealthIndicatorDto })
  app!: AppHealthIndicatorDto;
}

/** Mirrors the Terminus `HealthCheckResult` returned in `data` (200 case). */
export class HealthResponseDto {
  @ApiProperty({ enum: ['ok', 'error', 'shutting_down'], example: 'ok' })
  status!: 'ok' | 'error' | 'shutting_down';

  @ApiProperty({ type: HealthIndicatorsDto, description: 'Indicators that are up.' })
  info!: HealthIndicatorsDto;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: {},
    description: 'Indicators that are down; empty when everything is up.',
  })
  error!: Record<string, unknown>;

  @ApiProperty({ type: HealthIndicatorsDto, description: 'All indicators, up or down.' })
  details!: HealthIndicatorsDto;
}