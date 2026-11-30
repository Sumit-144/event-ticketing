import { Logger } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, UnrecoverableError } from 'bullmq';
import { RefreshTokensRepository } from '../../auth/refresh-tokens.repository';
import { DeadLetterService } from '../dead-letter.service';
import { JOB_NAMES, QUEUES } from '../queue.constants';

/**
 * Repeatable housekeeping jobs (D36, D37). One queue, one worker, dispatched by job name.
 * Concurrency 1: maintenance runs never overlap.
 */
@Processor(QUEUES.MAINTENANCE, { concurrency: 1 })
export class MaintenanceProcessor extends WorkerHost {
  private readonly logger = new Logger(MaintenanceProcessor.name);

  constructor(
    private readonly refreshTokens: RefreshTokensRepository,
    private readonly deadLetter: DeadLetterService,
  ) {
    super();
  }

  async process(job: Job): Promise<Record<string, number>> {
    switch (job.name) {
      case JOB_NAMES.PURGE_REFRESH_TOKENS:
        return this.purgeRefreshTokens();
      default:
        // Retrying a job nobody handles can never succeed.
        throw new UnrecoverableError(`Unknown maintenance job '${job.name}'`);
    }
  }

  /** Deletes expired refresh-token rows (D37). */
  private async purgeRefreshTokens(): Promise<{ deleted: number }> {
    const deleted = await this.refreshTokens.deleteExpired(new Date());
    this.logger.log(`Purged ${deleted} expired refresh token(s)`);
    return { deleted };
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job | undefined, error: Error): Promise<void> {
    await this.deadLetter.captureIfExhausted(QUEUES.MAINTENANCE, job, error);
  }
}