import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { MAINTENANCE_SCHEDULES, QUEUES } from './queue.constants';

/**
 * Registers the repeatable maintenance jobs on every boot (D36). `upsertJobScheduler` is
 * idempotent per scheduler id, so restarts never stack duplicates. A failure is logged,
 * never fatal: housekeeping must not stop the API from starting.
 */
@Injectable()
export class MaintenanceScheduler implements OnModuleInit {
  private readonly logger = new Logger(MaintenanceScheduler.name);

  constructor(@InjectQueue(QUEUES.MAINTENANCE) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    for (const schedule of Object.values(MAINTENANCE_SCHEDULES)) {
      try {
        await this.queue.upsertJobScheduler(
          schedule.schedulerId,
          { pattern: schedule.pattern, tz: schedule.tz },
          { name: schedule.jobName, data: {} },
        );
        this.logger.log(`Scheduled ${schedule.jobName} (${schedule.pattern} ${schedule.tz})`);
      } catch (error) {
        this.logger.error(
          `Could not schedule ${schedule.jobName}; it will not run until the next boot: ${(error as Error).message}`,
        );
      }
    }
  }
}